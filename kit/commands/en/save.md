# /save — save the session (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".

Write the conversation context and work state so far into a file so a new session can pick it up as is. **Separate from committing code.**

## 1. Update the notes file — `{stateFile}`

```markdown
## Current work status
**Last updated:** [date and time UTC]
**Work status:** [in progress / done]

### In progress
### Done (this session) — task · one-line description · key files
### Next up
### Key changes — code · settings · problems solved
### Waiting for answer / Later (if any) — what · why · what to do when answered
```

## 2. Record the git state

Write the list of changed files · uncommitted changes · latest commit hash into the notes file too.

## 3. Notice

Where it's saved · summary · how to resume:
```
I want to continue the previous session. Read {stateFile}.
```

## Caution

- Never write sensitive information such as passwords, API keys or tokens.
- If another session is writing the same notes file, don't overwrite it — edit only your own section.
