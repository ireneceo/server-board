# /fable-verify — Fable independent verification gate (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".
> Fable: if the "Fable" setting is "no" (this server's Claude account can't use the Fable model), replace the Fable steps below with **self-verification numbers + "not Fable-verified (self-verified)"**, and before a production deploy of a hard-to-undo change ask {{OWNER}} "Deploy on self-verification only?". It will never become available, so don't add it to the Fable wait list.
> Source of truth: `~/.claude/CLAUDE.md` "Fable usage rules". Project rules only add examples of "what is hard to undo".

**When** — completion check of hard-to-undo changes (money, production DB, permissions, URLs open without login, outgoing messages, deletes, protected areas) · calculations and statistics · verification design · UX review of new screens / core flows.
**When not** — screen polish, small bugs, wording → self-verification numbers + "not Fable-verified (self-verified)".

---

## Step 1 — Independent verification by a Fable sub-agent

Call the Agent tool with `model: "fable"`. At most 2 per topic (design 1 + verification 1); bundle follow-up fixes into one.
Pass **facts only, briefly** — don't hand down a "what to look at" checklist:

> You are the independent verifier (Fable) for {projectName}. Decide **by actually running and calling things** whether the change below may go to production. Don't hand out passes; when in doubt, FAIL.
> - Original request (report / instruction):
> - Change scope: commits `<last passed commit>..HEAD` + uncommitted
> - Design docs:
> - My self-verification numbers:
> - Check tools available: {checkCmds} · real HTTP on the dev server (always delete temporary scripts)
>
> Output: evidence for the verdict (real command output / response excerpts) · blocking / non-blocking findings · the last line exactly `VERDICT: PASS` or `VERDICT: FAIL`.

## Step 2 — Handle the verdict

### PASS → write the pass marker

```bash
REPO={projectDir}
GATE_PATHS=({gatePaths})
# ★ Compute the fingerprint "exactly the same way" as the stop hook (printf, same separator). If it differs, the gate never opens even with a marker.
CHANGED=$(git -C "$REPO" status --porcelain -- "${GATE_PATHS[@]}")
HEADC=$(git -C "$REPO" rev-parse HEAD)
FP=$(printf '%s\n%s' "$CHANGED" "" | sha256sum | cut -d' ' -f1)
printf '{"fingerprint":"%s","commit":"%s","ts":%s,"by":"fable"}\n' "$FP" "$HEADC" "$(date +%s)" > "$REPO/.claude/.fable-gate.json"
```
- Always keep `commit` — it's the baseline for the next verdict. Without it the "committing makes it go quiet" hole opens again.

### Fable can't start (limits, usage exceeded, overload) → wait list

Retry other errors once. "Too much hassle" or "takes too long" doesn't count.
1. **Actually run** self-verification and record it **in numbers**. Never write Fable's part as "passed".
2. Put it on the wait list (if there is a board):
   ```bash
   curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: http://localhost:{{PORT}}' --data-binary @- http://127.0.0.1:{{PORT}}/api/fable-wait <<EOF
   {"room":"<session number>","kind":"gate","title":"one-line title","need":"commit range · changed files · design docs · self-verification numbers · points not decided","resetAt":"reset time (if known)"}
   EOF
   ```
3. In `{stateFile}`: `### Later — waiting for Fable: what · when limits reset · what to do then`.
4. Write the marker with `by:"unavailable"` — the hook lets it through, but it stays distinct from "verified":
   ```bash
   LAST=$(jq -r '.commit // empty' "$REPO/.claude/.fable-gate.json" 2>/dev/null)
   if [ -n "$LAST" ] && git -C "$REPO" cat-file -e "${LAST}^{commit}" 2>/dev/null; then
     COMMITTED=$(git -C "$REPO" log --format=%H "${LAST}..HEAD" -- "${GATE_PATHS[@]}"); else COMMITTED=""; fi
   FP=$(printf '%s\n%s' "$CHANGED" "$COMMITTED" | sha256sum | cut -d' ' -f1)
   printf '{"fingerprint":"%s","commit":"%s","ts":%s,"by":"unavailable"}\n' "$FP" "$HEADC" "$(date +%s)" > "$REPO/.claude/.fable-gate.json"
   ```
5. Report first line `🕓 Later — waiting for Fable: …` · body "not Fable-verified (self-verified)" · **production deploy waits until Fable passes.**
6. Once limits reset and you get a verdict, remove it from the wait list (`{"room":"<session>","done":true}`).

### FAIL → write no marker

- Report Fable's findings as they are → fix → run `/fable-verify` again. Never pass it on "the code looks right".

---

## Caution

- Reporting a Fable-scope change as "verified" without this command is a violation.
- The working model running checks itself and writing a `by:"fable"` marker is also a violation.
- The marker is tied to **the fingerprint of the current change state**. Further edits change the fingerprint and reopen the gate — that's normal.
- If you keep a force-pass switch (`.fable-gate-skip`), make it **expire automatically after 24 hours**. Open-ended switches get forgotten and stay on for weeks.
- The hook looks at **uncommitted changes + source commits since the last pass** together. **A commit is not verification.**
