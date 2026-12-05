# /restore — restore the dev server (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".
> **Dev server only.** Production restores are never done with this command (the deploy script's rollback path + {{OWNER}}'s approval).

## Step 1 — Ask what to restore

```
What should I restore?
1. Dev server code + DB
2. Dev server DB only
3. Dev server code only
```

## Step 2 — Show the backups

```bash
ls -lh {backupDir}/dev-daily/ 2>/dev/null | tail -7     # daily code backups
ls -lh {dbBackupDir}/ 2>/dev/null | tail -7              # DB backups
cd {projectDir} && git log --oneline -10                 # candidate commits for a code restore
```

## Step 3 — Restore (only after approval)

### DB
```bash
{dbDumpCmd} | gzip > {dbBackupDir}/pre_restore_$(date +%Y-%m-%d_%H%M%S).sql.gz   # 1) back up the current state first
gunzip -c <chosen backup.sql.gz> | {dbRestoreCmd}                                 # 2) restore
{backendRestart}                                                                  # 3) restart
```

### Code
```bash
cd {projectDir}
git status --short          # if there are uncommitted changes, first check whose they are — if another session's work in progress, stop and report
git branch backup/pre-restore-$(date +%Y%m%d%H%M)   # keep the current position as a branch
git reset --hard <commit>   # (only when there are no uncommitted changes and it was approved)
{buildCmd}
{backendRestart}
```
- Never wipe uncommitted changes with stash or checkout — they may be another session's work.

## Step 4 — Confirm the restore

```bash
curl -s {devHealthUrl}
# basic checks such as DB table counts (with the project's DB client)
```

## Never

- Skipping the backup of the current state before restoring · skipping the health check after restoring
- Touching other projects' DBs or files on the same server · exposing passwords on the command line or in chat
