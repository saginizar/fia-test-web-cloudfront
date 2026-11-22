---
name: fia-review
description: >-
  For the TOOL OWNER only. Looks up ONE specific feedback item — by its FIA
  feedback ID or a pasted FIA dashboard link — and answers questions about it,
  including showing the full conversation transcript verbatim on request. Use
  when the owner says things like "review feedback <id>", "look at feedback
  item <id>", "show me the transcript for <id>", "assess the fix for this
  feedback", or pastes a FIA dashboard feedback link. Read-only and owner-facing
  — it never changes feedback status (that happens in the dashboard) and never
  submits feedback (that's fia-feedback).
---

# FIA Review — investigate one feedback item

Look up one feedback item and answer the owner's questions about it. FIA only hands
back feedback data; assessing a fix is you reasoning about this repo's own code, and
FIA never sees any code. Call FIA only through the kit's helper (never curl,
`Invoke-WebRequest` or a web fetch), from the repo root.

## Step 1 — Get the item

Find a feedback ID or FIA dashboard link (`https://<dashboard>/feedback/<id>?...`) in
the owner's message — none? ask for it; never guess or reuse an old ID. Then run, in
double quotes (links contain `&`):

```bash
node Intelligent-Feedback-Agent-FIA/fia.mjs feedback "<feedback ID or dashboard link>"
```

It tries every FIA install here and returns `feedback` (the full record) and `link`.
`error: "not_found"` → the ID isn't in any install here (maybe mistyped; pass on any
`hint` in `errors`). `"no_owner_install"` or no script → not set up for review yet;
copy the install prompt again from the dashboard.

## Step 2 — Answer

`feedback` holds `status`, `ai_type`, `ai_summary`, `ai_scores`, `ai_recommendation`,
`ai_rationale`, submitter info and the complete `raw_transcript`.

- **"Show me the transcript"** — verbatim, every message in order, labeled by role;
  never a summary instead.
- **Other questions** — answer from the record; add nothing it doesn't say.
- **"Assess the fix"** — an ordinary question about this repo's code: read and reason
  about the codebase as for any other request.

## Never do

- Never change `status`, `ai_type` or any other field — that happens in the dashboard.
- Never fabricate transcript content, scores or details.
- Never print the owner read key, put it in a command, or commit it.
