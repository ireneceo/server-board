# /arch-audit — periodic audit of structural erosion (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".
> Fable: if the "Fable" setting is "no" (this server's Claude account can't use the Fable model), replace the Fable steps below with **self-verification numbers + "not Fable-verified (self-verified)"**, and before a production deploy of a hard-to-undo change ask {{OWNER}} "Deploy on self-verification only?". It will never become available, so don't add it to the Fable wait list.

Catches not bugs but **the structure slowly crumbling**. At the end of large work or once a month. Output: "current state → risks → remedies (do directly vs needs {{OWNER}}'s approval)". **Everything measured — no guessing.**

## Step 1 — All guards

```bash
cd {projectDir}
{runtimeCheckCmd}
{staticGuardCmd} --verbose
{uiTestAllCmd}
```

## Step 2 — Debt trend (against the ratchet baseline)

```bash
node -e "const b=require('{projectDir}/{ratchetBaselineFile}');
for(const k of Object.keys(b)){const v=b[k]||{};const t=Object.values(v).filter(n=>typeof n==='number').reduce((a,x)=>a+x,0);
console.log(k, Object.keys(v).length+' files', 'total', t);}"
```
- Did the **total go down** since the last audit? If so, tighten the baseline to lock it in. If unchanged or up, name the 3 files causing it.

## Step 3 — Measure the structure

```bash
wc -l {backendRoutesDir}/*.js | sort -rn | head -8                         # routes that are too big
find {frontendSrcDir} -name '*.tsx' | xargs wc -l | sort -rn | head -8      # components that are too big
grep -LE "{authMiddleware}" {backendRoutesDir}/*.js                         # route files without auth
```
- If a file without auth newly appears outside `{publicRoutesBaseline}`, **report it immediately + it's in Fable gate scope**.
- Also watch for growth in places that bypass the shared response helpers.

## Step 4 — Doc freshness

If key docs such as architecture, ERD or permission tables are stale or don't match this change, update them or report that they need updating.

## Step 5 — Report

```
## Arch audit YYYY-MM-DD
1. Guards: runtime ✓/✗ · invariants ✓/✗ · screens ✓/✗
2. Debt trend: N (±) per item
3. New risks: new files missing auth / new giant files / more helper bypasses …
4. Actions: done directly (baseline tightening etc.) vs needs approval (refactor candidates by priority)
```

## Never

- Refactoring `{lifelineCode}` directly inside this command — findings go only as far as the report; surgery needs approval + the Fable gate
- Re-recording the baseline while debt has **gone up** (that disables the freeze)
- Reporting "the structure is healthy" without measurements
