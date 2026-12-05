# /verify — the verification you must do after building (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".
> Fable: if the "Fable" setting is "no" (this server's Claude account can't use the Fable model), replace the Fable steps below with **self-verification numbers + "not Fable-verified (self-verified)"**, and before a production deploy of a hard-to-undo change ask {{OWNER}} "Deploy on self-verification only?". It will never become available, so don't add it to the Fable wait list.

**Actually run every step. Just saying "checked" is forbidden.** Never call something "OK" from reading code alone — show real call results.

> Whether to call Fable (the higher-judgment model) follows the shared rule (`~/.claude/CLAUDE.md` "Fable usage rules"). Only hard-to-undo changes (money, production DB, permissions, public URLs, outgoing messages, deletes), calculations and verification design go to `/fable-verify`.
> Screen polish and small bugs: actually run the machine checks, report **in numbers**, and write "not Fable-verified (self-verified)".

## Step 0 — Automated guards (first · all must pass to continue)

```bash
cd {projectDir}
{runtimeCheckCmd}
{staticGuardCmd}
{isolationTestCmd}
```
- Any non-zero exit code = **verification failed** — fix what broke first. Show results as a ✓/✗ table.
- A ratchet failure (existing debt is frozen; only increases fail) = a new violation. Tighten the baseline only when you deliberately reduced the debt (never re-record the baseline at a higher level).

## Five verification angles

Planning (requirements, data flow, boundaries) · Backend (API, DB consistency, security, errors) · Frontend (build, types, rendering, state) · UI/UX (consistency, interactions, empty/loading states) · QA (user flows, per role, responsive, side effects)

## 10 steps (never skip)

1. **Build** — `{buildCmd}` (in the background). 0 type errors. *Type checking only (`--noEmit`) can be a false green — run the real build.*
2. **Backend** — after `{backendRestart}`, check error logs, auth and response format.
3. **Real API calls** — a temporary script making real HTTP calls (`{backendPort}`): log in → write → read back → values match · error cases · 403 per role. Delete the script when done.
4. **Frontend serving** — `curl -s -o /dev/null -w "%{http_code}" {devUrl}/<path>`
5. **User flows** — per role: log in → feature → save → reload.
6. **Request checklist** — each item of the original request ✅/❌.
7. **Side effects** — where shared components are used, side effects.
8. **UI/UX quality** — all of 8-A to 8-G below.
9. **Cross-page** — navigation, routing, per-role redirects.
10. **Real-browser e2e** (for large changes or with `--e2e`) — below.

## Step 8 UI/UX — details

- **8-A Design system** — only colors, font sizes, spacing (multiples of 8), radii and shadows from `{colorGuide}` / `{designGuide}`. Never add colors not in the guide. If there is a shared page shell or header component, use it.
- **8-B Details** — hover and focus ring · empty state = icon + one line + action button · loading = skeleton (0 layout shift) · errors = cause + hint to fix · quiet refresh instead of success popups (alert/toast).
- **8-C Fit for purpose** — dates, selects, phone numbers and files use the project's shared input components · times in the user's/workspace's time zone · long forms in tabs/steps · read-only as label + value.
- **8-D Responsive (real browser only)** — `{uiTestCmd}`. Measure **phone, tablet and desktop, all three** (measuring one is a false pass). Not size but "is it visible" (ancestor clipping, `elementFromPoint`, screenshots). Touch targets 40px+.
- **8-E Languages** — `{i18nCheckCmd}`. 0 hard-coded strings · keys paired across languages.
- **8-F Accessibility** — `type="button"` · `aria-label` on icon buttons · `role="switch"` on toggles · AA contrast · never remove focus rings.
- **8-G How to confirm** — ✅/❌ per item with file:line quotes. Fix misfits right away, rebuild and re-verify (no "later").

## Common extras (when relevant)

- **Multi-tenant isolation** — tenant condition on new queries and routes. Call with another tenant's token → prove 403.
- **Live updates** — changed data shows on other screens without reload (room join, change event, receive, refetch on return).
- **Sample of old production data** — new helpers and conversions must fit a few old production rows (format variety: NULL, empty, old formats); check **read-only**. If not, add normalization + a backfill that is safe to run twice.
- **DB structure changes** — for changes auto-sync can't do (ENUM, JSON, etc.), leave the production rollout steps too.

## Step 10 — Real-browser e2e

1. Dev URL only (never e2e against production) 2. Log in per role with `{testAccounts}` 3. Open the changed screens 4. 1–3 core interactions (input → save → display · open dialog → confirm → closes) 5. 0 console errors 6. 0 unintended 4xx/5xx 7. Restore test data

**What the AI may fix automatically = selectors, waits and timing only.** If API responses, formulas, permissions, state transitions or payment/signature/auth flows differ, **report only** — never change test expectations to make them pass. Stop immediately on any permission-bypass patch.

## API test pattern

```bash
cd {backendDir}
node test-xxx.js   # log in → call → check
rm test-xxx.js     # always delete
```

## Never

- "Verified" without calls · "build succeeded" without running the build · "done" with errors present · covering step 8 in one line.
- Changing an existing account's password during tests.
