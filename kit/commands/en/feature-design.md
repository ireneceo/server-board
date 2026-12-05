# /feature-design — design a large new feature (kit command)

> Values: `{name}` is read from the same-named field in the "Dev command settings" section of this project's `CLAUDE.md` (`{projectDir}` = this project's folder). If a field is missing or "none", skip that step and add one line to the report: "skipped — not configured".
> Fable: if the "Fable" setting is "no" (this server's Claude account can't use the Fable model), replace the Fable steps below with **self-verification numbers + "not Fable-verified (self-verified)"**, and before a production deploy of a hard-to-undo change ask {{OWNER}} "Deploy on self-verification only?". It will never become available, so don't add it to the Fable wait list.

Design a large new feature in **6 steps**. Get approval at each step before moving on. Output goes to `{designDocsDir}`.

> Designing a new feature is Fable `design` under the shared rule. Research, measurements and drafts are done by the working model; **the design judgment goes to Fable once, bundled** (feasibility, cut lines, risks, gaps) and is put up for approval. Don't call it separately for each step.
> One verification after building completes the topic's allowance. The working model builds only within the agreed design scope.
> If Fable can't be called, **don't start building** — write the research up as a doc and put it on the Fable wait list (`kind:"design"`).

## When to use it

- Use for: 3+ new DB models · several new route files · new role-specific screens · external integrations, payments, mail pipelines
- Don't use for: bugs, wording, a single feature — the normal flow (requirements → screens → technical design → build → verify) is enough

## 6 steps

1. **Feature definition** — name · purpose · core users · use cases · relation to the existing system · success criteria · out of scope → confirm "the direction is right"
2. **API structure** — `METHOD /api/path` · role/auth · request · response · errors · which route file → approval
3. **DB structure** — tables · columns · indexes · ENUMs · relations · plan for adding models/relations · migration strategy (including production rollout and backfill) → approval
4. **UI flow** — screen list (list/detail/form) · menu, routes, role guards · state and data source per screen · dialogs, empty/loading/error · responsive · languages (`{languages}`) · reuse of existing shared components → approve a text wireframe
5. **Code generation** — models → migrations → routes → server registration → types → API client → screens → menu, routes, guards → translations → mail. Follow the step 2–4 specs exactly (no additions). Short report per file. Done = `{buildCmd}` succeeds + 0 type errors
6. **Test scenarios** — normal (write → read → update → delete) · permissions (other role/tenant → 403/404) · edges (0, null, empty, max, duplicate) · errors (missing required, wrong type, missing reference) · side effects → real HTTP with a temporary script → delete it → all pass → `/verify`

## Docs

- `{designDocsDir}/<feature>_DESIGN.md` (steps 1–4) · `<feature>_TESTS.md` (step 6). If one exists, add to it — one doc per topic.

## Never

- Skipping steps 1–4 and coding right away · adding things not in the design · moving to the next step without approval · "done" without step 6 · using this command for small work (too costly) · filling screens with fake data
