---
name: fia-inbox
description: >-
  For the TOOL OWNER only. Shows a quick summary of feedback collected by FIA for
  this tool and opens the FIA dashboard. Use when the owner says "check feedback",
  "any new feedback", "open my FIA dashboard", "fia inbox", or runs /fia-inbox.
  This is owner-facing — do not use it to submit feedback (that's fia-feedback).
---

# FIA Inbox — owner view

Show the owner what feedback has come in, and open the dashboard. Call FIA only
through the kit's helper (never curl, `Invoke-WebRequest` or a web fetch), from the
repo root, one command per call.

## Step 1 — Get the summary

Run `node Intelligent-Feedback-Agent-FIA/fia.mjs summary`. It returns `entries` — one per FIA owner install
here (one per skill in a skills monorepo), each with `skill`, `counts`, `recent`,
`dashboard_link`, `kit_outdated`, `kit_changelog` — and `errors`.

- `error: "no_owner_install"`, or no script: this repo isn't set up for in-editor
  review — the owner needs to copy the install prompt again from the FIA dashboard
  (Settings → Installation). Stop.
- Anything in `errors`: one line each, using its `hint` if present (e.g. a rejected
  read key); show the rest.

## Step 2 — Show it

Merge `recent` from every entry into ONE compact table, newest first (never a bullet
list or one table per skill); with more than one entry add a leading **Skill** column:

| ID | Status | Type | Summary | Date | Link |
|---|---|---|---|---|---|

ID = the full `feedback_id` (never truncated); Status/Type = `status`/`ai_type` (`—` if
not analysed yet); Summary = `ai_summary` or "Analysing…"; Date = `created_at`,
natural (e.g. "Jul 23"); Link = the item's `link`, as returned. Then:

- Counts: sum `total`/`new`/`needs_review` (per skill too, with several entries).
- `source_diverged: true` → the submitter's copy differs from the canonical repo; the
  feedback may be about a fork.
- A `skill_version` older than your HEAD may already be fixed — your call; never tell
  submitters anything.
- Any `kit_outdated: true` → mention once that a newer kit is available (use its
  `kit_changelog`) and that re-copying the install prompt from Settings updates it.
- Close with: "To see more, or to triage (accept/decline/defer/complete), open the
  dashboard." Mention `fia-review` for one item by ID, transcript included.

The table shows only what the helper returned (10 most recent per install) — never
invent rows or call it complete when `counts.new` is larger than what's shown.

## Step 3 — Open the dashboard

Offer to open `dashboard_link` — PowerShell `Start-Process "<link>"`, Git Bash
`start "" "<link>"`, macOS `open "<link>"`, Linux `xdg-open "<link>"` (several
entries: ask which). It needs the owner's normal FIA sign-in.

## Never do

- Never print the owner read key, put it in a command, or commit it.
- Never triage (accept/decline) from here — that happens in the dashboard.
