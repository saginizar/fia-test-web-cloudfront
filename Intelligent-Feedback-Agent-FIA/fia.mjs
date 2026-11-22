#!/usr/bin/env node
// FIA helper (web kit): the only part of FIA that talks to the network. Written by the
// FIA install guide; to update it, copy the install prompt again from the FIA dashboard.
//   node fia.mjs detect | cleanup-legacy | gitignore | summary | feedback <id-or-link> | installed [--skill <name>] | check-site <url> [--open]
// Each command prints one JSON object. Exit code 0 = ok, 1 = failed, 2 = pick one of "choose".
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import tls from 'node:tls';
import { fileURLToPath } from 'node:url';

try { tls.setDefaultCACertificates(tls.getCACertificates('default').concat(tls.getCACertificates('system'))); } catch (e) { /* older Node */ }

const KIT = 'Intelligent-Feedback-Agent-FIA';
const HERE = dirname(fileURLToPath(import.meta.url));
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const KEY_HINT = 'FIA rejected the owner read key in this repo. It may have been regenerated in the dashboard: copy the install prompt again (Settings > Installation) and paste it to update the key.';
const IGNORE = ['# FIA — keep the owner read key and temp files out of git', KIT + '/fia.owner.local.json', KIT + '/owner/', '*/fia.owner.local.json', 'fia-payload.json'];
const OLD_IGNORE = [KIT + '/fia-payload.json', KIT + '/fia-identify.json', '.cursor/rules/fia-inbox.generated.mdc', '.cursor/skills/fia-inbox/fia.owner.local.json'];

const out = (o, code) => { process.stdout.write(JSON.stringify(o, null, 2) + '\n'); process.exit(code === undefined ? (o.ok ? 0 : 1) : code); };
const fail = (error, extra) => out(Object.assign({ ok: false, error: error }, extra), 1);
const readJson = (p) => { try { return JSON.parse(readFileSync(p, 'utf8').trimStart()); } catch (e) { return null; } };
const run = (cmd, a, cwd) => { try { return execFileSync(cmd, a, { cwd: cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10000, windowsHide: true }).trim(); } catch (e) { return ''; } };
const enc = encodeURIComponent;
const slash = (u) => String(u || '').replace(/\/+$/, '');
const posix = (p) => p.split('\\').join('/');
const arg = (a, flag) => { const i = a.indexOf(flag); return i >= 0 && a[i + 1] ? a[i + 1] : null; };
const plain = (a) => a.filter((x, i) => x.indexOf('--') !== 0 && (i === 0 || a[i - 1].indexOf('--') !== 0));

function repoRoot() {
  const r = run('git', ['rev-parse', '--show-toplevel'], HERE);
  if (r) return resolve(r);
  for (let d = HERE; dirname(d) !== d; d = dirname(d)) if (existsSync(join(d, '.git'))) return d;
  return process.cwd();
}
const dirs = (d) => { try { return readdirSync(d, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name); } catch (e) { return []; } };
const skip = (n) => n[0] === '.' || n === 'node_modules' || n === KIT || n === 'fia-feedback';

function ownerKey(root, name, dir) {
  const files = name ? [join(root, KIT, 'owner', name + '.local.json'), join(dir, 'fia.owner.local.json')] : [join(root, KIT, 'fia.owner.local.json')];
  for (const f of files) { const j = readJson(f); if (j && j.owner_read_key) return String(j.owner_read_key).trim(); }
  return null;
}

function rootName(root) {
  const md = existsSync(join(root, 'SKILL.md')) ? readFileSync(join(root, 'SKILL.md'), 'utf8') : '';
  const m = md.match(/^name:\s*(.+)$/m);
  return m ? m[1].trim() : basename(root);
}

function discover(root) {
  const found = [], seen = {};
  const add = (name, dir, where) => {
    const c = readJson(join(dir, 'fia.config.json'));
    const id = resolve(dir).toLowerCase();
    if (!c || !c.tool_id || !c.api_base || seen[id]) return;
    seen[id] = true;
    found.push({ name: name || rootName(root), dir: dir, where: where, config: c, key: ownerKey(root, name, dir) });
  };
  add(null, join(root, KIT), 'standard');
  dirs(root).filter((n) => !skip(n)).forEach((n) => add(n, join(root, n), 'monorepo'));
  [join(root, '.claude', 'skills'), dirname(HERE)].forEach((sd) => {
    if (resolve(sd) !== resolve(root)) dirs(sd).filter((n) => n !== 'fia-feedback').forEach((n) => add(n, join(sd, n), 'synced'));
  });
  return found;
}

async function http(method, url, opts) {
  opts = opts || {};
  const headers = Object.assign({ Accept: 'application/json' }, opts.headers, opts.json ? { 'Content-Type': 'application/json' } : {});
  let res;
  try {
    res = await fetch(url, { method: method, headers: headers, body: opts.json ? JSON.stringify(opts.json) : undefined, signal: AbortSignal.timeout(15000) });
  } catch (e) {
    const code = String((e && e.cause && e.cause.code) || '');
    return { status: 0, error: e && e.name === 'TimeoutError' ? 'timed out' : /CERT|SIGNED/.test(code) ? 'certificate rejected (' + code + '): update Node.js' : 'could not connect' };
  }
  const text = await res.text().catch(() => '');
  let data = null;
  try { data = JSON.parse(text); } catch (e) { /* not JSON */ }
  return { status: res.status, data: data, text: text, url: res.url };
}
const why = (r) => r.status === 0 ? r.error : 'HTTP ' + r.status + (r.data && (r.data.message || r.data.error_code) ? ' — ' + (r.data.message || r.data.error_code) : '');
const link = (c, i) => slash(c.dashboard_url) + '/feedback/' + i.feedback_id + '?tool_id=' + enc(c.tool_id) + '&sk=' + enc(i.created_at + '#' + i.feedback_id);

async function summaryOf(e) {
  const c = e.config;
  const r = await http('GET', slash(c.api_base) + '/skill/summary?tool_id=' + enc(c.tool_id) + '&kit_version=' + enc(c.kit_version || ''), { headers: { 'X-Fia-Read-Key': e.key } });
  if (r.status !== 200 || !r.data) return { skill: e.name, tool_id: c.tool_id, error: why(r), hint: r.status === 403 ? KEY_HINT : undefined };
  const d = r.data;
  return {
    skill: e.name, tool_id: c.tool_id, dashboard_link: slash(c.dashboard_url) + '?tool_id=' + enc(c.tool_id),
    counts: d.counts || {}, recent: (d.recent || []).map((i) => Object.assign({}, i, { link: link(c, i) })),
    kit_outdated: !!d.kit_outdated, kit_changelog: d.kit_changelog || null,
    allowed_origins: d.allowed_origins || [], widget_first_seen_at: d.widget_first_seen_at || null,
  };
}


function legacy(root) {
  const found = [];
  const add = (rel, action, to) => { if (existsSync(join(root, rel))) found.push({ path: posix(rel), action: action, to: to }); };
  ['fia-feedback', 'fia-inbox', 'fia-review'].forEach((s) => add(join('.cursor', 'skills', s), 'delete'));
  add(join('.cursor', 'rules', 'fia-inbox.generated.mdc'), 'delete');
  add(join('.cursor', 'hooks', 'fia-inbox-check.mjs'), 'delete');
  add(join(KIT, 'hooks'), 'delete');
  add(join(KIT, 'fia-identify.json'), 'delete');
  [join('.cursor', 'hooks.json'), join('.claude', 'settings.json')].forEach((rel) => {
    const p = join(root, rel);
    if (existsSync(p) && readFileSync(p, 'utf8').indexOf('fia-inbox-check') !== -1) found.push({ path: posix(rel), action: 'remove_fia_hook' });
  });
  dirs(root).filter((n) => !skip(n)).forEach((n) => add(join(n, 'fia.owner.local.json'), 'move_owner_key', KIT + '/owner/' + n + '.local.json'));
  return found;
}

function detect() {
  const root = repoRoot();
  const skills = dirs(root).filter((n) => !skip(n) && existsSync(join(root, n, 'SKILL.md')));
  out({
    ok: true, repo_root: root, mode: skills.length ? 'monorepo' : 'standard', skill_folders: skills,
    root_has_skill_md: existsSync(join(root, 'SKILL.md')),
    installs: discover(root).map((e) => ({ skill: e.where === 'standard' ? null : e.name, config: posix(relative(root, join(e.dir, 'fia.config.json'))),
      tool_id: e.config.tool_id, channel: e.config.skill_key ? 'skill' : 'web', kit_version: e.config.kit_version || null, has_owner_key: !!e.key })),
    legacy_files: legacy(root),
  });
}

function dropFiaHook(path, done) {
  const j = readJson(path);
  if (!j || typeof j !== 'object') throw new Error('not valid JSON, remove the fia-inbox-check entry by hand');
  const isFia = (h) => h && typeof h.command === 'string' && h.command.indexOf('fia-inbox-check') !== -1;
  const hooks = j.hooks || {};
  Object.keys(hooks).forEach((ev) => {
    if (!Array.isArray(hooks[ev])) return;
    hooks[ev] = hooks[ev].map((g) => (g && Array.isArray(g.hooks) ? Object.assign({}, g, { hooks: g.hooks.filter((h) => !isFia(h)) }) : g))
      .filter((g) => !isFia(g) && !(g && Array.isArray(g.hooks) && !g.hooks.length));
    if (!hooks[ev].length) delete hooks[ev];
  });
  if (j.hooks && !Object.keys(hooks).length) delete j.hooks;
  if (!Object.keys(j).filter((k) => k !== 'version').length) { unlinkSync(path); done.removed.push(path); }
  else { writeFileSync(path, JSON.stringify(j, null, 2) + '\n'); done.edited.push(path); }
}

function cleanupLegacy() {
  const root = repoRoot();
  const done = { removed: [], edited: [], moved: [] }, kept = [];
  legacy(root).forEach((l) => {
    const p = join(root, l.path);
    try {
      if (l.action === 'delete') { rmSync(p, { recursive: true, force: true }); done.removed.push(p); }
      else if (l.action === 'remove_fia_hook') dropFiaHook(p, done);
      else {
        const to = join(root, l.to);
        mkdirSync(dirname(to), { recursive: true });
        if (existsSync(to)) unlinkSync(p); else renameSync(p, to);
        done.moved.push(l.path + ' -> ' + l.to);
      }
    } catch (e) { kept.push({ path: l.path, reason: String((e && e.message) || e) }); }
  });
  ['.cursor/skills', '.cursor/rules', '.cursor/hooks', '.cursor'].forEach((d) => {
    try { if (!readdirSync(join(root, d)).length) { rmdirSync(join(root, d)); done.removed.push(join(root, d)); } } catch (e) { /* missing or not empty */ }
  });
  const rel = (p) => posix(relative(root, p)) || p;
  const git = run('git', ['ls-files'], root).split('\n');
  const removed = done.removed.map(rel).filter((r) => git.some((t) => t === r || t.indexOf(r + '/') === 0));
  out({ ok: !kept.length, removed: removed, edited: done.edited.map(rel), moved: done.moved, could_not_change: kept });
}

function gitignore() {
  const path = join(repoRoot(), '.gitignore');
  const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
  const eol = before.indexOf('\r\n') !== -1 ? '\r\n' : '\n';
  const fia = IGNORE.concat(OLD_IGNORE);
  const lines = before.split(/\r?\n/).filter((l) => fia.indexOf(l.trim()) === -1 && l.trim().indexOf('# FIA') !== 0);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const after = (lines.length ? lines.join(eol) + eol + eol : '') + IGNORE.join(eol) + eol;
  if (after !== before) writeFileSync(path, after);
  out({ ok: true, path: '.gitignore', changed: after !== before });
}

async function summary() {
  const owned = discover(repoRoot()).filter((e) => e.key);
  if (!owned.length) fail('no_owner_install', { hint: 'No FIA owner install with a read key here. Copy the install prompt again from the FIA dashboard (Settings > Installation).' });
  const all = await Promise.all(owned.map(summaryOf));
  const good = all.filter((s) => !s.error);
  out({ ok: good.length > 0, entries: good, errors: all.filter((s) => s.error) });
}

async function feedback(a) {
  const raw = plain(a)[0] || '';
  const m = (raw.split('/feedback/')[1] || '').match(UUID) || raw.match(UUID);
  if (!m) fail('no_feedback_id', { hint: 'Pass a feedback ID or a FIA dashboard feedback link.' });
  const owned = discover(repoRoot()).filter((e) => e.key);
  if (!owned.length) fail('no_owner_install', { hint: 'No FIA owner install with a read key here.' });
  const errors = [];
  for (const e of owned) {
    const c = e.config;
    const r = await http('GET', slash(c.api_base) + '/skill/feedback?tool_id=' + enc(c.tool_id) + '&feedback_id=' + enc(m[0].toLowerCase()), { headers: { 'X-Fia-Read-Key': e.key } });
    if (r.status === 200 && r.data && r.data.feedback) out({ ok: true, skill: e.name, tool_id: c.tool_id, link: link(c, r.data.feedback), feedback: r.data.feedback });
    if (r.status !== 404) errors.push({ skill: e.name, error: why(r), hint: r.status === 403 ? KEY_HINT : undefined });
  }
  fail('not_found', { feedback_id: m[0].toLowerCase(), errors: errors });
}

async function installed(a) {
  const found = discover(repoRoot());
  const want = arg(a, '--skill');
  const e = want ? found.find((x) => x.name.toLowerCase() === want.toLowerCase())
    : found.find((x) => x.where === 'standard') || (found.length === 1 ? found[0] : null);
  if (!e) fail(want ? 'unknown_skill' : 'no_install', { choose: found.map((x) => x.name) });
  const c = e.config;
  let r;
  if (c.skill_key) r = await http('POST', slash(c.api_base) + '/skill/installed', { json: { tool_id: c.tool_id, skill_key: c.skill_key, kit_version: c.kit_version } });
  else if (e.key) r = await http('POST', slash(c.api_base) + '/skill/installed-web', { json: { tool_id: c.tool_id, kit_version: c.kit_version }, headers: { 'X-Fia-Read-Key': e.key } });
  else fail('no_owner_key', { hint: 'Write the owner read key file first.' });
  if (r.status !== 200) fail('not_recorded', { status: r.status, detail: why(r), hint: r.status === 403 && !c.skill_key ? KEY_HINT : undefined });
  out({ ok: true, skill: e.name, tool_id: c.tool_id, kit_version: c.kit_version || null });
}


function originOk(u, patterns) {
  const host = u.host.toLowerCase();
  return patterns.some((p) => {
    const h = String(p || '').trim().toLowerCase().replace(/\/+$/, '').replace(/^https?:\/\//, '');
    return h.indexOf('*.') === 0 ? u.hostname.toLowerCase().endsWith(h.slice(1)) : !!h && host === h;
  });
}
const ERROR_PAGE = /Sorry, unable to open the file|Get stuff done with Google Drive|<Code>AccessDenied<\/Code>|<Code>NoSuchKey<\/Code>|404 Not Found|There isn.t a GitHub Pages site here/i;

function openPage(url) {
  const win = process.platform === 'win32';
  const cmd = win ? 'powershell.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const a = win ? ['-NoProfile', '-NonInteractive', '-Command', "Start-Process '" + url.split("'").join("''") + "'"] : [url];
  try { execFileSync(cmd, a, { stdio: 'ignore', timeout: 15000, windowsHide: true }); return true; } catch (e) { return false; }
}

async function lastLoad(e) {
  const c = e.config;
  const r = await http('GET', slash(c.api_base) + '/skill/summary?tool_id=' + enc(c.tool_id) + '&kit_version=' + enc(c.kit_version || ''), { headers: { 'X-Fia-Read-Key': e.key } });
  const d = r.status === 200 && r.data ? r.data : {};
  return { at: d.widget_last_seen_at || null, now: d.server_time || null };
}

async function waitForLoad(e, since, first, seconds) {
  const end = Date.now() + seconds * 1000;
  for (let l = first; ; l = await lastLoad(e)) {
    if (l.at && Date.parse(l.at) >= Date.parse(since)) return l.at;
    const left = end - Date.now();
    if (left <= 0) return null;
    await new Promise((ok) => setTimeout(ok, Math.min(5000, left)));
  }
}

async function checkSite(a) {
  let u;
  try { u = new URL(plain(a)[0]); } catch (e) { fail('bad_url', { hint: 'Pass the full live page URL, e.g. https://app.example.com/' }); }
  const e = discover(repoRoot()).find((x) => x.where === 'standard' && !x.config.skill_key);
  if (!e || !e.key) fail('no_web_install', { hint: 'check-site needs the web install config and owner read key in Intelligent-Feedback-Agent-FIA/.' });
  const s = await summaryOf(e);
  if (s.error) fail('fia_unreachable', { detail: s.error, hint: s.hint });
  const registered = !s.allowed_origins.length || originOk(u, s.allowed_origins);
  if (!registered && a.indexOf('--open') === -1 && !arg(a, '--since')) fail('not_a_registered_origin', { allowed_origins: s.allowed_origins, hint: 'check-site only fetches pages on the origins registered for this tool in FIA; add --open to confirm the load in a browser instead.' });
  const page = registered ? await http('GET', u.href, { headers: { Accept: 'text/html' } }) : { status: 0, text: '' };
  const html = page.text || '';
  const base = u.origin + u.pathname.replace(/[^/]*$/, '');
  const urls = registered ? [u.origin + '/' + KIT + '/fia.owner.local.json'].concat(base !== u.origin + '/' ? [base + KIT + '/fia.owner.local.json'] : []) : [];
  const checked = [];
  for (const s2 of urls) {
    const r = await http('GET', s2, { headers: { Accept: '*/*' } });
    checked.push({ url: s2, status: r.status, exposed: r.status === 200 && /owner_read_key|"rk_/.test(r.text || '') });
  }
  const given = arg(a, '--since');
  if (given && isNaN(Date.parse(given))) fail('bad_since', { hint: 'Pass the "since" value from an earlier check-site run.' });
  const start = await lastLoad(e);
  const since = given ? new Date(Date.parse(given)).toISOString() : start.now || new Date().toISOString();
  const opened = a.indexOf('--open') !== -1 ? openPage(u.href) : undefined;
  const asked = opened !== undefined || !!given;
  const seen = opened || given ? await waitForLoad(e, since, start, Number(arg(a, '--wait')) || 60) : null;
  out({
    ok: registered ? page.status > 0 : !!seen, page_checked: registered, url: u.href, status: page.status, final_url: page.url || u.href,
    redirected_off_site: (page.url ? new URL(page.url).host : u.host) !== u.host,
    widget_tag_found: /widget\.js/.test(html) && html.indexOf(e.config.tool_id) !== -1,
    page_looks_like_error: ERROR_PAGE.test(html),
    secret_exposed: checked.some((c) => c.exposed), secret_urls_checked: checked,
    widget_detected_by_fia: !!s.widget_first_seen_at, widget_first_seen_at: s.widget_first_seen_at,
    widget_last_seen_at: seen || start.at, since: since, opened: opened, fia_saw_widget_load: asked ? !!seen : undefined,
  });
}

const COMMANDS = { 'detect': detect, 'cleanup-legacy': cleanupLegacy, 'gitignore': gitignore, 'summary': summary, 'feedback': feedback, 'installed': installed, 'check-site': checkSite };
const argv = process.argv.slice(2);
const cmd = COMMANDS[argv[0]];
if (!cmd) out({ ok: false, error: 'unknown_command', commands: Object.keys(COMMANDS) }, 1);
Promise.resolve(cmd(argv.slice(1))).catch((e) => fail('unexpected', { detail: String((e && e.message) || e) }));
