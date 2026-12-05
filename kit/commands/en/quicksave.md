# /quicksave — quick save before clearing the conversation (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".

**Purpose:** leave the current state within 30 seconds so work can resume right away. Only the 3 essentials of `/save`.

## 1. Git commit (if anything changed)

```bash
cd {projectDir} && git status --short
```
If there are changes, add **only the paths this session changed** in a one-line commit (no push):
```bash
git add <paths this session changed…>
git commit -m "chore: mid-session save - [one-line summary]"
```
- Never include other sessions' uncommitted changes (no `git add -A` — another session's work in progress may be in the same folder).
- If the project keeps autosaves on a separate ref (e.g. `refs/autosave/*`), use that instead of a commit on the working branch.
- No changes → "commit skipped — no changes".

## 2. Update only the essentials of the notes file — `{stateFile}`

```markdown
## Current work status
**Last updated:** [YYYY-MM-DD HH:MM]
**Work status:** paused (to be resumed)

## ⚡ Quick resume
Read the notes file and continue development.

## 🔖 Where it stopped
**Last task:** [1–2 lines]
**Very next task:** [1–2 lines]
**Context to keep:** [1–3 key decisions · what was being tested]

## 📦 Session summary (5 lines max) · last commit
```
- Leave existing sections such as "Next up", "Environment / auth status", "Key doc locations" and "Recovery guide" **as they are** — only the time, stop point and summary are newly written.

## 3. Notice (3 lines max)

```
Quicksave done — commit: [hash / no changes] · notes file: updated [time]
You can clear now. In a new session: "Read the notes file and continue development."
```

## Don't

Health checks, builds, server restarts · adding dev plan history (`/dev-done`'s job) · memory updates (`/dev-done`'s job) · long reports · waiting for answers.
If it takes more than 30 seconds, `/save` is the right one.

| Command | Time | Commit | Notes file | Dev plan history | Memory | Checks | Backup |
|---|---|:-:|---|:-:|:-:|:-:|:-:|
| `/quicksave` | 30 sec | ✅ | essentials | ❌ | ❌ | ❌ | ❌ |
| `/save` | 2–3 min | — | full | ❌ | ❌ | ❌ | ❌ |
| `/dev-done` | 5–10 min | ✅ | full | ✅ | ✅ | ✅ | ✅ |
