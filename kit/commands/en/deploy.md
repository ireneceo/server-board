# /deploy — release to production (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".
> Fable: if the "Fable" setting is "no" (this server's Claude account can't use the Fable model), replace the Fable steps below with **self-verification numbers + "not Fable-verified (self-verified)"**, and before a production deploy of a hard-to-undo change ask {{OWNER}} "Deploy on self-verification only?". It will never become available, so don't add it to the Fable wait list.
> **Never write production server addresses, accounts, keys or DB names in this document — keep them only inside the deploy script and server settings.**

> **Absolute rule:** if {{OWNER}} hasn't ordered a deploy, don't deploy. A finished build is never a reason to deploy automatically.
> On a server that uses the board, **the board runs the deploy command itself**; AI sessions only "prepare" and "hold" (below).

---

## ★ Deploys go out from "a clean copy of the last commit"

- The deploy script makes a copy of the HEAD commit in a temp folder and does checks, build, transfer, migrations and records **all from that commit**. The working folder is read only.
- **Uncommitted changes in the working folder = another session's work in progress.** Leave them out and deploy without committing them. No `git add -A`, `git commit -a` or stash.
- Commit only the artifacts the deploy session produced, by path: `git commit -m "…" -- {deployArtifactPaths}` — **before** the deploy (the script reads the committed record).
- The script itself also runs from that commit's version (so another session's uncommitted script edits don't slip in). Commits made after it starts go out in the next deploy.
- Production transfer protects production-side secrets, backups and settings files with a **protect list** — the copy doesn't contain them, so `--delete` could remove them.
- Autosaves go on a separate ref, not the working branch. If the commit to deploy is an autosave (wip), automatic deploy stops.

## Who does what (board runner structure)

| Stage | Who | What |
|---|---|---|
| Deploy prep | AI prep session | Up to "What the prep session does" below. **Never runs the deploy command or connects to production** |
| Checks & run | Board | Machine conditions (new commits since production · HEAD not wip · deploy script committed and same fingerprint as the last success · 0 waiting for Fable · 0 holds · memory · no server-wide lock · previous deploy not failed/unknown) → run `{deployCmd}` → compare `{prodCheckUrl}` → record |
| Test deploy | Board (owner button) | `{deployDryRunCmd}` |
| Deploy button | {{OWNER}} → board | Same runner. AI sessions can't call the deploy, approve or check endpoints |

**What the prep session does**
1. Read the scope going out (commits after `{deployRecordFile}`). If something must not go out now (a half-done feature, a risky DB change, a pending question tied to the deploy), **hold** it:
   ```bash
   curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: http://localhost:{{PORT}}' \
     -d '{"project":"{projectKey}","room":"<session number>","reason":"one-line reason"}' http://127.0.0.1:{{PORT}}/api/deploy-hold
   ```
   Report first line ⏸ "Deploy prep: held — reason". Only {{OWNER}} releases a hold.
2. **Run the pre-deploy checks that look at the dev DB and dev server first** — `{deployGatePreview}; echo rc=$?`
   - 0 → "Pre-deploy checks: passed". If test data is the cause, fix it in the dev DB according to the rules and confirm 0 again.
   - Code or real-data problem, or a value that can't be decided → hold + register the fix as a task. No switching checks off, raising baselines or `--skip-*`. Never touch the production DB.
3. Produce the artifacts that must exist before the deploy and commit only them, by path.
4. Report first line "✅ Deploy prep done". The board announces the result.
- Never: the deploy command (test deploy included), connecting to production, bypassing checks, announcement banners/emails, handing a refused command over to the board.

**After the deploy**
- Success: if the script printed a "deploy session commit" line, commit exactly that, by path only.
- Failure / unknown: fix the cause **on the dev server** and commit → redeploying is {{OWNER}}'s button (or the established auto-retry rule). If the result is "unknown", check production **read-only**. No improvised rollbacks.

---

## When {{OWNER}} ordered `/deploy` directly in this session (including servers without the board)

### Step 0 — Version and release notes
The right way is for the deploy script to do this itself (people forget steps by hand). If the script prints a "deploy session commit" line, commit it as is.

### Step 0-B — Check the Fable wait list
If a hard-to-undo change is waiting for Fable, the rule is "deploy after Fable passes". If {{OWNER}} ordered `/deploy` directly, treat that as approval and deploy, but list the waiting items in the report ("deployed including N items waiting for Fable").

### Step 1 — Pre-checks (for human eyes — the blocking gates live in the script)
```bash
curl -sf {devHealthUrl} | head -c 200
cd {projectDir} && git status --short      # deploy without uncommitted changes — report "N left out"
{deployDryRunCmd} 2>&1 | tail -40
```
All three must be normal to proceed. On failure, stop and report the output as is.

### Step 2 — Actual deploy
```bash
cd {projectDir} && {deployCmd}
```
- **Don't start heavy work while the deploy runs** — dev builds, Fable verification, browser tests, other projects' builds. If they overlap, the deploy build gets killed by memory protection. Use a deploy-in-progress marker (pid file) so machines also block other sessions and other deploys.
- Steps the script should have (recommended): clean copy → pre-checks + **code gate** (health checks, invariants — exit 1 on failure) → change list → production backup → backend/frontend transfer (protect list) → dependencies → DB migrations (safe to run twice) → restart → production check → record the deployed commit.
- Gate-skipping options are **for incident hotfixes only**. Using them routinely is the same as having no gate.

### Step 3 — Verify the deploy
```bash
curl -sf {prodHealthUrl}
curl -sI {prodCheckUrl} | head -3
```
"Deploy succeeded" only when all are normal. Otherwise report the output as is.

### 3-B — What the deploy script does along the way (if present)
- Close feedback only through an **explicit trailer** in the commit message (e.g. `Feedback-Closes: 213`) — scraping `#number` from the body also closes quoted numbers. Never close items without a reply.
- Dev status and release notes: values the machine knows (commit range, time, rollback path) are filled in by the script, not written by people.

### Step 4 — Release notes
- Only items users can see, in every supported language. Announcement banners and emails only on {{OWNER}}'s instruction.

---

## Never
- Deploying without an order · auto-deploying because a build finished · an auto (skip-confirmation) option on the first deploy
- Exposing secrets (.env etc.) in chat — change them directly on the server
- Touching other projects' files, DBs or processes on the same server

## On failure
- An error at any step → block the next steps (`set -euo pipefail`) → report the output as is.
- Failure before transfer = production is in its previous state. Check failing after restart = find the cause in the production logs, then decide rollback/hotfix **after {{OWNER}} approves**.
- Only **show** the one-line rollback command using the backup path the script left (don't run it before approval).
