# /dev-done — wrap up the dev session (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".
> Fable: if the "Fable" setting is "no" (this server's Claude account can't use the Fable model), replace the Fable steps below with **self-verification numbers + "not Fable-verified (self-verified)"**, and before a production deploy of a hard-to-undo change ask {{OWNER}} "Deploy on self-verification only?". It will never become available, so don't add it to the Fable wait list.

The board finds "last dev-done" from the **commit containing "dev-done"** in git — always put that word in the commit title.

**Run everything below, in order. If a single step is missing, it isn't dev-done.**

---

## Step 0 — Automated guards (all must pass before going on)

```bash
cd {projectDir}
{deployGatePreview}   # same command as the production deploy "code gate" — catches here what used to show up only when the Deploy button was pressed
{isolationTestCmd}
```
- Any failure → stop dev-done, report what broke, fix it, then run again.
- Pre-deploy checks may also look at **dev DB and dev server state** (e.g. other sessions' test data). If they trip, don't wave it off as "another session's"; fix it as the check instructs. Never switch off or skip a check.

### Step 0-F — Check the Fable verdict (the same way the hook does)

```bash
REPO={projectDir}; GATE_PATHS=({gatePaths})
CHANGED=$(git -C "$REPO" status --porcelain -- "${GATE_PATHS[@]}")
LAST=$(jq -r '.commit // empty' "$REPO/.claude/.fable-gate.json" 2>/dev/null)
if [ -n "$LAST" ] && git -C "$REPO" cat-file -e "${LAST}^{commit}" 2>/dev/null; then
  COMMITTED=$(git -C "$REPO" log --format=%H "${LAST}..HEAD" -- "${GATE_PATHS[@]}"); else COMMITTED=""; fi
if [ -z "$CHANGED$COMMITTED" ]; then echo "✅ no source changes since the last verdict"; else
  FP=$(printf '%s\n%s' "$CHANGED" "$COMMITTED" | sha256sum | cut -d' ' -f1)
  SAVED=$(jq -r '.fingerprint // empty' "$REPO/.claude/.fable-gate.json" 2>/dev/null)
  [ "$FP" = "$SAVED" ] && echo "✅ verdict exists for this state" || echo "⚠️ changes without a verdict"
fi
```
If `⚠️`, decide by the shared rule:
- **Fable scope** (money, production DB, permissions, public URLs, outgoing messages, deletes, protected areas, calculations, new designs) → resume after `/fable-verify` PASS. If limits block it, wait list + `unavailable` marker · dev-done continues, but **production deploy waits until Fable passes**.
- **Not in scope** (screens, wording, small bugs, docs) → self-verification numbers + "not Fable-verified (self-verified)". Write no marker.
- "No changes" is not "verified". A commit is not verification.

## Step 1 — Collect today's work

```bash
cd {projectDir} && git diff --name-only HEAD~5
```

## Step 2 — Add history to `{devPlanFile}` (Edit required)

- Set the "Last updated" date at the top to today.
- `## ✅ Done: [task title] (YYYY-MM-DD)` + a task table (task · description · status) + list of changed files.

## Step 3 — Review and update related docs (Read + Edit)

- Pair changed areas ↔ docs with `{docMap}` (e.g. UI → design guide · colors → color guide · DB → schema doc · permissions → rules file · user features → help/wiki).
- Read → fix what's out of date → if nothing, "reviewed, no update needed".
- If there were recurring patterns or important decisions, consider updating memory (no duplicates).

## Step 4 — Update `{stateFile}` (Write)

```markdown
## Current work status
**Last updated:** [date]
**Work status:** done
### In progress
- none
### Done (this session)
- …
### Next up (only what {{OWNER}} asked for — otherwise "none — waiting for instructions")
- [the plan's next unfinished item, concretely]
```
(If there is a progress file such as the board's progress box, update it too — dates and done marks only when a real commit exists.)

## Step 5 — Confirm the updates (Read)

Re-read the top of the dev plan, the notes file and the docs fixed in step 3 to confirm the changes landed. If not, redo steps 2–4.

## Step 6 — Git commit and push

```bash
cd {projectDir} && git status
git add <paths changed in this session…>   # never include other sessions' uncommitted changes
git commit -m "chore: dev-done YYYY-MM-DD — [summary]"
# push only if the "Push" setting is "yes" — exactly that command and branch (never force). If a key or permission error blocks it, don't work around it; report "push failed — one-line error"
```

## Step 7 — Backup

```bash
BACKUP_DIR="{backupDir}/dev-daily/$(date +%Y%m%d)"; mkdir -p "$BACKUP_DIR"
tar -czf "$BACKUP_DIR/backend.tar.gz"  --exclude=node_modules -C {projectDir} {backendDir}
tar -czf "$BACKUP_DIR/frontend.tar.gz" --exclude=node_modules --exclude=dist -C {projectDir} {frontendDir}
[ -n "{backupDir}" ] && find "{backupDir}/dev-daily" -mindepth 1 -maxdepth 1 -type d -mtime +7 -exec rm -rf {} + 2>/dev/null   # remove backups older than 7 days
{testDataCleanupCmd}   # [check] test data older than 7 days — dev DB only
```

## Step 7-B — Production feedback replies (if the project has feedback · never skip)

Draft a reply for **every** feedback item handled in this session — no reply means, to the user, "I said something and nothing happened".
| Situation | Status | Reply |
|---|---|---|
| Fixed and deployed to production | done | what changed · where to see it |
| Fixed, not deployed yet | in progress | what was done + "in the next deploy" |
| Partly done | in progress | what's done / what remains |
| Waiting on a decision or outside party | unchanged | what it's waiting for |
| Decided not to do | on hold | reason (only what {{OWNER}} decided) |
- Never move unapproved items to in progress or done. Write in the user's language (no file names, function names or commit hashes).
- Replies send notifications to customers → this step **writes drafts and runs only the dry-run** (`{feedbackReplyCmd}` without `--apply`) and puts its output in the report. Run `… --apply` only when {{OWNER}} says so in this session, or let the board's «Send reply» / «Auto-send replies» send them. Use an idempotent script that skips identical replies.

## Step 7-C — Deploy gate preview once more

```bash
cd {projectDir} && {deployGatePreview}; echo rc=$?
```
- 0 → "Deploy gate preview: passed". Failure → fix it if you can and run again; if you can't, report first line ⏸/❌ (never ✅).

## Step 8 — Final report

```
## Dev-done report
### Work finished today
### Production feedback replies (ID · status · full reply text)
### Updated docs / doc review result
### Git — commit · push · deploy gate preview
### Backup location
### Next task (concretely, from the dev plan)
### Where to check — {devUrl}/… — one line each on what to look at
```
- Record changes per worker (`[Claude Code]`, `[Codex]`, etc.), cross-checked against the git result.

## Checklist

changes checked · dev plan history · docs reviewed/updated · memory reviewed · notes file · updates confirmed · commit · push · backup · feedback replies · gate preview · report — **all of them.**

## Caution

- Saying "updating…" without using tools is a lie. Production deploys go separately through `/deploy` (or the board's button).
