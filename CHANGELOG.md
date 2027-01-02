# Changelog

## [Unreleased]

## [0.7.15] - 2027-01-02

- **Optional: dev sites behind the sign-in gate no longer wait for the board** — a tiny separate program, `dev-gate`, can answer nginx's sign-in check, so dev sites keep opening while the board is busy or restarting. On our server the check used to take over half a second 13–36 times in a 50-second test; with `dev-gate` it was 0 times, and restarting the board caused no errors on the dev sites (measured with the gate installed but switched off for each site). Nothing changes until you turn it on: start the program with the command in the «Dev-site sign-in gate» row of `docs/OPERATIONS.md`, then run `kit/board-gate-install.sh` again. If `dev-gate` stops, the board answers in its place. Restart the two one at a time — `pm2 restart all` stops both, and the dev sites are blocked for a moment.
- **The board checks that `dev-gate` is really ours** — once a minute it asks for a signed answer, and shows a card if the program is down or another program has taken its port. After a board update it restarts a `dev-gate` that still runs old code.
- **Safer gate install and removal** — `kit/board-gate-install.sh` now puts everything back if it stops partway, no longer risks emptying a site file that is a link when it restores, and reads the board port from `config.json`, so there is no port to edit by hand.
- **If `projects.json` or `config.json` cannot be read, the gate stays closed** — it uses the last settings it read, or blocks if it never read any, instead of letting requests through.
- **See what your projects spend on AI APIs (OpenAI and others)** — today, this month and last month, by project and purpose, under «Usage» and in the «External services» window. Only the owner sees it. The board adds up amounts your projects already log (a log file, a table in the dev database, or a script) and only reads them, every 10 minutes; it covers this dev server only, and may differ slightly from the bill. Add `aiUsage` to the project in `projects.json` to turn it on; see `docs/SERVER-GUIDE.md`.
- **Plan cards are easier to read** — plan titles use normal text size with the status on its own line, and buttons on plan and schedule cards no longer wrap inside the button on phones.

## [0.7.14] - 2027-01-02

- **Less work when the board rebuilds its page data** — that work blocks every other request, including the sign-in check nginx makes for each dev-site file, so dev sites behind the gate could stall. The board now repeats far less, pauses between short steps so other requests get through, and does not rebuild when nothing changed. This reduces the stalls but does not remove them: on a busy board with many sessions we still measured waits of 1–3 seconds. Any freeze over half a second is written to the daily log with the part that caused it (`loop-stall`).
- **Docs: what «contact the makers» sends, in full** — the name and nickname boxes are prefilled (edit or clear them), and a random install key and per-sender code go along so replies reach the right person.
- **Clearer state for a batch verification session you wrote to** — a message you left for it no longer shows as «Answered»; it now says «Message sent — verification waiting its turn». While the session is still working, the «Verify» row and the deploy button both say it is running. Only the labels changed.
- **Numbered command cards: «finished» no longer means «applied»** — when the session with the newest number ended with ✅ after you said not to apply it, the board still treated that number as live, removed the older card and refused to take it again. It now looks at the report and your answer; if they do not say, it asks that session once.
- **«Show separately» fully undoes «newer replaces older»** — older numbers can be posted again and new sessions are no longer told to stop at the commit. Cards that name their line anything other than `bundle` are now grouped with unnamed cards for the same command.
- **«It's already applied» is no longer counted as a rejection** of the command.
- **`kit/bin/collab-guard-stats` runs again** — it looked for `projects.json` inside `kit/` and stopped with an error. It now reads the board folder, and prints one line when there is nothing to count yet.
- **«Later» reports wake at the right time** — when a 🕓 report wrote its time after a date with a closing bracket, a weekday or a Korean particle, for example «내일(12-27) 오전 9시», the time was missed and the session was woken at midnight instead.
- **Deploy result cards show their recommendation once** — the same text appeared twice on the card.

## [0.7.13] - 2027-01-01

- **You can now write to the makers from your board** — the receiving address is open, so the «contact the makers» line now appears at the top of the guide and at the bottom of the page. Write a message, attach files, and read replies under «My inquiries». Nothing is sent until someone presses «Send». To turn it off or allow only the owner, set `"feedback": {"send": "off"}` or `"owner"` in `board/config.json` and restart the board.

## [0.7.12] - 2027-01-01

- **A deploy you pressed no longer gets dropped before it starts** — three causes are fixed: it gave up after 45 minutes when a low-priority overnight check was running (that check gives way to deploys anyway, so the deploy no longer waits for it); it treated a batch verification session that paused or went quiet for a moment as «did not pass» (the board now wakes the session, and starts a new one only after two tries); and a task that had already been pushed back three times could run alongside a deploy (it now always gives way).
- **Scheduled checks wait for deploys and batch verification** — a scheduled check stops working sessions, so it could cut off the verification a pressed deploy was waiting for. It now waits until the deploy or verification ends, and the card says so. Six hours past its time it is skipped once, with the reason shown. Time the board itself keeps a deploy's session stopped no longer counts toward that deploy's six-hour limit.
- **Why a deploy stopped, in one line** — under the deploy button you now see the stage, the reason and what to do next: yellow when there is something for you to do, gray when it is just waiting. Before, the reason was only in the tooltip and was sometimes missing.
- **Optional: a deploy ships only the commits that existed when you pressed** — commits made during verification go in the next deploy, unless verification fixed something or a later commit touches the same files or dependency lock; then the range widens and is verified again. This is on only for projects with batch verification, no prep session, and a deploy script that accepts `DEPLOY_PIN_COMMIT` and prints `[pin] <commit>`; see the server guide. Other projects deploy as before. With it on, fixes made after a failed deploy check are verified again and the deploy then continues by itself.
- **AI tests are not repeated for the same work** — work that was already tested and is waiting for your answer, or has not changed since its test, is no longer put into another AI test batch, and is taken out of batches still in the queue. A batch in the queue now shows the name of its first task.

## [0.7.11] - 2026-12-31

- **A session you just continued is no longer asked to report again** — if you sent a follow-up while the board was still reading the session list, the board could act on the old report and queue «finish what is left», «apply it and report again» or a next stage for a session that was already working. It now skips that session and looks again on the next refresh.
- **More «not on the test server yet» reports are recognized** — a bare «It is not live yet.» right after the result, a second line that refers to the first, and sentences that also mention production («not on the test server yet, production with the next deploy») now show «Waiting to be applied» instead of «Done».
- **No more pause on unusual link lines** — a report line with many broken links in a row could hold up the board for over a second.

## [0.7.10] - 2026-12-31

- **Fewer false «Waiting to be applied» labels** — finished work was sometimes labelled «Waiting to be applied» because its report used similar words for something else: a check note about what you see «after you apply» something on the screen, a note that a project has not been deployed to production yet, or a sentence such as «the plan has not gone up yet». Those sessions now stay «Done». Reports that say the change is not on the test server yet are still caught.

## [0.7.9] - 2026-12-31

- **«Waiting to be applied» instead of «Done»** — a session could report «✅ done … not on the test server yet» and the board still showed «Done» with «✓ Mark done», while the check link opened the old screen. Such work is now shown in amber as «Waiting to be applied». Its main button is «🚚 Apply to the test server»: the session carries on, and if a person must run a command it appears as a card at the top (projects with `"bundle"` build one bundle). It is left out of AI completion, AI tests and «Mark all done», and its check links say «Still the old screen». It clears when the change is in. Work waiting for a bundle stays in this state until that bundle is confirmed in, not just until the command card is posted. Sessions that finished before the update are only labelled, not woken.
- **Asked once: go back to «One at a time»?** — 0.6.105 made «One at a time» the default for «In parallel» again, but projects where «Automatic» had been picked stayed on it without a word. After this update the board asks once for each such project. Projects set in `projects.json` are not asked.
- **In projects with `"bundle"`, only one session is asked to build** — when several finish with «not on the server yet», the others go to «📦 Waiting for bundle» so they do not each create a number.
- **Handover numbers made only of letters are accepted** — a task number such as `myaxbxfz` after «handed to:» was not recognized, so the session was sent back although it had handed the work over.

## [0.7.8] - 2026-12-30

- **Sessions no longer finish with work left over** — a session that reports ✅ while something is still undone is sent back once to finish it or hand it to another session, naming where it went. Work that was really handed over counts as done. The «↩ Finished tasks to look at again» box is gone.
- **Titles are summaries again, and your request is inside the session** — since 0.7.2 the title line showed the request text itself, which made lists hard to scan. Sessions, queued tasks and done items are now titled with a summary that covers everything you asked for (several tasks in one session get one combined title), and what you wrote is kept out of the list: open a session and «Show the original request» is at the top, in full (for a queued task, click its title; for a done item, expand it). Search still looks in what you wrote first and now always shows the matching part.
- **A deploy continues by itself after batch verification, including fixes made on the way** — when you press «Deploy» and some work is still unverified, the board verifies it first. **What changes for you:** if verification had to fix code, the board used to stop and ask you to press «Deploy» once more; now it goes on and ships those fixes too. Commits that landed during verification count as verified only when the session lists them as checked; if any is missing, the board verifies again, and stops with the reason if they stay unchecked. Clearing a separate deploy block that changed code still asks for one more press.
- **The «verification passed — press Deploy» card no longer lingers** — a card left from an earlier version goes away once you press «Deploy» or new unverified work appears.
- **Fewer false «two sessions on the same screen» cards** — the board now asks only when both titles name the same screen, not when they merely touch the same folder or mention the same project. Each pair is asked about once, sessions already being merged are left out, and a merge still waiting in the queue is no longer cancelled after two hours.
- **What you wrote is shown exactly as you wrote it** — symbols such as ■, ✅ or 🚀 in your own messages and requests were replaced by line icons or dropped. They now stay as typed.

## [0.7.7] - 2026-12-30

- **Tasks you start with a button no longer look like something you typed** — when a button or the board itself wrote the instructions («Release new version», fixing AI test problems, scheduled checks and others), the chat now shows a one-line notice «written by the board» with the full text one click away. Anything you wrote yourself, including notes added to such a task, still appears under your name.

## [0.7.6] - 2026-12-30

- **Automatic conversation summaries no longer look like something you said** — when a conversation gets long, Claude summarizes it and carries on, and that summary showed up as a chat bubble under your name. It is now a one-line notice, and the board no longer counts it as your answer to a question or as a new instruction.
- **Notice lines are readable again in long conversations** — in a long chat the small notice lines were squeezed until their text disappeared.

## [0.7.5] - 2026-12-29

- **Chat bubbles show what you wrote** — the first bubble in a session used to start with the rules the board adds for the AI, pushing your own words out of sight. Bubbles now show only your words (attachments as file names, answers with the question they belong to); messages you sent while a session was working appear under your name instead of as a notice. The full text the session received is one click away.
- **New customer inquiries show up right away** — the board noticed a new inquiry and queued it, but the inquiries list was re-read on its own 20-minute timer, so the card could look empty meanwhile. The list is now re-read as soon as a change is noticed, and `inquiryProbe.everyMin` can go down to 2 minutes.

## [0.7.4] - 2026-12-29

- **Dev sites with sign-in turned off are no longer slowed down** — when the nginx sign-in check is installed but switched off for a site, every request to that site still made the board look up who was connecting, which could add several milliseconds or more each time on a busy server. The board now answers right away. Sites with sign-in turned on work exactly as before.

## [0.7.3] - 2026-12-29

- **«Waiting for bundle» also clears when the command was run directly on the server** — if nobody answered the card but the session reports that the numbered bundle is applied, the board now counts it as in.

## [0.7.2] - 2026-12-29

- **«Done» means applied** — a session that only explains a change, shows a picture, or leaves the server command in its report text is no longer accepted as done. It is asked once to finish the job; if the command is still only in the text, the board posts it as a to-do card. Reports now carry one line saying where it was applied, or who applies it and when.
- **Commands are back for single sessions** — since 0.7.0 a session working alone in a project with `"bundle"` was told to stop at the commit, so the «run this on the server» card could go missing. It now builds the bundle and posts the command itself.
- **Your own words come first** — session, queue, done and question cards start with exactly what you wrote. The AI-made title moved to a small line below.
- **Search finds what you first wrote** — paste the original text (spacing and line breaks do not matter) and that task is listed first; matches found only in titles or reports are listed separately below. Messages you added to a session later are searched too.
- **«Waiting for bundle» clears itself** — once a numbered command is confirmed in, work that was waiting before that bundle was made leaves the list (kept for 3 days under «Already in», with «Not yet» to put it back). Each waiting line also has «Already in».
- A finished card no longer lists check links for another session's work that you already marked done.
- **Work that slipped into the done list is brought back** — once after updating, the last 30 days are checked for sessions that were still waiting, had a step to apply, or had work left. They appear under «↩ Done work to look at again».
- **Contact the makers from the board** — a line at the top of the guide and at the bottom of the page opens one window: write a message, attach files (images, PDF, text, video · 10 MB each, video 25 MB, up to 5), and read replies under «My inquiries». Only the signed-in sender sees their list — not even that server's owner. A line appears at the top when a reply arrives. **Sleeping until a receiving address is published**: with an empty address in `board/support.json` nothing is shown and nothing is sent.
- What is sent, and only when someone presses «Send»: the message, files, the name and server nickname typed in the window, the board version and language (plus a random install key that signs requests). No account IDs, host names, project names or usage statistics. While an inquiry is open the board checks for replies every 30 minutes; with none open it contacts nobody. Turn it off, or limit it to the owner, with `"feedback": {"send": "off" | "owner"}` in `board/config.json`.

## [0.7.1] - 2026-12-29

- When the newer numbered command was posted only in a report and the older one as a card, the older session is now also woken once the newer version is in.
- **No setting needed for «only the newest command»** — in 0.7.0 older numbered commands stepped aside only if the session stated their number or `"bundle"` was set, so on many servers #401 and #402 still sat side by side. Now, when two sessions have posted commands that differ only by number, the newest card (or ⏸ report) asks the final approver once: «If you run #402, can you skip #401?». «Yes» shows only the newest one for that command from then on (new sessions stop at the commit and you build one bundle from the project card); «No» keeps them separate. Nothing is hidden before you answer, and you can change it under «Numbered commands» on the project card. A `"bundle"` value in `projects.json` still wins.
- **Small tasks from different people are no longer grouped in one session** (`batch`), so one person's report and answers do not mix with another's. Defaults are unchanged: `batch` is 1 and batch verification is off unless you turn them on; when a team uses the board and `batch` is on, the project card says so.

## [0.7.0] - 2026-12-29

- **Decisions are buttons** — when a session asks you to choose, the card now shows one button per choice (the recommended one highlighted), always «No — leave as is», and a small «Write another answer». The line «Decide: …» at the bottom says exactly what is being decided. Older cards and ⏸ reports get buttons too, read from «Option 1 / Option A» lines in their text. A session that lists choices only in the text is asked to post them as buttons. For hard-to-undo questions (deploying, deleting, paying) only the final approver sees the «do it» buttons, with a confirmation.
- **One question, one task** — an answer now carries the question's number and «applies to this question only», so «no, leave it» no longer reaches a neighbouring task. Questions from different sessions are no longer merged or removed because their titles look alike. When two sessions seem to work on the same screen, the board tells you once and offers «Merge them» or «Keep separate».
- **Only the newest command is shown** — when several sessions post numbered server commands (bundle 398, 401, 402), the card says «Run only #402» and the older ones step aside; once 402 is confirmed in, the older sessions wrap up by themselves, and if it did not go in, they come back. When you paste output saying a command was refused, the session is told to check the current version first instead of repeating the same request. This works right away for cards that state their number; set `"bundle": true` in `projects.json` to cover every bundle command of a project.
- **One place builds deploy bundles** — with `"bundle"` set, sessions stop at the commit and the project card collects «📦 Waiting for bundle»; «Build one bundle» makes a single one. It also turns on by itself once two sessions have posted the same numbered command line; from then on new sessions stop at the commit and you press «Build one bundle» on the project card. Set `"bundle": false` to turn it off. `{"re": "…"}` also blocks the bundle command in other sessions.
- **Grouped tasks are reported and completed one by one** — a session given several small tasks must report each separately (it is asked once to redo a mixed report), and each has its own «✓ Mark this task done».
- «In parallel» stays «One at a time» by default. If 0.6.105 switched a project back and you want it on, choose «Automatic (fits the server)» on the project card again. Sessions already running together when you switch keep their guard until they finish.

## [0.6.105] - 2026-12-29

- **«In parallel» is back to «One at a time» by default** — 0.6.104 turned on «Automatic» for every project where nothing had been chosen. On a server where sessions prepare numbered deploy bundles, several sessions then built bundles at the same time: numbers collided, a bundle no longer applied on top of the previous one, and questions from different tasks were hard to tell apart. **What changes for you:** projects where nobody picked a setting go back to one session at a time as soon as you update (sessions already running finish normally). If you picked «Automatic» on the project card, or set `"parallel": "auto"` in `projects.json`, it stays on.

## [0.6.104] - 2026-12-29

- **Parallel work now fits the server instead of a number you pick** — «In parallel» on the project card has two choices: «Automatic (fits the server)», now the default, and «One at a time». Each task is sized before it starts (light 1 · medium 2 · large 3), and another session opens only when the tasks change different files, the server has room for that size, and memory and CPU are free right now. So several light tasks can run together while large ones run fewer at a time, and a large task that keeps being passed over gets its turn. The card shows what is running, how much room is left and why nothing more opens. **What changes for you:** projects that ran one task at a time by default may now run several; if you had picked 1 it stays one at a time. Projects with a single repository-wide «verified» mark stay at one until «verify in batches» is on, and so do servers with less than about 5.4GB of memory (unless you set `laneSeats`). Where tasks do run together, every new session of that project works under three rules that used to apply only if you had picked 2 or more: it is told to commit its own files before its last report; it cannot edit, commit, stash or reset files another live session has changed but not committed (`git add -A` is refused too); and builds and Playwright tests must go through `mem-slot`, one after another. More sessions at once also use up your Claude limit faster. If you do not want this, choose «One at a time». If you had picked 2 or 3, that number no longer applies — room on the server decides, up to 4 per project.
- **`mem-slot` no longer waits forever on servers with little swap** — it required 1GB of free swap, so with 1GB of swap or less every build waited an hour and gave up. With less than 2GB of swap it now asks for half of it.

## [0.6.103] - 2026-12-29

- **Small tasks no longer vanish next to a batch verification** — with `batch` set to 2–5 in `projects.json`, small tasks waiting behind «🧪 batch verification» could be opened in the same session. That session's text is replaced with the verification checklist when it starts, so those tasks were marked as started but nobody ever did them. Batch verification now always opens on its own; ordinary small tasks are still grouped as before. If you use batch verification together with `batch`, look through tasks that were started along with an earlier verification and queue again any that were not done.

## [0.6.102] - 2026-12-28

- **Several sessions at once in one project** — until now each project ran one editing session at a time, whatever the tasks were. Set «In parallel» on the project card (2–4) and tasks that change different files run together. Before each task the pre-check estimates which files it will change; a task that touches the same file waits. The board also attaches a guard to every session so it cannot edit, commit, stash or reset files another working session has not committed yet, and builds still run one at a time. Deploys, verification and DB schema work always run alone, and no extra session opens when memory or CPU is short — the line above the queue says why. Default is still one at a time; needs python3 and git.

## [0.6.101] - 2026-12-28

- **Chat with AI: send a task in one press** — when the chat writes a task for you, the box now has «▶ Give to <project>» (and «Edit first»), so there is nothing to copy and paste. It can go to another project's queue, and pressing twice queues it once. When a Fable verdict is needed, the chat now hands you a task box for it, because the read-only chat cannot call other models itself.
- **A booked deploy now goes first** — after you press «Deploy» and it is waiting for verification (or for a hold being fixed), no other new work of that project starts until the deploy is done; use «Run first» if something is urgent. The queue says so. If that verification or fix session is itself waiting for your answer or a usage limit, other work continues. Sessions whose reply is only waiting in the queue no longer count as «working», which could keep a verified deploy from continuing. When there are no unverified commits, the deploy no longer waits for working sessions — they are paused and the deploy starts. While it does wait, the button shows how many running sessions are left.

## [0.6.100] - 2026-12-28

- **Cards with commands to paste now have «✓ Done»** — any card with a recommendation showed «As recommended», even when you first had to run commands, so it was unclear what the button meant. «As recommended» now appears only on cards that just need a decision. If there is something for you to do, the main button is «✓ Done»; when a card has both commands and a decision it is «✓ Done · rest as recommended». A recommendation to skip gets «As recommended — skip it». A card that also needs a decision is no longer closed automatically when the board sees the commands run.
- **AI test summary no longer asks you to fix what is already fixed** — when the pre-check dropped a queued fix because the problem was already solved, the summary offered «Queue a fix» again. It now shows «☑ already fixed» with the commit. Problems being fixed are listed separately and no longer count as your to-do, and a task whose session reported new work after the test is marked «🔁 moved on after the test» with a «Re-test» button. If you queue an «already fixed» problem again anyway, the pre-check is skipped so it really runs.
- **Deploy button shows a readable failure place** — the name of the step where a deploy stopped is no longer cut in the middle of a word.

## [0.6.99] - 2026-12-27

- **Deploy button no longer dead-ends** — when a session hold and an unconfirmed failed deploy were both present, the button showed a list with only «OK» and could never start; it now offers «I checked the last deploy — deploy again».
- **Smoother right after a restart** — the board read all session logs in one go when it started (a stop of up to 12 seconds with about 100 sessions, also for every site behind its sign-in gate) and rebuilt the page on every visit. It now reads the logs with pauses, keeps the built page, and reads usage logs with much less CPU.
- **Heavy checks no longer collide with a deploy** — full health checks, verify-all and e2e suites (`board/heavy-checks.list`, plus `heavyChecks` per project) cannot start while a deploy runs (with `mem-slot-guard` enabled), the board waits for one already running in the same folder before it starts the deploy, and checks (and loops that only wait) left behind by stopped or finished sessions are ended. While a deploy is being prepared, new heavy checks are blocked in that project's folder too; a low-priority (`--low`) check already running under `mem-slot` is stopped and rerun after the deploy; and if a running check does not end within 45 minutes the deploy is not started and a card at the top says so.
- **Commands left by sessions are visible again** — when the board itself ran under PM2, every session command was skipped as «a PM2 server», so the automatic session check always reported «0 leftover commands». **On such boards the automatic session check now really ends idle commands left by finished or stalled sessions** — keep long-running servers under PM2 or systemd, not in a session's background shell.
- **A failed deploy says where it stopped** — the button and the top card show the gate number/step and the line that failed.
- **The «fixed — press Deploy again» card is kept up to date** — it now also shows where the deploy stopped and what failed, and it disappears once you have acknowledged the failure or the fixing session is working again.
- **A hold on a change that is not in the commit no longer stops the deploy** — when the prep session confirms that the held change is not part of the commit being deployed (uncommitted or reverted), that hold is skipped for that commit only; the hold itself stays, and a new commit is held again.
- **Sessions waiting for a check or build are left alone** — a session that reported «🕓 In progress» while its check was still running was stopped after 3 minutes; it now has up to 30 minutes and reads «Waiting for a check or build · continues by itself». The automatic session check also no longer ends running checks or `mem-slot` builds that use little CPU at the moment.
- **`mem-slot`: checks run by a project's `deploy-preflight.sh` go to the front of the memory queue**, because a deploy is waiting for them.
- **One press of «Deploy» now means one prep session** — a prep session that paused, waited for a check or was interrupted by the scheduled check was treated as failed, and later came back to life with a result nobody used, so every press opened another session without deploying. The deploy now follows its own prep session until it finishes, a permission prompt is closed after 90 seconds and the prep continues without that command, older prep sessions are tidied away, and a commit prepared within the last hour is not prepared again. Holds, approval and the deploy script's own checks are unchanged.
- **«Deploy» pressed while the project is paused now really deploys and shows its state** — the prep session ran, but the board never started the deploy command and the button looked as if it had not been pressed. The deploy now takes over the pause (yours comes back afterwards). A press that led nowhere is shown on the button with the reason, and pressing again during the prep no longer opens a second prep session.

## [0.6.98] - 2026-12-27

- **Finished sessions opened from «Find work» now show the whole report** — the report stopped after 200 characters («…») because opening a result puts the cursor in the reply box, and the board does not redraw while you type. The full report and original request now replace the preview in place; your text and cursor stay where they are. Opening a session row also loads the full original request right away instead of leaving it at 400 characters.

## [0.6.97] - 2026-12-26

- **«In progress» at the top now counts only sessions that are working** — sessions waiting for another session of the same project to finish were included, so the number was much larger than «working sessions» below. The yellow line now reads «In progress: 4 · waiting their turn: 12», and opens as two separate lists.
- **Clearer words for sessions that continue by themselves** — «To be continued», «⏭ Next — continue where it stopped» and «Limit lifted · waiting to continue» now say what happens: «Unfinished · restarts by itself», «Stopped by the usage limit · restarts by itself», «Fable verdict pending · asks again by itself», «Was paused · restarts by itself». Messages the board itself queued to wake a session are no longer labelled «Reply sent».
- **An automatic deploy no longer gives up while the fix session is still working** — a fix session that ended its turn with «🕓» (waiting for a check to finish) was treated as failed, so the deploy stopped with «not continued» and had to be pressed again. The board now waits for the final report, within the existing time limit.
- **Deploy result cards only have «✓ OK»** — they are notices, but answering them queued a session with nothing to do. The recommended next step is still shown on the card.
- **Deploy checks that failed on the dev server's rate limit say so** — when the log of a failed pre-deploy check is full of 429 responses and names no broken item, the cause is now «hit the dev server rate limit», with advice to retry after about 15 minutes, instead of a code problem.
- **A session that is itself an AI test can no longer be sent for an AI test.**

## [0.6.96] - 2026-12-26

- **Updates are less likely to fail because of a test that breaks by chance** — the update runs the new release's tests before switching, and three of them could fail for reasons unrelated to the release: the authenticator-clock test when it ran across a 30-second code boundary, the clean-up of the temporary test folder when something was still writing to it, and a session-start test when an item queued by the previous test was still starting. The first now waits for the next code window, the second retries, the third keeps those items from starting. Nothing else changes on an installed board.
- **Source server only: «unreleased changes» now counts exactly the files that ship** — a change to a tool that is not part of the public release was counted (and queued an empty release), while about twenty board files that do ship were not counted.

## [0.6.95] - 2026-12-25

- **A verification session waiting its turn with your answer no longer looks stopped** — after you answered a batch-verification session's question while another session of the same project was running, the project card and the deploy button said «⚠ Verification session stopped», although your answer was simply waiting in the queue. They now say «🧪 Answered — verification waiting its turn», with nothing for you to do. When a stopped session is woken and when a booked deploy opens have not changed.

## [0.6.94] - 2026-12-25

- **Sessions waiting for a stated time are no longer woken early** — when a «🕓» report said «12-25 00:00 UTC», only the date was read, so the board treated the wait as over at its own midnight, marked a batch-verification session as stopped and could replace it with a new one. The time and time zone are now read, the card shows «Waiting until 12-25 09:00», and the session is woken at that moment.
- **A booked deploy is no longer cancelled by answering its card** — the «continues after» card counted as the booking, so confirming, replying to or clearing it silently cancelled the deploy. The booking now stays until you press the new «✗ Cancel deploy» button (project card or top card, owner only); a cancelled deploy says why once at the top. This also applies to the hold-fix follow-up and the automatic redeploy notice. **If you used to close that card to stop a deploy, use the button now.** A deploy you had already cancelled by closing its card before updating stays cancelled.

## [0.6.93] - 2026-12-24

- **A stopped batch-verification session no longer blocks «Deploy» forever** — a verification session that reported «in progress» and then stopped was woken once and then left alone, while the booked deploy kept waiting for it. The board now wakes it again (up to twice, five minutes after it goes quiet); if it still stops, it starts one new verification and the booked deploy follows that one; if that one keeps stopping too, the booking ends with the reason. The «Verify» row and the deploy button say «verification session stopped» meanwhile. Verification results are now also read when the queue is completely empty.

## [0.6.92] - 2026-12-24

- **The «Deploy» button now shows a booked deploy** — after pressing «Deploy» with unverified work, the board verifies first and then deploys, but the button looked as if nothing had been pressed. It now shows each step (queued · verifying · needs your answer · held by a pause · starting soon), and if the deploy did not follow (including when the card at the top was closed, which cancels it), why — or «press once more» when verification changed code. The same goes for a deploy waiting for a hold to be cleared. Before pressing, unverified work is shown on the button and in the confirm box.
- **«In progress» reports no longer sit in «needs your answer»** — a session that ended its turn with «⏸ In progress — no answer needed» (waiting for a background check or build) was listed at the top as a question. It now shows as Working; if it stops or stays quiet for more than 30 minutes, the board queues it to continue. Reports that contain a question still go to the top. The shared rules template tells sessions to write `🕓 In progress — <what it waits for>` in this case; existing installs can copy that line from `kit/templates/en/global-CLAUDE.md` (or `ko/`).

## [0.6.91] - 2026-12-23

- **The 🟠 «differs from the request» line now says what to do** — it read like an error («check the result») with no next step. It now names the part that was done differently and adds a line: if this is fine, mark it done; if not, tell the session (in the done list: nothing to do unless you want a change). Sessions write it as «asked → actual → if left as is», and only when the owner has something to decide.

## [0.6.90] - 2026-12-23

- **Live rooms file for hooks** — the board also keeps `board/log/live-rooms.json` (session id → status and process id, from the session list; rewritten when it changes or every 60 s). A resumed session gets a new process id, so hooks that ask «is that other session still alive?» should look up the session id here instead of the old process id.
- **«Set up» for batch verification: starting it with «Run first» no longer shows «Last setup did not finish»** while the session is still working on it.

## [0.6.89] - 2026-12-23

- **«Develop first, verify in batches» now shows on every project card** — after updating, the row was missing unless someone had hand-written a settings file and registered it in `projects.json`. Now the «Verify» row is always there for the owner with a «Set up» button: a session of that project works out the build and check commands and what must be verified right away, and writes the file. Then tick the box to turn it on (it never turns on by itself). `scripts/verify-split.json` is found automatically — no `projects.json` edit needed.
- **`board/log/room-cards.json`: sessions without a name now carry their kind** (board · agent · scout) as `name`, so scripts reading it no longer see blanks (in the code since 0.6.88).

## [0.6.88] - 2026-12-22

- **«🧪 Verify now» tells you why it has not started** — the project card and the button's reply now show the reason (for example, work is paused for a routine check), and the button is hidden once the batch is already first in line. A batch session that the board briefly stopped to wake up, or that was paused, is no longer counted as failed, which used to queue a second batch. One that stops without a final report is given up after an hour without activity, and deploys stay blocked.

## [0.6.87] - 2026-12-22

- **Development sites behind the sign-in gate load without stalls** — nginx asks the board about every single file, and the board looked up the caller by reading the whole connection table on its main thread each time, on top of copying its entire state file for every timer. The lookup now runs in a small worker (same rules, same answers), and the board copies only what it touches (saving is about 3× faster too). On our server the gate's slowest 10% went from about 1.7 s to under 0.1 s. No nginx change needed.
- **The «Task:» line shows only your request** — notes the board puts in front of it (verify in batches, stage 2/2, pre-start check, team member proposals, data lock) no longer take its place. Existing sessions are fixed too, and the «original request» handed to AI tests is clean as well.

## [0.6.86] - 2026-12-22

- **Your original requests are kept and searchable** — what you wrote in «New task» used to live only in the session transcript, so it was gone from the done list and disappeared for good after 30 days. It is now stored separately, shown as «Original request» on session cards, search hits and the done list, and searched by both search boxes. Tasks removed from the queue or merged into another are found too. Past requests are recovered on the first start.
- **Cards at the top show their whole text** — question and alert cards no longer squeeze it into a short scroll box that hid the choices, and commands in a question or a disk alert get their own «Copy» button.
- **Handing to-dos to AI no longer mentions «Mac Chrome» when «My computer Chrome» is off** — the session's report still had a «to Mac Chrome 0» column, which read as if work was being sent to your browser.
- **To-dos AI sorted as «needs you» stay that way** — when the AI session trimmed a card down to your remaining steps, the board counted it as «can go to AI» again and offered the same cards a second time.
- **The «Task:» line on session cards shows your request again** — it had been showing a fragment of the board's own instructions. Sessions that already exist are fixed too, in both languages.
- **«🔍 Checks»: finished and old checks fold away** — a check whose items are all dealt with, or that is more than 30 days old, moves under «Previous checks», and each kind of check shows when it last ran, what is left and when to run it again (nothing runs by itself). Items a session adds after its first report are now picked up, and the result of handed-off fixes is remembered.
- **«🔍 Checks»: the status follows the check session's latest report** — a check that had ended ✅ could keep showing its first «answer needed» line. Items that need a server window (sudo) point to a card only while that card is open; otherwise they show resolved, partly resolved, left or not verified.
- **The «show all» button on long report cards shows the shortened length again**, and no longer appears on reports that are already shown in full.
- **Hidden rows stay hidden** — the «team members' computer Chrome» option showed even with that feature off, and three rows in the «🔔 Notifications» box were always visible.
- **More reliable update check** — one of the built-in tests run before an update could fail now and then because of timing, which would have stopped the update.

## [0.6.85] - 2026-12-22

- **«💻 My computer Chrome» is now off unless you turn it on** — the earlier «off» switch was stored per server, so boards that updated still showed the box. It is now hidden on every server (top box, card buttons, team option, help text, AI hand-offs, to-do counts) until the owner turns it on in ⚙ Settings «Team». **If you use it, turn it on once after updating**; paired computers and past jobs are kept.
- **Develop first, verify in batches (optional, off by default)** — per project, new sessions can end after a quick check while a «🧪 Batch verification» session verifies finished tasks together. Sensitive changes are still verified right away, and every deploy stays blocked until the verified commit has caught up. Needs a `verifySplit` settings file in the project (see the server guide).
- **Waiting-for-answer cards no longer drop the beginning of a report** — when a session asked through its report, the board kept only the last 14 lines (or everything after the last line matching words like «to decide»), so earlier steps vanished and «Expand all» could not bring them back. The opened session now shows the whole report with the question on top; the card shows reports up to 2,000 characters in full and folds only the middle of longer ones behind a «show all» button. Lines that merely contain the question or a command keep their explanation.
- **«Where to check» links are read correctly** — a Korean particle glued to an address in a report (`/tasks`를, https://…/tasks는) no longer becomes part of the link, which opened a «page does not exist» screen. When a report has a «Where to check» section, only the links in that section become buttons and AI-test rows; addresses mentioned in explanations are ignored.

## [0.6.84] - 2026-12-21

- **Checks: «📦 Hand off all»** — the «🔍 Checks» results now have a «Hand off all» button (all checks, per kind, and per project card) that turns every open item into fix tasks at once. Items of the same check and target project are bundled up to 6 per session, one commit per item; «Keep», sudo and already-handed items are skipped (`POST /api/audit-fix-all`, owner only).
- **Security: login gate path checks use a normalized path** — exception and bot rules are matched only against a cleaned path; paths that change when normalized (`..`, `.`, doubled `/`, encoded separators) always need login. A gate exception whose URL contains `//`, `/.`, `%2F`, `%5C` or `%25` now needs login too.
- **Security: no session-room identity from a header alone** — on servers where the board cannot read `/proc`, the `X-Board-Room` header no longer grants session (agent) rights. **Breaking for those servers:** sessions there can no longer post asks, to-dos or queue items until they reach the board by a path it can verify.
- **Security: owner-only file modes** — `config.json` and `state.json` are written as 0600 and the `log/` folder as 0700; existing files with wider modes are narrowed once at start. If you run board tools (`bin/dev`, `mem-slot`, `verify.sh`, morning check) under a different account from the board, they can no longer read these files and fall back to defaults.
- **Server backup skips core dump files** in the board folder.
- Removed a stale reference to the old ssh-based "my computer Chrome" runner.

## [0.6.83] - 2026-12-21

- **Commands in a session's question are shown in full with a Copy button** — when a waiting-for-answer card is built from a session's report, fenced command blocks (```) now become command lines with their own «Copy» button, and the card text is no longer squeezed into a 9-line scroll box (a command below the fold looked missing). Text is still cut at 500 characters («open to read all»), but command lines are never cut.

## [0.6.82] - 2026-12-21

- **Dark mode for the board** — ⚙ Settings › «Theme» (this device only) now offers Auto (follows the device) · Light · Dark. All colours go through one set of named tokens (no raw colours outside them), so both themes stay readable; a few light-theme values were adjusted for contrast, and `custom.example.css` lists the token names to override.
- **Orange buttons keep white text** in both light and dark themes (an earlier contrast change had turned it dark brown).
- **Disk usage alert** — every 10 minutes the board checks `/` and `/var/lib/mysql` (one line when they share a disk). Above 80% (warning) · 90% (critical) · 95% (almost full) it puts one card at the top with the biggest folders (low-priority `du`, 2-minute limit); a new card only when the level rises, and the card disappears by itself once usage drops below 78%.

## [0.6.81] - 2026-12-20

- **A «Later — … waiting for answer» section in a work log is no longer read as questions** — a heading like «### 나중에 — external review appeal 답 기다림 (date)» is a timed wait (shown as one green «Later» line), but because it contained the «waiting for answer» words its three explanation lines each showed up as a separate «Answer» card. Headings that start with «Later» are now skipped as question sections.

## [0.6.80] - 2026-12-20

- **Hourly «is it time?» check per project (`dueProbe` in projects.json)** — the board runs a project's own script once an hour; exit 0 queues one routine task for that project (the first output line is the reason, the session is told to follow the project's guide section), 3 does nothing, anything else shows a red «Routine check» row on the card. If the key file the script needs is missing, the board does not run it and shows a grey «waiting for key» with the line to run; it starts within a minute once the file appears. Weekday and time stay with the script.

## [0.6.79] - 2026-12-20

- **Finished work that was done differently is no longer quietly marked done** — sessions mark their report with «[Differs from request]», «[Left undone]» or «[Stage M/N] Next:»; the board shows «🟠 check the result», never marks those done by itself (AI test or «mark all done»), and if a staged task ends without queuing its next stage the board queues it after 3 minutes. «New task» gets three importance levels (high · medium · low) shown as pastel tags like the status badges (red · violet · gray) on queue, session and done rows; high importance is never auto-done by the AI test. A «↩ Finished tasks to look at again» box (▶ Continue in the same conversation · ✓ Fine) lists tasks flagged by an audit.

## [0.6.78] - 2026-12-19

- **The project card's bulk button row is back at the top** — the row (test finished work · mark all done · hand tasks to AI) returns to just below «Find work», above every session, undoing the 0.6.77 move above the first finished session.

## [0.6.77] - 2026-12-19

- **A second single-session AI test for the same project is no longer refused silently** — pressing «🤖 AI test» on a finished session while another one for the same project was still waiting answered 409, so nothing was queued and the done card stayed as it was. Up to five single-session AI tests per project can now wait in the queue and run in turn; refusals (no «Where to check» links, queue full) are written to the board log.
- **Project card batch buttons moved just above the first finished session** — the row with «test finished work», «mark all done» and «hand to-dos to AI» now sits after running sessions, the queue and log to-dos (right above the finished list it acts on) instead of directly under «Find work». Short labels and low height stay the same.

## [0.6.76] - 2026-12-19

- **AI-test «👤» lines no longer show empty marks** — the 👤 emoji was stripped by the simple-icon filter, so the AI-test summary read «the «» line on that task card». 👤 now maps to a line icon, and the per-task lines are labelled «👤 For a person: …» (the summary points to that label).

## [0.6.75] - 2026-12-19

- **Done list gets a «🤖 AI-test n shown done items» batch button** — the top «🤖 AI test» button only counted finished sessions not yet confirmed, so confirmed work in the done list could only be tested one by one. The done list now offers a batch button for the items it shows (after the project chips / search) that have «Where to check» links and were never AI-tested: newest confirmed first, up to 20 per press, five per session at the end of the queue. They stay done; results attach to each item (`/api/browse-check-all` with `done: true` and the shown session ids).
- **«Already done» notice gets a «💬 Ask / explain» button** — the top notice for a queued task the pre-start check removed had only «OK» and «Not done — redo»; now you can write a question or explanation, and a new session for that project takes the notice and your note (no second pre-check) to answer or do the missing part.

## [0.6.74] - 2026-12-18

- **Source server: no empty «Release new version» after a bundle** — the unreleased-changes count compared commit times with the last tag, so a commit made seconds after bundling (with content that was already in the bundle) was counted as an unreleased change and queued an empty release. The export script now writes a content list of the source files it bundled (next to the bundle, outside the public repo), and the board skips the count when HEAD's board files are identical to that list. Without the list it falls back to commit times as before.

## [0.6.73] - 2026-12-17

- **AI test batch «k problems» card says what to do** — when a manual AI test batch reports problems, the card no longer shows the last 14 lines of the results table (problem rows and the question were often cut off). It now shows a bold summary line per problem (with its link, plus «differs from notes» lines), a «What to do» box, the session's recommendation, and «🔧 Fix» / «As recommended» / «Reply» buttons; the full results table opens with «Show all results». The batch prompt now asks for one bold line per problem, a «Recommendation:» line and one bold question, and once answered the report's first line is «✅ Done …» so the same card does not come back.

## [0.6.72] - 2026-12-17

- **Much lighter first load on slow phone links** — the first `/api/board` answer for the page (`X-Board-Lite`) now carries previews instead of full texts: finished work is the latest 30 summaries plus counts (counted after the viewer's scope filter), long session prompts/reports are cut to a preview (running sessions keep their full report), and the full text loads when you open an item (`/api/board/room-text`, `/api/board/done-item`); the done list and «Find work» search on the server (`/api/board/search`). Compressed size went from about 2 MB to about 120 KB. Downloads are cut only when progress stalls for 10 s (not a fixed 40 s), the first screen shows «loading n%» / «retrying» with 1/2/4/8 s back-off, the page file answers 304 when unchanged, and phones record open → loaded → painted timings to the board log (`/api/client-mark`, kept on the device until it reaches the server; no content). Requests without the lite header (dev menu, routine check, old tabs) get the full data as before; the temporary `ts-req` request log is removed.
- **«Find work» hides the session list while searching** — only the results show; clearing the box (✕ / Esc) brings the list back, and «Open full session» clears the search and jumps to that session.
- **Phone opens without re-downloading the board screen** — the home-screen app / browser worker now keeps the board page (only responses marked `X-Board-Shell`, never the sign-in page) and shows the stored copy at once, refreshing it in the background; a sign-in expiry clears it, and the page-error box gets a «reload screen» button that clears it too. Before the first paint, coming back to the app after 2+ seconds drops the request iOS may have killed and fetches again at once, and the stall timer no longer counts time spent in the background. Phone timing marks now also record visible time, the page download (304 / cache), `show` and the «reconnecting» page.
- **Inquiry lines say what the inquiry is about** — a new number no longer sits as «not summarised yet» until the next inquiry check: the handling session posts a one-line `summary` (our words) with its stage and the list shows it; without one the line shows the session's handling note, and otherwise points to the admin screen. A solution's build can also supply a title (e.g. its AI triage summary), which now replaces the placeholder.

## [0.6.71] - 2026-12-16

- **Room cards file for hooks** — the board now keeps `board/log/room-cards.json` (session id → who asked for it and their role rank, plus resumed-copy links), rewritten only when it changes. Hooks can read it to know whose session is editing; background sessions do not get environment values from the board, so this is the way to pass the requester. Nothing reads it unless you install a hook (the collaboration guard hook is not part of the public release yet).

## [0.6.70] - 2026-12-16

- **To-do counts come from one function** — the top blue box, the project card and the «to AI» button now share one server count per project (cards + work-log notes, minus later/waiting). Hand-offs still in the queue show as «waiting for AI (queue #k · n h)» instead of «AI working»; «needs a person» only when the session actually judged the card (cards whose try ended without a verdict can be handed off again); a computer-Chrome job with no computer ever connected counts as «needs you». Work-log lines that repeat an open card (its id or the same «#number») are no longer counted twice. The button reads «n to-dos — k to AI».
- **«To AI» hand-offs no longer wait behind dev work** — they sit right after resumed sessions and inquiries in the queue instead of being sorted by size (their long text made them «large» and they waited hours).
- **👣 One at a time** — the to-do box can show one card at a time (same-site logins in a row, ⏭ skip to the end, back to the list). Same cards and buttons; «Done»/«Ask» still go to each card's own session.
- **Undo a bulk «Mark all done»** — sessions moved to the done list together now carry a batch tag; for 6 hours the project card and «Bulk actions» show «↩ Undo bulk done of n (HH:MM)» (✕ closes the line; single-session batches are not shown), which moves the whole batch back to «Finished», restores «Seen» marks and undoes the deploy check that batch recorded. Batches pressed before this update are re-tagged from the action log (last 7 days).
- **Bulk «Mark all done» says what was AI-tested** — the confirm dialog groups sessions into ✅ AI-passed (OK to finish) · ❌ problems · 👤 needs a person · ⏳ test pending · ⬜ not tested, warns when some are not AI-passed, and the button label shows «(n not AI-passed)» and is no longer green unless all passed. «✓ AI-passed n done» comes first and no longer includes «needs a person» work. A passing room line reads «👀 AI test is enough — OK to mark done».
## [0.6.69] - 2026-12-15

- **«Mark all finished done» sits next to «Test finished»** — on each project card the button moved from the bottom of the session list up to the bulk row under «Find work», so testing finished work with AI or just marking it done is one choice in one place.
- **Nightly tests now step aside for session builds** — a long low-priority job (nightly patrol, full sweep — listed in `mem-slot-low.list`) that holds the memory slot while a session's build has waited over 2 minutes is stopped, the build goes in, and the nightly job reruns afterwards from the back of the queue. Jobs from ⭐ priority sessions go ahead of other session jobs.
- **Builds no longer sit «working» behind a nightly test run** — a session whose build waits in the memory queue now shows «🧱 Waiting for a memory turn: <job> (n min) — ahead: <job> n min» instead of a bare «Working» / «Looks stuck», and the automatic session check no longer wakes it (waking ended the queued build and sent it to the back). `mem-slot` gains `--low` / `MEM_SLOT_LOW=1` for jobs that can wait (nightly test runs): they queue behind session work, and `mem-slot yield-wanted` lets a long low job see that someone is waiting and give its slot back between chunks.
- **«Inquiries first» now really goes first** — inquiry tasks used to wait behind every «continue with answer» item, so a new inquiry showed «queue #5». They now start right after routine check/deploy, deploy-failure fixes and «Run now».
- **Closed inquiries leave the list right away** — when the AI session sent the done/guidance reply and closed an inquiry, its card stayed under «open» until the next list check (up to 20 min), still counted. It now drops at once; finished ones sit in a folded «finished in the last 7 days — the AI session replied and closed them · nothing to do» at the bottom. Labels now say who did what: «AI sent the done reply · closed» instead of «Done · closed».
- **«Test finished · hand to-dos to AI» row sits at the top of the session list** — right under «Find work», shrunk to one button row plus a one-line note (about half the height).
- **Session «now» line speaks plainly** — a running command without its own description is shown in everyday words (e.g. «processing a file with Python — name», «checking changed files», «calling an address») instead of the raw command, the start time comes first («since 04:13 · 1 min»), and below it the last thing the session said this turn.
- **Server status row is shorter** — the AI connection box is split side by side (connection · account | usage) and the working-sessions box takes only the width it needs.
- **No more endless white screen on phones** — the first data load now times out after 40 s even when headers arrived but the body stalled, and retries; the service worker shows «reconnecting» if the first answer takes over 15 s; a script error is shown at the bottom of the page and recorded in the board log (`page-error`) instead of a blank page. Requests that come through Tailscale are also logged locally (`ts-req`: finished/closed, KB, ms — no content) to tell network stalls from page bugs.

## [0.6.68] - 2026-12-15

- **AI screen test now ships to every server** — the browser tool behind «🤖 AI test», «auto AI test new finished tasks» and «mark done when all pass» was only on the original server, so other boards hid the whole row. It is now in the package (`kit/bin/browse`, finds the board port and projects by itself). Run `bash kit/browse-install.sh` once (playwright-core + headless Chrome, ~300MB, no sudo; if Chrome cannot start it lists the missing libraries and the one sudo command for apt or dnf). Until then the project card shows «AI test ⚪ not set up» with a copy button instead of nothing.
- **Deploy pressed while another project is deploying now waits instead of being refused** — pressing «Deploy» while another project's deploy holds the server-wide deploy lock used to stop with a one-off alert and drop the press. Now it is accepted: the button shows «waiting for the <project> deploy» and the deploy starts by itself when that one finishes (also when the prep session finishes first). Deploys without a prep session are now seen as «deploying» for their whole run, not just the first 2 minutes.
- **A failed deploy gets fixed first** — when a deploy fails its pre-deploy check, «Fix deploy failure» now starts before the sessions the deploy had paused (they used to slip in ahead of it the moment the pause lifted, so the fix and the automatic redeploy waited hours) · «As recommended» on a deploy-failure card that says «Nothing to do» just clears the card instead of queuing a second copy of the same fix · the fix also starts right away like «Run now», without waiting for another session in that project to finish.
- **«Waiting until MM-DD» now says who set the date** — the date on a session waiting for later comes from that session's own 🕓 report; the board now says so in the waiting note and in the help text, so it no longer looks like the board postponed the work by itself.

## [0.6.67] - 2026-12-15

- **Command cards update as soon as you run them** — a to-do or session question with commands now leaves the list by itself once every command line has run after it was posted: in the session input («!»), or in a server window when the new shell hook is on (`kit/templates/cmdlog-hook.sh`, added with the terminal menu — it records only time, exit code and a hash of each command's first 40 characters, never the text; off: `touch ~/.dev-cmdlog-off`). The board then sends «Done» to the session for you (to-dos with a follow-up included). A run that exits with an error is shown on the card instead («ran but failed, code N») and goes through when you run it again cleanly. Fixed: to-do commands posted without «!» were shown as «paste into the session with !» but never counted when you did.
- **Same session, same buttons — top card and session row match** — when a session has a card at the top (a posted question, a report asking you, or «Finished — take a look»), its row in the project list now shows the same answer buttons in the same order and colour (As recommended / Done / Reply / Later / Mark done · Seen / Add a note), and «Reply» there opens the same answer box in the top card. Room management (Run first · Alert when done · Ask status · Stop) stays on the row only, after a divider. A session that keeps working while its question is up now says so on its row. «Remove» on a session card is now «✓ Mark done» (it always was), and «Remove» on a question card is «Remove card».
- **Queue no longer stalls behind a handed-over session** — a session started on another Claude account is handed to a new session; if something woke the old one again it sat on the «another account» prompt, counted as working, and held the whole project queue. The board now stops it again and never re-wakes a handed-over session.
- **Project card tidy-up** — the queue box now sits right under every unfinished session — working, waiting to continue, paused, or waiting on your to-do (only finished sessions go below it) · the per-project «AI-test all finished · hand your to-dos to AI» row now sits right above the first finished session instead of at the very bottom of the card · «New task» opens/collapses per project · the «AI test» on/off checkboxes moved to the project info rows at the top · «📐 Build from a design doc» became a «📐 Plan it and build step by step» button inside «New task» (the written text + attachments is the design; other sources under «Other design source») · «📊 Progress» now groups tasks of the same context automatically (one light AI call per queued task, one batch on first start) with done/total bars, live plan controls, and closes groups when every task is marked done — marking done stays manual.
- **📐 Plan is a checkbox, not its own line** — in «New task», tick «📐 Plan step by step» and the usual «Add to queue» / «Run now» buttons start a development plan instead of a single task («Run now» puts the planning session first). The step explanation and «Other design source» show only while it is ticked; with a plan already running the checkbox becomes a «📐 Plan running — see 📊» link.
- **«New task» box is calmer** — attach / «Alert when done» / «📐 Plan» are the same small pills on one row · shorter placeholder and buttons («Run now») · the two-line «chat live instead» note became a small «💬 Chat instead» link on the button row that opens «Chat with AI» for that project · the 📐 step explanation is one line (details on hover).
- **Project card summary uses its full width** — «External services n» moved from a right-hand column (which left an empty strip under it on every row and made the dev/AI-test text wrap early) to its own «Services» row.

## [0.6.66] - 2026-12-15

- **💬 Chat with AI is per person** — each member now has their own chat window and conversation per solution, so several people can ask at the same time without their messages mixing or waiting in line. Other members' chats on the same solution are listed under «View» and can be read but not sent to, closed or turned into tasks. The owner keeps the existing conversation; up to 3 chat windows stay open at once.

## [0.6.65] - 2026-12-15

- **Less repeated text on the board** — the inquiry box no longer lists inquiries above the cards that already show them (only ones not in the list), shows one read-status line instead of three, drops the «On — …» paragraph the selected option already says, hides the «auto list check» line unless it failed, and each card's «Nothing to do» line keeps only what the badge does not say (commit · what happens next). Session cards' «Task» shows the owner's request instead of the board's pre-check line, queued board-made tasks show just their title (full text on hover), and a «still needed» pre-check shows no reasoning (on hover).

## [0.6.64] - 2026-12-15

- **Login guide shows one command** — «How to switch account» and the reconnect «Do it in a terminal» steps no longer list `claude auth login` and `claude auth login --console` side by side. Pick «Subscription (Pro · Max · Team)» or «API key (usage billing)» first (starts on the current login's kind) and only that line is shown to copy.

- **Inquiry cards show real progress, and end-to-end auto picks up lines handled elsewhere** — a card no longer stays «Needs development» after the fix: the badge shows «Dev queue #n» / «Fixing» / «Fixed · awaiting deploy» / «Approved · not picked up», and the «Nothing to do» line says what is done (fix, customer told) and what happens next by itself (completion reply after the next deploy). With «end to end» on, an approved line that no session took is queued, and a line already fixed is registered so the completion reply follows the next deploy — also before the project has its read script (the box warns about the missing script).

- **Inquiries list refreshes itself every 20 minutes** — projects with `inquiryRefresh` in projects.json (read-only query file + the project's own build/post script) no longer wait for the scheduled «Fetch inquiries» step: the board reads production (read only, no AI session), rebuilds the list with the project's own rules, keeps each line's summary, verdict and draft from the last list while its state is unchanged, marks new ones «New … — not summarised yet», and posts only when something was added, closed or changed (same checks as a manual post). Three failed reads in a row mark «could not check» and keep the previous list. The box shows «Auto list check every 20 min — last …».

- **Claude Code usage on the board** — the «AI connection» tile shows how much Claude Code was used (last 5 hours · today) and a «Usage» panel with the last 5 hours / today / 7 days by solution and model, counted from the conversation logs on this server (numbers only). The official «% left» (5-hour and weekly, same as `/usage`) appears there too when `usageOfficial: true` is set in `board/config.json`; while a limit is hit the panel shows when it resets. Accounts for which Anthropic returns only the weekly limit show just «week n% left» (with a note that the 5-hour number is not provided) instead of nothing. Owner only.

## [0.6.63] - 2026-12-15

- **No more empty «could not read the question» cards** — a session started on another Claude account, woken on the current sign-in, stops on Claude's «This session belongs to another account» dialog. The board used to post it as a question with only «Reply». Now it recognises that dialog, stops the session and continues the work in a new session by itself (the card is removed). Any other dialog the board cannot read is set aside without a card; only if it stops on it again does one card appear with the exact `claude attach` command to open it.
- **AI test row says what the checkbox does and what the button does** — the checkbox now reads «Auto AI test new finished tasks», the button «🤖 Test all n finished now», and a 💡 line under them splits the n: how many already wait for the automatic test (quiet time / night · tasks from the last 72h · 2 batches a day) and how many it will never pick up (older, etc.) so only the button tests them. Before, a checked box next to «AI test 10 finished» looked like the button was still required.
- **Switching Claude account or plan no longer strands working sessions** — sessions running at the moment you switch keep the old account's key and stop with «OAuth token has been revoked · Please run /login» (or «organization disabled», «session expired»). Because they stopped *after* the new login, the board showed «AI login expired» and never resumed them. Now, if another session has answered since, or a short check (at most every 5 min) succeeds on the current login, those sessions continue the same conversation by themselves. While a usage limit is active, signing in as a different Claude account is checked right away instead of waiting for the 10-minute check, so sessions stopped by the old account's limit continue at once.
- **Customer inquiries go first in the queue (on by default)** — inquiry tasks (reply, fix, completion reply, and inquiry numbers queued by the daily check) used to count as «large» because their instructions are long, so they waited behind every other new task. They now start right after fixed-order items (deploy, replies, «Run now»), oldest first, and show «📮 Inquiry first». Each project can turn this off with the «📮 Handle inquiries first» checkbox in its inquiry box.
- **A question no longer shows up twice at the top** — when a session posted a question (bold question + «As recommended») and also wrote it in its session log under «Waiting for answer», the log line could appear as a second card with the same content, no bold question and only «Reply». It happened when the bold question was only in the log heading, the heading had no session number, or that session had left the list. The board now treats them as one question if the heading's «…?» sentence is in the posted question, the posted question's words largely overlap the log line, or the log line names the session that posted it. Answering the card also clears that log line.
- **Scout sessions now open by free memory, not by «other projects idle»** — a read-only scout opens when `floor((MemAvailable − 3.9GB) / 0.4GB) ≥ 1` (keeps room for the largest build: 4.5GB → 1, 4.7GB → 2, 5.1GB → 3), no build is running or has waited 2+ min in the memory slots (`~/.mem-slot`), load < 3, under 5 working sessions server-wide — even while another project is working. If a build waits 10+ min for memory, the newest scout is stopped. The project with the oldest queued task gets the next scout. A session waiting for an answer mid-task is set aside after 90 seconds (was 3 minutes).
- **«Mark done when all pass» now covers automatic AI tests too** — tests the board starts by itself (quiet daytime / night) used to stop at the «👀 AI test passed» mark even with the setting on. Now they are marked done like tests you start, with the same exclusions (money/login/permission, «final check needed», too few screenshots, re-asked tables, broken surrounding screens, changed reports).
- **Inquiries handled end to end (auto-send level 3)** — with a read-only `inquiryProbe` script in projects.json, the board reads production inquiries every 10 minutes (no customer text passes through the board) and queues one handling task per new inquiry or customer follow-up: first reply right away (answer and close, or «we're fixing it»), the session approves and fixes it itself, sensitive cases are asked on the board while work continues, and after the next production deploy a completion reply + close task follows. New `POST /api/inquiries/stage`; limits 3 per read, 10 a day, 3 per customer; switching it off withdraws unstarted tasks. Before, the board only learned of inquiries from the once-a-day check and never replied unless a draft was already «Already fixed».
- **Automatic AI test that yields to a person no longer leaves «needs a person» rows** — when an automatic test session was stopped to make room for a queued human task, the board could count its in-progress message («testing…») as the final report, so every link showed as «not seen / needs a person» and those tasks were never picked up again. Results from a stopped automatic run are now discarded and the tasks go back to the candidate list.

## [0.6.62] - 2026-12-14

- **Overnight AI test summary says what it is and what to do** — it now opens with what happened («AI opened n finished tasks on the dev site and checked them against their reports») and one verdict line (to do: decide on fixes / nothing urgent / nothing to do). Each task sits in one bucket only (✅ OK · 👤 things for a person, with task names · ❌ differs from the report) so the numbers add up; a problem row shows «What AI found:» with the sentence that is actually the problem (it used to show the first sentence, often something that passed); buttons read «📷 Download screenshots» · «🔧 Queue a fix», and «Seen» became «Close».
- **Overnight AI test summary, cleaned up** — the top line now counts tasks only (passed · problems · «needs a person n (on the task card)»), lists only ❌ problems as one short line each (full text on hover), and no longer spells out «needs a person»/«not seen» rows: those show on the task card itself. Batch reports that put one shared «## needs a person» section at the end no longer glue every row onto the last task: rows go to a task only when they name it or their URL is in that task's table alone; batch prompts now ask for «### needs a person» inside each item. The board's own (server) tasks are no longer auto-tested by default (they sit behind the authenticator app, so the AI mostly reported «not seen») — turn it back on with the project's «Auto AI test when done» box.
- **«💻 My computer Chrome» off = hidden** — turning it off (new switch in ⚙ Settings «Team») now hides the top box, card buttons and the ✍ box, and AI stops handing to-dos to the computer; nothing is deleted and it can be turned on again there.
- **✍ «test finished tasks here, mark done if they pass» with the board's own address** — a «✍ Ask my Chrome» job whose address is this board (localhost:<board port>) and asks to test finished tasks no longer goes to the computer runner, whose allowed site was only the board, so it could not open any task's «Where to check» dev links. With the browser tool on the server it queues the server AI test for every finished, not-yet-closed task (final approver only) and, when the text asks to close them, closes the ones that fully pass even with the «close on pass» setting off (pre-deploy check stays with a person). Without the browser tool it still goes to the computer, now with the task list, their dev-site hosts as allowed sites and «open as test role» links; production links stay look-only and deploy buttons are off-limits. Other board work in that box is refused with a pointer to «+ New task».
- **Repeat detection → Fable root-cause verdict** — when the same complaint comes back after two fixes, sessions stop patching and follow a new «원인판정» (root-cause) skill: confirm it is the same problem, gather facts (reproduce, why earlier fixes did not hold), get one Fable root-cause verdict (rate-limited → Fable wait list, no fixing yet), then fix as judged. Two triggers: an optional `UserPromptSubmit` hook `kit/bin/repeat-guard` counts «still / again / not working» messages in a conversation (2nd, then 4th… only without a Fable call yet), and the pre-start check now counts earlier fixes of the same problem and adds a «[Repeat #N]» line at 2 or more — docs/OPERATIONS.md 8-1.

## [0.6.61] - 2026-12-14

- **Designer «data lock»** — sessions for tasks a designer puts in (direct start, «at once», approved proposals and their follow-ups) can restyle screens but can no longer add, remove, reorder or regroup items bound to data (form fields, table columns, lists), change code that loads or processes data, or create new code files, even inside the frontend paths — the board compares the file's structure before and after each edit, read with the project's own TypeScript parser (no parser = refused), with styles, class names, wrapper tags and wording masked out. Refused parts go up as that person's proposal. Approvers (owner or a developer-job reviewer) can tick «Also allow data changes» for one task; ⚙ Team has per-project «files free of the data lock» (theme, tokens). Remaining gaps: hiding or reordering with CSS, and sessions started from «at once» or approval can still edit with shell commands.

- **🔎 Server files — search and download** — a new owner-only «🔎 Server files» box searches file names and paths in the home folder and registered project folders, and downloads one file as is or several picked files as one zip. Hidden files/folders, secrets (.env, keys, DB dumps, cookies, service files, board settings), backup folders and node_modules are never shown or served. Downloads need the SSH tunnel or Tailscale route, an authenticator and the 30-minute re-check, use a one-time 5-minute link, and are logged.

## [0.6.60] - 2026-12-14

- **AI connection shows which account is logged in, and switching accounts is a terminal guide** — the AI box now shows the logged-in email (owner only) and re-reads the login within a minute after it changes in a terminal. «How to switch account» opens one panel with the copyable steps (server connect · `claude auth login` for a subscription or `claude auth login --console` for an API key · «Check the new account»). The in-board «Add account» flow wrapped `claude setup-token`; newer Claude Code hides that key on screen, so it kept failing and was removed. Account buttons no longer touch each other; button weight follows importance. Accounts are titled by their login email instead of a typed name, and an old open tab that still presses «Add account» now gets the terminal guide instead of the same failure.

- **💻 Computer Chrome results go back to the AI** — when a Mac Chrome job finishes (done / person must finish / failed), the board sends the result once to the AI session that posted it (or a new task in that project if the session is closed), which updates the to-do card: «[AI did it — check]» or only the steps the owner still has to do. The «✍ Ask my Chrome» box now needs a site address (in the field or the text) — without one the runner could not open anything and failed.

## [0.6.59] - 2026-12-13
- **«Switch account» is always visible** — the «AI connection» box now shows «Switch account» even with no other account registered (owner only). It offers registered accounts, «+ Switch to another Claude account (log in)» (adds it and switches once the test passes), and «Re-log the Default login with another account» (re-runs the board login). Under «Default login» a one-line hint says what it is. While adding an account, an «After registering:» row lets you change register-only / switch now / switch and remove until you paste the code (`POST /api/ai-account/add/mode`, owner only, authenticator re-check).

## [0.6.58] - 2026-12-12
- **AI can see the owner screen (view only)** — `bin/browse … --project server --as owner` now opens the board as the owner through a 90-second single-use code (`devLogin: true` on the `server` project). It works only for connections from an AI session process on the same account (never on split-account servers); every write (all POSTs, logout, downloads, other projects' test logins) answers 403 «view only», and owner-presence side effects (phone-push suppression, update check) are skipped. A yellow «👁 AI view only» strip marks such screens. No human button is added for the board itself.
- **AI test runs by itself** — when a task ends ✅ with «Where to check» links, the board queues an AI test when that project is quiet (15 min) or at night (0–7), only when nothing else is queued for it, at most 2 batches per project / 6 per server a day (1 on the first day), not during a usage limit. It never asks (asks/todos/fable-wait from that session get 409; a «⏸» report is counted anyway), lists what only a person can settle under «## needs a person», yields to people (stops when a person's task is queued) and stops at 45 min. It never marks tasks done. Per-project on/off checkbox «Auto AI test when done» (default on). Top of the board: «🤖 Overnight AI tests n · passed · problems (photos, 🔧 Fix) · for a person n» with «Seen» per viewer. A result table missing the «what you saw» column is re-asked once (whole table, re-open screenshots); such results need a person. Board self-tests open as owner (view only). After 14 days the board queues one review task in Server.
- AI chat (💬): only 2 chat windows stay running (memory), but choosing a third project no longer refuses — the longest-idle window is put to rest (its conversation continues when picked again) and a toast says which. It refuses only when both windows are answering; low memory also rests an idle window first.
- Pause bar: a pause the board sets while another project deploys (memory hold) now reads «(WorkApp deploy — memory kept free …)» instead of «(undefined …)».

## [0.6.57] - 2026-12-11
- «💻 My computer Chrome»: when the pasted window stops with an error, the board shows the error text and the last step reached, and the 💻 box says «❌ The Mac stopped right after pairing» instead of «getting ready». The runner no longer aborts on an unset value (macOS bash 3.2).

## [0.6.56] - 2026-12-11
- «💻 My computer Chrome»: if the pairing reply is lost on the way to the computer, the runner asks again with the same code and the board hands back the same key (within 3 minutes) — before, the board showed «paired» while the computer had no key and gave up.
- «💻 My computer Chrome»: the pasted line now reports each step back to the board with its pairing code (shown in the 💻 box as «What happened in the Mac window»), and the runner also sends its key in the request body, for Macs where the key header never arrives. The «paired but nothing since» state no longer tells you to paste again.
- «💻 My computer Chrome» tracks the pairing itself: after «Connect this computer» the box shows «⏳ waiting for the paste on the Mac (n min left)» with the three keystrokes, then «✅ Mac connected», or «⚠ the line never ran — the code expired unused» / «❌ the board refused the code», so nobody has to guess or read the terminal.
- Top status box is shorter: «✔ Setup done» and «Automatic session check» now share one row (wrapping on narrow screens), and «Recent n action(s)» is a small toggle button in that row — only the opened list drops below.

## [0.6.55] - 2026-12-11
- **Authors shown everywhere** — questions and owner to-do cards show the session that posted them *and* who added that session («from session «X» (added by __OWNER__)»); queued tasks show who added them (a person, a team member, an AI session, or the board itself — button tasks like restore/backup/fix are stamped with the person who pressed); a session started by another AI session names that session; scout sessions show whose task they scout. In a session's conversation, bubbles carry the real author: team members' replies show their name («(member)»), the first instruction shows who added the session, and replies sent from the board use the answering person's name instead of always «__OWNER__».
- **«💻 My computer Chrome» no longer breaks after reconnecting** — on a Mac the background service is installed right after pairing (closing the window early no longer leaves it half-done; the service carries on with install, login and jobs). A runner that gets «GONE» only deletes its key if the key is still the one it started with, so an older runner can no longer wipe the key a reconnect just wrote. Every refused runner request is now logged, and the 💻 box shows the reason (the board's refusal, or the failures the runner kept and sent on its next contact) instead of asking for the last lines of the Mac terminal.
- **«✍ Ask my Chrome to do something» in the 💻 box** — type a request (and optionally an address) and send it straight to your own connected computer; the AI does it in your logged-in Chrome and the result lands in the job list. The status line no longer shows «🟢 Connected» for a computer that paired but never reported in, and the runner prints «⚠ could not report to the board» instead of failing silently; refused runner requests are now logged on the board.
- **«💻 My computer Chrome» needs no terminal after the one paste** — the runner installs Claude Code without asking, sends the Claude login link to the board («🔑 Open Claude login» in the 💻 box, shown only to that device's owner), and on a Mac installs itself as a background service that starts at every login — the Terminal window can be closed. Job approval moves to the board: jobs you send start right away; jobs posted by AI sessions wait for «▶ Allow» in the 💻 box. Status lines no longer tell you to type commands. Re-pairing the same computer replaces its old key.

## [0.6.54] - 2026-12-11
- «My computer Chrome» shows a clear state: 🟢 connected and waiting, 🟡 connected but install/login left on that computer, ⚪ runner off. A green notice appears the moment a new computer connects, and the runner prints a «connected» box and reports its stage (`/api/runner/hello`).
- **«💻 My computer Chrome» connects on a computer without Claude Code** — the runner now pairs first (so the 10-minute code is not wasted), then offers to install Claude Code with the official installer and runs the login if needed, instead of stopping. The pairing box shows only the line for the computer you opened it on (Mac/Linux or Windows); the other line is folded away, so Mac users no longer paste the PowerShell line.
- **Switch AI accounts in one go** — «+ Add account» now asks what to do after registering: register and switch right away (recommended), register only, or switch right away and remove the current account. The new account is still tested first; nothing changes if the test fails. A new «Remove account» button deletes a registered account that is not in use (`ai-longkey add --use|--replace`, `remove`).
- «💻 My computer Chrome» test job: pressing «Send a test job» again replaces the test job still waiting instead of failing silently (409), and the reply says whether the runner on that computer is actually coming for jobs (never came since pairing / last came n min ago → run `bash ~/dev-chrome` again).

## [0.6.53] - 2026-12-10
- **«Bulk actions» box folds** — folded by default to one line with a short summary («3 finished · AI test running · 2 to-dos for AI»); click the title to open (remembered per browser). Each row now reads like a settings list: what and how many on the left, the action button on the right (below on phones), so the buttons no longer look like a menu.
- **Top of the board tidied** — the bulk buttons (mark all finished done · whole-server AI test with its progress and «mark done when all pass» · hand to-dos to AI with the number breakdown) no longer pile up next to the title. They sit in one «Bulk actions» box under the menu, one row each: button on the left, what and how many on the right. The title line keeps only «Pause all work».
- «💻 My computer Chrome» now sits in the top status row next to «AI connection» (it was hidden inside the folded to-do group). Narrow screens keep the board title on one line and drop the header buttons below it.
- **Page width now defaults to «Wide — full screen»** — on big screens the board no longer sits in a narrow 1100px strip with empty sides. «⚙ Settings → Page width → Normal» still keeps the centered 1100px layout (remembered per browser). Browsers that already chose «Wide» stay wide.
- «💻 My computer Chrome» for everyone: each person pairs their own computer from the 💻 box (10-minute single-use code → device key, hashes only on the server, 3 per person) and gets only jobs for cards assigned to them. Runner scripts now ship in `board/runner/` and are served by the board. Key and connection must both match; members need ⚙ Team «Members can use computer Chrome» (off by default). Keys are revoked when a person is removed, turned off, or changes role or password.
- «🤖 Hand to-dos to AI» now shows a one-line breakdown next to the button («n to-dos = new to hand over · AI already tried · waiting for My computer Chrome · work-log notes»), so it is clear why the blue box number and the button number differ; the button reads «Hand m of n to-dos to AI». Each card shows how the AI sorted it (✅ done on the server · 💻 My computer Chrome's turn · 👤 needs a person + one-line reason).
- The «🤖 Let AI try n to-dos first» count no longer includes cards the AI already tried (e.g. sorted as «needs a person») until the card is edited and re-posted — no handing the same card over again. A single card's «🤖 Let AI try first» can still re-send it.
- 💻 box: when this computer is not paired yet, one click on the 💻 button opens the box and shows the pairing line right away (no second click on a same-named button). New link `#mac` jumps to the 💻 box, unfolding the to-do group and highlighting it.
- «AI connection» box gets «＋ Add account» (owner only): sign in from the board and paste the code back, and the account is tested and registered. Only shown on servers that have the account tool (`bin/ai-longkey`); in split-account mode it shows the server-window command instead. Codes and keys are never logged or shown.

## [0.6.52] - 2026-12-10

- **🤖 AI test goes deeper and can fix what it finds** — the AI now opens every screenshot itself (a «passed» row without a screenshot and «what I saw» counts as «needs a person»), runs the reported flow to the end on single tasks (input → save → reload → other test role → wrong input; data named «[확인용-AI]», only its own rows removed, stops before money/print/sends), and also glances at up to 5 «main screens» per project (⚙ Solutions → «🤖 main screens», dev site only) shown as separate «nearby» rows. Lines that need your own login or a real device get a «💻 My computer's Chrome» button. For a single task the final approver picks «End of queue» or «Right now» (front of the queue; running sessions are not interrupted, the memory gate still applies). A problem gets «🔧 Fix»: a normal session of that project fixes it under its own rules, then the AI test re-runs once against the original report; still a problem → «needs a person». If a nearby «main screen» shows a problem, the task is not auto-completed; main-screen and «My computer» lines must be on the project's own URLs; when «Start only after approval» applies to a member, only the final approver can queue «🔧 Fix».
- **🤖 AI test: one name, a progress line where you pressed, results on the task line, auto-complete switch** — «AI screen test / browser check / AI check» are now just «🤖 AI test». After pressing a bulk or whole-server button, a progress line stays in its place (queued · running · passed · problems · needs a person, queue position, «Remove» for not-started ones) and survives reloads — the button used to just vanish. Each task line shows the result and a 📷 photos link without expanding. Results are three: ✅ passed · ❌ problem · 👤 needs a person; a «pass» row without a screenshot and «what I saw» column now counts as «needs a person» (no passing on numbers alone). «Mark done when all pass» can be switched on right on the progress line (same setting as ⚙ Team).
- **🤖 AI screen test can mark passed work done** — ⚙ Team ③ «When an AI screen test fully passes, AI also presses «✓ Mark done»» (off by default). Only work that already earns «👀 AI passed» (all rows pass, report unchanged since the test, enough screenshots, not money/login/permission work, not «final check needed») moves to the done list; it is re-checked right before (setting still on, mark not removed, session idle with no queued reply). «Checked before deploy» is never recorded this way — that still needs a person. Done list can bring it back.
- **💬 Chat with AI: reopens where you left off · loads earlier messages on scroll · search** — closing and reopening the chat panel used to jump to the top of the whole history. Now it returns to the last position (the bottom by default), shows only the latest 30 messages, loads 30 more each time you scroll to the top (or press «↑ earlier messages»), and a «🔍 Search this chat» box finds earlier messages by text.
- **Security: «Small tasks start without approval» removed** — the ⚙ Team checkbox let a member skip approval for any task just by sending `small:true` (the board's own screen never sent it, so the setting did nothing for honest use but left a bypass when ticked). Members' tasks now always follow «Start only after approval» (team default or the per-person setting). A scoped «designer / frontend direct start» replaces it (next line).
- **Designer (= frontend developer) direct start** — ⚙ Team: per project «Designer direct start frontend paths» (globs, e.g. `frontend/src/**`) and, on a designer's card, «Their tasks: Frontend scope at once · rest after approval». Their tasks then start without approval, but only where «Checked before deploy» is on. The board attaches a scope hook to that session only (start and every resume; subagents included): file edits outside the paths, login/permission/payment files, build config, package.json, DB structure, unknown tools, MCP tools, worktrees and any shell command off a short allow-list (read commands, build/lint/test, git add/commit of in-scope paths) are refused. Work the session queues from inside becomes that person's proposal (the board finds the session from the calling process, not from the request). «/» commands are always proposals. Finished work is always «final check needed», with «outside direct scope: <file>» or «scope hook unverified» when it applies; ⚙ Team lists direct-start sessions with refusal counts. The hook cuts honest mistakes — it is not a security boundary (sessions run as the board owner), which is why the deploy check stays.

## [0.6.51]

- **🤖 AI screen test runs the full headless Chrome** — `bin/browse` now launches the regular Chromium build in headless mode (closer to real Chrome than the lighter headless shell; falls back to the shell if it is missing). `--mobile` results carry a note that this is Chrome emulating an iPhone, not Safari, and the test sessions are told to say «not Safari» for phone lines. Tip: install a colour emoji font on the server (`sudo apt install -y fonts-noto-color-emoji`) or emoji show as boxes in screenshots.

## [0.6.50]

- **About the 🤖 and 💻 items below** — they need tools that are not part of this package yet: `bin/browse` (server Chrome) for every «🤖 AI screen test» item, and `bin/mac-jobs` + `bin/dev-chrome` (+ `bin/dev-chrome.ps1` for Windows) for «💻 My computer Chrome». Without them the buttons stay hidden and nothing else changes.
- **«Alert when done» is one checkbox per session** — the per-session «default / all / off» choice is gone: tick «Alert when done» on a session (or when giving a task) to be told when it finishes; otherwise the project default applies. Sessions that were set to «off» now follow the project default again, and a ticked session adds only the «done» alert. Each project's «New task» now has a ⚙ for that project's default alerts, and the overall «Alerts» box offers «Same for all projects / Per project» (setting it for all overwrites every project with the same values).
- **«✅ Finished» card steps aside while the 🤖 AI screen test runs** — the card leaves the list during the test. When the test is done: if everything passed («AI reviewed») the card stays gone and the session remains in «Finished»; on a problem, unseen items or no results table the card comes back with the result attached and your phone is alerted again. A test that stalls for more than two days no longer hides the card.
- «✅ Finished» card: «Where to check» links are light grey instead of the main colour, and the top box no longer gets a red background when it holds only finished cards.
- «👀 Seen (review)» is now just «👀 Seen» (an acknowledgement only); the status reads «seen · test pending».
- **Claude Code check no longer turns red on a one-off test wobble** — when a self-test fails, the board runs just those test files once more on their own (as the updater already does); only failures that repeat count. Failure details (expected/actual/where) are now written to the log. Two timing-sensitive tests (authenticator code at a 30-second boundary, updater wait on a busy server) were also fixed.
- **«🔍 Checks» icons were missing** — the emoji cleaner removed 🔍 🧹 🔒 🛡, so the section title, the three check buttons and their result rows had no icon; they now show line icons (search, broom, lock, shield).
- **AI screen test for the team**: reviewers can test finished work in their projects (single task or project card) and everyone who can see a project now sees its AI test results. Members can test tasks they added when the new team setting «Members can AI-test their own tasks» is on (off by default, 5 a day). Whole-server tests, to-dos and «My computer Chrome» stay with the final approver.
- **Several Claude accounts — ask before switching when the usage limit hits** (needs `bin/ai-longkey`, not part of this package yet — without it nothing changes): accounts are 1-year `claude setup-token` keys registered with `ai-longkey add <name>`; switching tests the account first and only then replaces the `longkey` file. Usage limits are now tracked per account (sessions remember which account they ran on; terminal windows count as the default login), so after switching, sessions stopped on the old account's limit continue on the new one. A top card asks «Switch to another AI account and continue now?» once per limit (never switches by itself); «Switch account» in the «AI connection» box works any time (owner only, re-confirm with the authenticator).
- **«🤖 AI screen test»** replaces «AI browser check» everywhere (no more «check again» — pressing it again asks first), same size as «✓ Mark done» next to it, and a «🤖 What is AI test?» help button at the top. The test now also **fact-checks the report**: up to 5 claims a screen can settle are compared, and a mismatch counts as a problem.
- **«💻 My computer Chrome»** (was Mac Chrome): server side for a Windows PowerShell runner next to Mac/Linux; before you approve a job it shows who posted it and the AI's full plan; cards assigned to someone else are not sent to your computer.

## [0.6.49]

- **About the 🤖 and 💻 items below** — they need tools that are not part of this package yet: `bin/browse` (server Chrome) for every «🤖 AI …» button, and also `bin/mac-jobs` + `bin/dev-chrome` for the Mac Chrome runner. Without them the buttons stay hidden and nothing else changes (the same goes for the browser check announced in 0.6.47).
- **«🤖 AI browser check» sits right before «✓ Mark done»** on every finished session (row, expanded session, «Finished» card). When the check gets stuck it now asks you at the top (which account, which data, real-device result, expected behaviour) and continues in the same session after your reply; the result shown next to the task is from its final report, and is recounted if it asks and reports again.
- **«✅ Finished — take a look» shows a summary first** — the card now opens with a few lines picked from the final report (one per numbered or bold heading, the «[Final check needed]» line, and any ⚠ / «not checked» lines) and the whole report opens with «▾ Details». No AI call; short reports still show in full.
- **AI checks and to-dos in bulk, per project and for the whole server** — next to «Mark all finished as done» each project card now has «🤖 AI check n finished» and «🤖 n to-dos to AI», and the top bar has the same for all projects. Checks run five tasks per session at the end of the queue; each result shows next to its own task. When every line passed (with screenshots, report unchanged, nothing money/login/permission-related) the task gets «👀 AI reviewed» — it is never marked done by AI; «✓ Mark n AI-passed done» does that in one click. Bulk to-dos are sorted into «server did it / to Mac Chrome / person must do».
- **💻 Mac Chrome runner** (optional, needs `bin/mac-jobs` and `bin/dev-chrome`; hidden and refused by the server when they are missing) — to-dos that need your personal logins can run in the Chrome on your Mac with Claude in Chrome: `~/dev-chrome` on the Mac pulls one job at a time over ssh, shows the title and sites, and runs only after you press «y» (Chrome tools only, 25-minute limit). On/off switch and job results are in the to-do box.
- **«Seen» and «Done» are separate on the «✅ Finished — take a look» card** — «👀 Seen (review)» means you read the report and nothing was skipped or done on its own: the card leaves and the session stays in «Finished» marked «reviewed · test pending» (also on the session row and in the pre-deploy list, display only). «✓ Mark done» (after you tested it) moves it to the done list as before, and the done list shows «reviewed → done» times. «Close card only» is gone. «Seen» is orange. The card now shows the one final report (the last ✅ with «Where to check») instead of every report of the turn; follow-ups after the final check appear as one «Added:» line. «Mark all finished as done» says how many are reviewed-but-untested or not reviewed.
- **A session with your to-do left is «in progress», not «done»** — when a session reports ✅ (or 🕓) but a to-do card it posted is still open, its row now reads «Your to-do in progress» and the work shows only in «For you to do»: no «done» notice, no «✅ Finished — take a look» card, left out of «Mark all finished as done» and «waiting for a condition», and no 6-hour wake-ups. The card says which session's work waits on it; the row button jumps to the card. Pressing «✓ Done» sends `then` and the session finishes with ✅. The global rules template now tells sessions to report `🕓 Later — waiting for owner to-do «…»` instead of ✅ in that case.
- Follow-up commands given to browser-check sessions use the board's configured port instead of a fixed 8800.

## [0.6.48]

- **«✅ Finished — take a look» card shows the whole report and takes a note** — the card now carries the full report of the session's last turn (the main report plus anything it added after a final check hook), so a short «the check nagged again» follow-up no longer hides what was actually done; «Where to check» links are taken from the main report too. New «💬 Add a note» sends your comment to that session in the same conversation (the card leaves; a new one comes when it finishes again). Existing cards are filled in once.

## [0.6.47]

- **«🔍 Checks» on the Server card: cleanup scout, code security, server security** — three owner buttons queue a read-only check session in each project one at a time (server security runs in the server folder). Sessions keep details only in a private, git-excluded file inside that project (`.claude/audit/<id>.md`); the board reads just grade, fingerprint and a general title from the report, verifies the folder is unchanged (HEAD and git status) and warns if not. Security items graded high/medium (up to 6) become «🔧 Check fix» tasks in the right project automatically; cleanup and the rest wait for «Hand off» or «Keep» (kept fingerprints are skipped next time). Cleanup fixes touch only git-tracked files, with zero-reference evidence and one cleanup-only commit. New owner-only `POST /api/audit`, `/api/audit-fix`, `/api/audit-keep`.

- **Finished tasks you asked to hear about stay at the top until you look** — when a session set to «Alerts: incl. done» (or all sessions, if «done» alerts are on) finishes, a green «✅ Finished — take a look» card appears in the top «Now» area with the report's first line, its «Where to check» links, «See the session report», «✓ Seen — mark done» (moves the session to the done list) and «Close card only». One card per session; it leaves by itself when the session is marked done elsewhere or starts working again. Tapping a done alert now opens that card (or the session if the card is already closed), so a missed phone or browser pop-up no longer means the finish goes unnoticed.

- **AI checks finished work in a real browser, and tries your to-dos first** — a finished task (or a done-list entry) with «Where to check» links gets «🤖 AI browser check»: it queues a check session in that project that opens each link in the server's headless Chrome at desktop and phone size (logged in as the tagged test role on the dev site; production links are looked at only), clicks through what the line describes, and reports a per-line table; the board shows «passed n/n», «k problems» or «partly seen» next to the task and offers the screenshots. Owner to-do cards get «🤖 Let AI try first»: the session does what it can from the server and, where your personal login, payment or identity check is needed, never logs in — it re-posts the card with only your remaining steps plus a prompt to paste into desktop Claude. New tool `bin/browse` (playwright-core in `tools/browse`, runs inside the memory slot) and session-only `POST /api/browse-login` (test-role login for the calling session's own project, identified from the process, 30/hour); owner-only `POST /api/browse-check` and `POST /api/todo-try`.

## [0.6.46]

- **Warns when alerts reach no phone** — when the last phone app subscription is dropped by the phone vendor (404/410), the board used to remove it silently, so «Done»/«Needs answer» alerts were created but went nowhere (sessions set to «incl. done» too). The top of the board now shows a red «Alerts are not reaching any phone — since <date>» box with the two steps to turn alerts back on, and a «No phone alerts» button for owners who do not want them (`notifyPhoneOff`). New owner-only `POST /api/notify-phone-off`.

## [0.6.45]

- **«Deploy» follows through until it ships** — a hold left by a session no longer makes the «Deploy» button refuse: pressing it starts the deploy, records the holds present at that moment, and the prep session rechecks them on the dev server — only holds it reports as resolved («풀림 <hid>: evidence») are lifted. Owner holds and dev-plan holds still block. If prep still ends blocked, the board puts «Clear deploy hold» at the front of that project's queue and follows it (up to 6 hours, 3 rounds): when that session ends ✅ with no new commit, the deploy continues by itself from a fresh prep session; if it made commits, a card asks you to press «Deploy» once. Close the card to stop. «Nothing to ship» is no longer a hold reason — prep ends «✅ Deploy prep done — nothing to ship» and the run just closes.
- **Deploy failure card shows the real cause** — the cause line now takes the last `[ERROR]` line (the one that stopped the script) and ignores harmless git noise such as «fatal: not a git repository», which used to show up as the cause.
- **Update tests no longer fail by timing** — on a busy server two tests could fail now and then and block that server's update: the inquiries test saw the queue start a reply task before it checked the queue (it now pauses the demo project's queue first), and the backup test's fake script finished before the «already running» check (it now runs for one second).

## [0.6.44]

- **Search and filter the done list** — the done list at the top now has a search box (session name, session id, report text) and one button per project with counts, so you can narrow it to one project (remembered on this device). It shows 40 at a time with «Show more». Click a row to expand its full report, links and files, and «Show conversation» to read that session's chat right there — even after the session was stopped, from its transcript file (new read-only `GET /api/completed/<sessionId>/messages`, limited to projects the viewer can see).

## [0.6.43]

- **Separate «Dev ↗» and «Live ↗» links on each project card** — the card header used to show one link icon (the dev URL), which was easy to mistake for the live site and gave no way to open production. It now shows «Dev ↗» and, when a production URL is set, «Live ↗» (hover shows the address). Set both under 📂 Projects → «Edit name/URLs» (new `prodUrl` field in `projects.json`). Changing the dev URL there also clears an old `siteUrl` that would otherwise keep the card pointing at the old address.

## [0.6.42]

- **Customer replies stay drafts** — `/dev-done` now only drafts feedback replies and runs the reply command's dry-run; the real send (`--apply`) happens only when the owner says so, or through the board's «Send reply» / «Auto-send replies». `/dev-start` again states «no customer replies or production writes without the owner's instruction (drafts only)». The 7-day backup clean-up now only looks at the dated folders directly under `dev-daily` and does nothing when the backup folder is not set.
- **Shared dev commands, richer and asked about** — the 10 shared commands (`/dev-start`, `/dev-done`, `/verify`, `/fable-verify`, `/save`, `/quicksave`, `/deploy`, `/restore`, `/feature-design` and the new `/arch-audit`) now carry the full steps: gate preview before finishing, a Fable fingerprint check that also counts commits, replying to feedback, deploying from a clean copy of the last commit, nightly-check failures first, and a monthly structure audit. Every value comes from the project's «dev command settings» section (new keys listed in `_settings-example.md`), and a project `CLAUDE.md` template gains «7 shared principles». After an update that changes these templates, the board asks **«Shared dev rules and commands improved — review and apply them?»**: «Ask for a review» has the server session compare each project, sum up what improves and what clashes with your edits, and ask which projects should get it — nothing is overwritten, and only the projects you pick change. «Skip this version» leaves everything as it is. A server whose Claude account has no Fable sets «Fable: none» and uses self-verification plus your confirmation instead.

## [0.6.41]

- **Update from 0.6.39 no longer blocked by one test** — the update tests the new release with only its `board/` folder unpacked, so the new `board/custom/` .gitignore test could not find the top-level `.gitignore` and failed (185 pass, 1 fail), and every server stayed on 0.6.39. The test now skips that check when the file is not there; the release steps also run the tests the way the update does.

## [0.6.40]

- **Large attachments no longer cut off at 5 minutes** — a big zip sent over a slow link (Mac tunnel, phone) was dropped by Node's default 5-minute request timeout and only showed «Not uploaded». The board now allows uploads up to 30 minutes, cuts an upload only when no data arrives for 1 minute, and the chip shows «Uploading… N%». Failed uploads are logged (`attach-fail`: type / too big / dropped / stalled, with bytes received) and the message says how far it got, so «why didn't it upload?» has an answer.

## [0.6.39]

- **Question cards end with what to do** — the card's bold «?» question (or the recommendation) now sits in a box at the bottom, right above the buttons, instead of inside the paragraph. A to-do card that asks for a value («tell me what the screen says») gets «Reply — write the result» as its main button instead of «✓ Done», so the answer the session waits for actually gets sent.
- **Session rules and server guide updated to match** — the global session-rules template and `SERVER-GUIDE` now tell sessions to end an «act» card with one bold «?» question (and `recommend` when there is one), so the board can move it to the bottom box and pick the right main button.

## [0.6.38]

- **Your own design without blocking updates — `board/custom/custom.css`** — put CSS (colours, fonts, spacing) in `board/custom/custom.css` (start from `board/custom.example.css`). It is git-ignored, so updates never overwrite it and editing it never blocks «Update»; it is loaded after the built-in CSS so it wins, and a page reload shows it (no restart). CSS only, up to 256KB. If the page breaks, open the board with `?nocustom`. The `--…` colour variables keep their names across versions; other class names may change. The «edited board files» update message now points to this file, and the server-session rules say to use it instead of editing `board/index.html`.
- **Sign-in screen: «Cannot sign in? — from a server terminal»** — a fold-out under the sign-in form with copy buttons for each step: connect over SSH (`devSsh` from config), `dev auth-status` (why), `dev update` (install a new version that may contain the fix), `dev recover` (set password and authenticator again). None of them needs the board sign-in or an authenticator code — the SSH connection is the identity check.
- **Update from the server terminal when you cannot sign in** — `dev update` (or `node ~/dev-server/board/update-cli.js`) in a server shell does the same check → self-tests → switch → automatic roll-back as the «Update» button, without the board sign-in: reaching the server over SSH is the authentication. Only from a terminal typed by a person, never inside an AI session. Before this, a sign-in problem fixed in a new version could not be installed by someone who could not sign in.
- **New versions show up without pressing «check»** — the board now checks for a new version every hour (was every 6 hours), and while the owner has the board open it checks again whenever the last check is over 10 minutes old, so opening the board is enough to see «Update vX». Still only a `git ls-remote` of the public repository's tags.
- **Answered questions no longer come back as open questions** — a session-log heading like «Waiting for answer (previous — owner «as recommended»): …» (the answer written inside the «(previous …)» mark) was still read as an open question, so the top of the board showed an old question with its answer text («as recommended») but no recommendation and no «As recommended» button. Any «(previous …)» / «(이전 …)» mark now counts as a past record.

## [0.6.37]

- **Solo owner keeps failing the authenticator code** — `dev auth-status` (server terminal) now shows, under each account, how many times the code was wrong and the cause (phone clock about N min fast/slow, or «not a clock issue → another app entry»), plus whether the server clock is synced. The owner's wrong-code message points to it. Re-registering through a `dev recover` / sign-in link now says «phone clock about N min fast/slow» instead of the generic error (a brand-new key, so nothing leaks).

## [0.6.36]

- **Who answers a question** — with team members, the final approver can hand a single question to a member («Who answers» on the card), just like to-do assignees. That member can answer it (regardless of «Sessions members answer») or hand it back; commands, terminal work and session actions always stay with the owner, and sessions never pick who answers. Questions share the «All / Mine / Others'» filter with to-dos (shown once a question is assigned; members default to «Mine», so questions they cannot answer are tucked under «Others'»). Questions from deploy / dev-done sessions are never assigned.

## [0.6.35]

- **Marking a session done now also counts as the deploy check** — when the final approver marks a finished session done in the session list (one by one, by replying «done», or «Mark all finished as done»), that task is recorded as checked before deploy, so the deploy window no longer asks about it again. Members' replies, sessions closed by deleting a question and the board's own tidy-ups do not count; the bulk action skips tasks a person raised to «final check needed» (those stay one by one) and its confirmation says how many will be recorded.

## [0.6.34]

- **Download «✕ Withdraw» is now «🗑 Delete», with a clear warning** — only the board copy is deleted (the original stays); if the original is gone or changed the copy is marked «⚠ Last copy», sessions can no longer delete it and the owner gets a stronger warning.
- **📊 Progress icon was an empty dark square** — the board's emoji cleaner removed 📊, leaving only the dark icon box; it now shows a bar-chart line icon like the other card sections.
- **📊 Progress: the always-present «Self-reported» tag is gone** — batches from a session's progress file carry no tag; only plans the board checks itself through git get «✓ Verified». Docs (OPERATIONS) updated to match.

## [0.6.33]

- **Authenticator code keeps failing — the board now says why and what to do** — after a correct password with a wrong 6-digit code, the sign-in screen (board and dev-site gate) lists the checks in order (automatic date & time · the «Server Board · server name» entry — no server name on the gate · a backup code) and the way out: a member asks the final approver for a new sign-in link, the main owner runs `dev recover`. In ⚙ Team & roles, row ④ shows «code wrong N times (last time)» and, when the phone clock is off by up to 10 minutes, «their phone clock is about N min fast/slow» (only there — never on the sign-in screen, where it would confirm a code that passes minutes later; the code is never accepted), and re-registering through a new invitation also clears that record and the 15-minute lock. Help and OPERATIONS §6-1 describe the whole path.
- **Project progress at a glance** — each project card has **📊 Progress**: a «done/total» bar per design track in progress, one line on where things stand and up to 3 key issues. Tracks come from «Build from a design doc» plans (**Verified** — passed steps counted from git) and from `.claude/progress.json`, which the project session updates at dev-done (**Self-reported** — a step counts only if its commit exists in git). There is deliberately no project-wide percentage; tracks without settled scope show «No scope», and info not updated for 14 days is marked «Stale». Read-only, no AI cost.
- **Build from a design doc: pick the design instead of typing a path** — the box now has three choices: **📎 File** (upload the design doc — md, txt or pdf — plus optional reference images; a read-only, git-ignored copy is kept with the plan), **💬 Session** (pick a recent session that made the design and choose a document it wrote, or use its conversation: the planning session distils only what was settled into a «Confirmed design» section the steps follow) and **📄 Doc** (searchable list of the project's documents). An expanded finished session also has **📐 Build from this design**. Plan cards show the source name instead of a path.
- **Session conversation shows the whole history again** — the conversation view read only the last 3MB of a session's log, so in sessions with large command outputs (20–35MB logs) that tail was all tool output and only 1–5 messages appeared; earlier messages seemed to vanish. It now reads the whole log once in 1MB pieces (skipping large tool outputs without parsing) and afterwards only the newly added end. Up to 300 recent messages are shown, and an over-long single message now says it was cut.

## [0.6.32]

- **Failed board update: hand the cause-finding to this server's server room** — when a new version fails its self-tests here, the update box no longer asks you to run a log command in a server terminal. It shows **Ask the server room AI to find out why ▶**, which queues a read-and-report task in this server's server room: it reads the update log, re-runs only the failed tests on their own, and reports whether to press «Update» once more, a setting to change on this server, or a ready-to-copy note for the board maker. It does not edit board code or delete tests.

## [0.6.31]

- **Board update: flaky self-tests no longer block, and failures say which test** — when the new version's self-tests fail, the update now re-runs just the failed test files once, on their own; if they pass alone (a timing race that only shows when all tests run at once, common on slower servers) the update continues. If they fail again, the update box lists the failed tests and gives a one-line command to show why; the log now keeps each failure's error (expected/actual/location).

## [0.6.30]

- **«Build from a design doc» box fits narrow cards** — the doc path field now has its own line, with «N sessions/day» and «Plan it» on one line below it (squeezing all three onto one line folded the text vertically). On narrow cards that line wraps and the button takes a full row below instead of sticking out of the card.

## [0.6.29]

- **Assign to-dos to team members** — when the team has members, each to-do card has an «Assignee» picker for the final approver (team members or reviewers on that project; cards with commands to paste stay with the owner; AI sessions cannot set it). The assignee sees it under «Mine» and can press Done / Didn't work / Ask / Hand back; other people's cards show only the title and assignee (steps and commands are not sent). The to-do box gets «All / Mine / Others'» filters and counts. Session cards and finished tasks now show who added the work (owner, member proposal + approver, AI session, the board, or a to-do someone handled) — on every server, for sessions started from now on. Non-owners no longer receive commands to paste on any question card; a member's note is fenced as data in the text sent to the session. Apart from the «added by» line, single-person servers look exactly as before.
- **Build from a design doc (continuous development, stage 1)** — a new «Build from a design doc» box (line icon: document + code) on each project card (owner only). A planning session splits the doc into steps (`.claude/programs/<id>/plan.json`), one approval card at the top collects the open decisions, then each step runs in a fresh session and the board queues the next one by itself. The board judges each step by reading only (✅ report, commit, no new uncommitted files, changed files inside the step scope, no open card, a pass line in `progress.md`) and never runs commands from the plan. It stops only at planned confirm points, after one failed fix, on questions, or when the doc/plan changes; not-safe-to-ship steps hold deploys for that project. Waiting maintenance tasks go first between steps; sessions per day are capped (default 4).

## [0.6.28]

- **All chosen solutions stay on one row on a computer** — the solution columns no longer wrap: at the normal 1100px page width the 4th column was pushed down to a second row by the 330px minimum column width added in 0.6.26. On a computer every chosen solution now shares one row; on a phone (under 760px) it is still one column at a time with tabs.

## [0.6.27]

- **Clearer team-member setup and invitation** — in ⚙ Team & roles, step ② now starts with «Open a server window»: the connect line (`ssh you@server`) with a Copy button and what to do when the menu appears, then «paste the line below in that server window». The last sub-step says what comes next: once ② shows ✔ Ready, press ③ «Make invitation & copy» and send it 1:1 (nothing is sent automatically). The invitation's key file no longer turns a non-Latin server name into `----_board` — it falls back to the server address (e.g. `203-0-113-10_board`). Under the tunnel command it now says that nothing printing after Enter means you are connected, and the developer server-shell line says to use a new terminal window.

## [0.6.26]

- **Page width choice and better resizing** — «⚙ Settings» has a new «Page width» option: «Normal — centered, 1100px» (as before) or «Wide — full screen». It applies right away and is remembered per browser only. Solution columns now follow the real width (each at least 330px) instead of a fixed 1023px breakpoint, so a 1024px window shows 2 roomy columns instead of 3 cramped ones, and wide screens fit more. Resizing the window or rotating a phone re-lays out the columns without waiting for new data. Korean text no longer breaks in the middle of a word.
- **The board makes developer (shell) keys too** — in «⚙ Team & roles» step ②, «Let the board make the key» now works for developer accounts as well, so you no longer have to ask the member to run `ssh-keygen` and send a line back. Their private half goes into the ③ invitation once (send it 1:1, they delete it after pasting), and the invitation's server-shell command now uses that key file. Pasting a public key they sent is still possible under «Already have their public key?». Switching a member between tunnel-only and developer drops a board-made key.

## [0.6.25]

- **«⚙ Team & roles» account card walks you through it step by step** — the current step is marked «You are here», and each step shows small 1·2·3 sub-steps (done ones get ✔, the next one is bold). Under «① Saved» and the invitation email field it now says plainly that saving sends nothing — no email, no link; the email opens only from «③ Make invitation & copy», and you press send in your own mail app. The developer key step ② is laid out in order: copy the request (or «Request by email» when an address is set) → paste the public key line they send back and save → copy the server-shell line, paste it, sudo, `OK` → «Done — check again». Changing only the key keeps ① «Saved» (one save button inside ②), and ③·④ say what they are waiting for.
- **Developer key step explains who does what** — the final approver pastes the line in a server shell; the key pair is made on the member's own computer (a private key passed through chat would leak command access), and the server line installs the public key they sent into their account.
- **«This person only» lists just the real values** — the separate «Team default (…)» entries are gone, since they duplicated a real value. The choice starts on the team (②) value; a member left equal to ② follows it when ② changes, a different value applies to that person only. The ② heading now reads «Tasks from members — whole team». Stored format unchanged.

## [0.6.24]

- **Per-member settings and an invitation email address in «⚙ Team & roles»** — each account card gets an optional «invitation email» field: «③ Make invitation & copy» copies the text and opens a new message to that address in your own mail app (`mailto:` — the board has no mail server and never sends mail itself). An invitation that contains a private key is not opened in the mail app automatically; it gets a separate «Send by email» button with a warning to confirm. A new «this person only» row sets «sessions they can answer» (team default / their own tasks only / every session in their projects / none) and «their tasks» (team default / after approval / start directly), overriding the team values (`members[].answers`, `members[].approval`, `members[].email`). Hidden for viewers and the final approver; the authenticator setting stays team-wide. An invalid email address is refused on save.

## [0.6.23]

- **The update box no longer shows an old version as current** — after updating by hand in a server terminal (for example the one-time 0.6.22 rebase step), the board kept its last check for up to 6 hours and its last result for a day, so it said «Board updated to 0.6.15» with nothing newer while 0.6.22 was running. Now the box uses the version actually running (`board/VERSION`): a past «updated to X» or failed result that no longer matches is hidden, a check made against another version is ignored and redone 20 seconds after start (and hourly), and after every update the board checks again within seconds in case a newer version came out meanwhile. The «updated» box also shows «Now X · latest published Y (checked at …)».

## [0.6.22]

- **Updates no longer get stuck on «history has diverged»** — commits made on this server (for example by the server session, whose rules say «commit what you change») used to block every later update, and the box offered `git pull --ff-only`, which fails the same way. Now «Update» re-applies those commits on top of the new version in a temporary git worktree (the install is untouched while it tries), tests that result, switches to it and keeps the original history in a `board-local-backup-<time>` branch. If a local commit edits the same lines as the release, the box lists the local commits and conflicting files and offers «Ask the server room AI to sort it out ▶»; the manual line now shows the local commits instead of a pull that cannot work. The server-session template now says board code is shared and should be changed locally only when really needed. Boards on 0.6.21 or earlier that already show «diverged» need one manual step, because the update runs the installed (old) updater: in a server terminal `cd ~/dev-server && git status --short --untracked-files=no` (must be empty), then `git fetch origin --tags && git branch board-local-backup-$(date +%Y%m%d%H%M%S) && git -c user.name="Server Board" -c user.email=board@localhost rebase v0.6.22 && pm2 restart dev-board` (on a conflict: `git rebase --abort` and hand it to the server session). If the board then still has a broken update notice, press «Check again».

## [0.6.21]

- **Trust a project folder from the board** — «📂 Projects» cards get a «① Trust folder» button: the board records the folder as trusted in `~/.claude.json` (same lock Claude Code uses, other fields kept), so sessions no longer fail with «This folder is not trusted yet» until someone runs `claude` in a server shell. Same folder checks as adding; owner only with the authenticator re-check. A queued task that failed for this reason shows «📂 Go trust the folder» and restarts once the folder is trusted. Servers with a separate working account still get the paste-in line.

- **Projects and basics on screen, a shorter installer** — new owner-only «📂 Projects» panel: add a project by name and folder (the folder is what its AI sessions may edit), picking from folders found on the server or creating a new one; edit name/URL/note, remove from the board (files untouched), then ① trust the folder → ② «Prepare with AI» (queues rules, commands and a session log in that folder). Folder checks refuse system, hidden, whole-home, other users' and overlapping folders, store the resolved path and refuse to start a session if it later changes; a folder owned by another account needs one confirmation. The installer now asks only language and port — your name, timezone and server name move to «⚙ Settings» (and the «First setup» box gets «Basics» and «Add projects» steps); the first login still asks the server name. `kit/verify.sh` shows an empty server name as △ until the owner has logged in.

- **Team: pick the server account, and the board makes the SSH key** — the account field is now a list (existing accounts, or «+ create new»). For tunnel-only members the board makes the key pair: the public half goes into the line you paste in a server shell, the private half goes once into the invitation with paste-in lines for the member's own terminal (kept in memory only, gone after 24 h or a restart; a new key cancels the old sign-in link). Developer (shell) accounts still send their own public key — «Copy request» gives the message to send them. Choosing an existing account warns that its authorized_keys will be replaced.

- **Installer: no more dead end on «git is missing», no more «finished» when it is not** — missing git (or curl) is offered for install on the spot as root or a sudo account (apt-get/dnf/yum/apk/zypper); without sudo it shows the exact line for a root session. Run as root, git is handled **before** the dedicated account (which has no sudo) is created, and the hand-over to that account keeps the keyboard (`su --pty`; before, `su -c` silently answered nothing and used defaults). Every early stop now ends with «⛔ Install NOT finished» plus the line to run again, the root session prints its own result after the account's run, and a keyboard-less run says up front that it asks nothing.

## [0.6.20]

- **«Backup creation did not finish» now says why** — when the «create backup» task ends with no script, the card and backup window show the session's last report line (owner only) and keep «Register an existing backup» next to «Create again». The usual cause: the session found an existing daily backup and only reported its path (boards before 0.6.18 had no way to propose it) — register that copy folder instead of creating a new backup.

## [0.6.19]

- **«Release new version» refuses an empty release** — with no board commits and no [Unreleased] lines since the last release, the button now answers «Nothing to release» instead of queuing a release that would send other boards an update notice with no changes (a stale screen could still show the button).

## [0.6.18]

- **Existing backup found → one press, no typing** — when the «create backup» session finds a daily backup already running, it now proposes that copy folder and log to the board (`POST /api/backup-found`, needs the task's mark and a folder the board can read) instead of asking the owner to type paths. The card shows «backup found — register once» with «Register as found…» (and «Edit and register» pre-filled); the owner's save and approval work as before.

## [0.6.17]

- **Release counter ignores origin-only packaging files** — edits to `kit/export-public.sh` and `kit/RELEASE.md` (never shipped) no longer count as «unreleased board changes», so they cannot queue an empty release.

## [0.6.16]

- **⚙ Team: board account first, server account after** — «+ Add account» now asks only name, ID, job, access and projects; the SSH public key moved into step ② (server account). The step-② line works without a key (creates the account only) and again once the key arrives; «✔ Ready» means account + key, tracked by a `board-<fingerprint>` marker the line writes into the account comment. Saving no longer needs an existing server account or key.

## [0.6.15]

- **«Final check needed» can be ticked at once** — the deploy dialog has «Tick all N «needed»» (rows stay visible; deploy still needs every box) and the check list has «Mark all N «needed» as checked» (with a confirm). Each task is still recorded separately with who and when. Risk words in a report (permissions, payment, login, delete…) now make a task «needed» only when the session also changed code in the project, ran a DB-structure or opaque write command, or ran data-changing SQL — reports that merely say «did not touch money or permissions», answer an inquiry or explain research stay «normal». Grades are recomputed once.

- **A single server now gets a backup, not just a path form** — a project (or the server card) with no backup shows red «no backup» with «Create automatic backup…»: the board queues a task in that project's session to write one daily backup script (`scripts/board-backup.sh` — non-blocking DB dump with end-marker check, `.part` then rename, disk-space guard, 14-day retention that always keeps the newest 3, passwords read at run time never stored), add one cron line and test-restore once; then the owner approves on the card. If a daily backup already exists the session reports its paths instead. The server card uses the new `kit/server-backup.sh` (board records, sign-in data, shared rules, crontab copy). «Download newest copy to PC» (owner, SSH tunnel or Tailscale screen, authenticator, one-time ticket) is the off-server copy for a single server — within 8 days it replaces the yellow «no copy off this server». The register form no longer says «leave empty on a single server» as if that were fine.
- **Backup card wording** — «script changed, approve again» now says «the backup script was edited after approval» (it used to say a project session edited it, which was wrong on the server card).

## [0.6.14]

- **Adding a team member is one flow** — ⚙ Team & roles now takes the person's server account name and SSH public key; after saving, the card shows one «Paste in a terminal» line (creates the account if missing, installs the key as that account, sets the shell) with a copy button, and the row turns «✔ Ready» once it has run. Only job «Developer» gets a shell; every other job gets the board tunnel only (nologin + `restrict,port-forwarding,permitopen` on the key — no shell, commands or other destinations). The «no server account (Tailscale only)» choice is gone — Tailscale stays as an optional extra route; tunnel-only accounts now show in the account list; admin (sudo) and system accounts are refused.

- **Team account line hardened** — the pasted line now also limits reverse tunnels (`permitlisten`) so a tunnel-only key cannot take over another port, no longer opens `localhost` (only `127.0.0.1` on the board port), never downgrades an existing shell account to tunnel-only (asks for a new name instead), re-checks system / admin / owner accounts every time the line is built, treats membership of `docker`, `lxd` or `disk` (also as primary group) as admin-level, and shows «replaces the key» when the account already exists.
- **Phone (Termius) guide fixed** — an SSH login alone does not open the board (the tunnel is a separate step); uses your existing key if you have one (default «Export to host»), the four «New Host» fields, «Continue» on the fingerprint prompt, what a password prompt means (key not installed), the real Port Forwarding wizard order and why `127.0.0.1`. INSTALL now says «your board port (`config.json` `port`)» instead of «must be 8800»; one line on Tailscale's personal plan pricing.

## [0.6.13]

- **Section icons no longer squeeze** — the line icon in front of «Scheduled checks», «Inquiries» and «New task» kept shrinking (22→15px wide) when the summary next to it got long; it now stays square. The ⚡ «run first / quick» mark is a line icon like the others instead of a colour emoji, the «In progress» / «Waiting for a condition» fold headers no longer show two arrows, and on phones small text links («Completed list», «External services», «Turn off» …) are at least 32px tall to tap.

- **Reviewer role and «final check needed» grading** — with «Checked before deploy» on, each project can pick how «normal» finished tasks are checked (⚙ Team: as before / «needed» one by one + «normal» as one bundle / «normal» goes out on a reviewer check). The board grades each finished task from the session's transcript and report: touched screen, DB-structure, login/permission/payment paths (editable globs per project), risk words, a DB-structure command, a «[Final check needed]» line from the session, or no transcript → «needed»; everything else «normal». «Needed» tasks must be ticked one by one in the deploy dialog. New access **Reviewer**: pre-checks «normal» tasks in their projects (never their own, never «needed») and approves or declines members' proposals as written (only the final approver edits them). Anyone who sees the project can raise a task to «needed»; only the final approver lowers it. Project card «Check list n · needed k». `/api/deploy-check` now re-reads each task from the project's own unchecked list (tasks from another project are refused).

- **📎 Attachments in replies too** — a session's message box, the «Reply» box at the top and a to-do's «💬 Ask before doing it» now have the same 📎 button, paste and drag-and-drop as «New task», so you can hand a session another file mid-work. Files go to the same temporary folder and follow the same cleanup (deleted 7 days after upload by default; kept while a reply waiting for its turn still refers to them). Sending only a file with no text works. A one-word «OK» sent with a file is no longer taken as «mark done».

## [0.6.12]

- **install.sh as root now stops and offers a dedicated account** — creates it with no password and no sudo (so the AI sessions cannot become root), copies root's SSH keys to it and continues the install as that account. Without a keyboard it refuses (exit 5) unless `SB_AS_ROOT=1`. INSTALL: the dedicated-account section is no longer hidden. Root's SSH keys are written by the account itself (never by root following links in the account's home); an existing account with uid 0 or sudo/wheel/admin membership is refused; `SB_LANG` is limited to en/ko.
- **Groundwork for running the board under its own account** (no behaviour change on a normal install): every external program the board starts now goes through one gate (`board/account.js`) keyed by job — claude, git, deploy, backup, pm2, crontab, tailscale, ssh, check — and runs as the same account, as before. New optional `config.json` keys `ownerAccount` / `runAs` / `boardDir` / `workHome` let a later setup run the board as a separate system account that can only reach the owner account through a fixed list of commands. Telling an AI session from your SSH shell moved to `board/proc-peek.js` (same rules).

## [0.6.11]

- README: Claude Code version the board is checked with is now 2.1.330 (was 2.1.326)

## [0.6.10]

**⚙ Team — access, job and title are separate**
- Each person now has three fields: **access** (Final approver / Propose / View only — the only thing that decides buttons), **job** (developer, designer, planner, QA, marketer, operations, other) and **title** (free text such as lead or member). Job and title are labels: shown next to your name, in the invitation and in the session header («proposed by designer Park»)
- The old «designer» role is read as access Propose + job Designer — nothing to redo; saving ⚙ Team stores the new shape. Unknown roles still fall back to Propose, never to final approver

## [0.6.9]
**Packaging**
- `board/downloads/` (file snapshots handed over by sessions) and `board/fbtriage/` are now in `.gitignore`, so a «dev done» / quick-save commit on the install folder never picks them up.

**📥 Downloads from sessions**
- A session can now hand you a file it made (spreadsheet, PDF, image, zip…): it calls `POST /api/files` and a «📥 name · size» download button appears on its card and in the done list. Snapshot copy, project folder / session folder only, secrets and DB dumps refused, owner only by default (`filesTeam: true` adds that project's people), «✕ Withdraw», always downloaded (never opened in the browser), kept `filesKeepDays` (default 14) days.

**Deploy**
- The deploy-prep session now runs the project's pre-deploy data checks first (checks that read the dev database / dev server, if the project's deploy procedure lists them). A failure caused by test/demo data is fixed on the dev database before the deploy starts; code or real-data problems hold the deploy. Checks are never turned off or skipped.

## [0.6.8]
**Dev done**
- Pressing «Dev done» while another session in that project is working queued it silently — the card kept showing «N unpushed commits» and nothing else, so it looked like dev done had failed. The card now shows «dev done queued — starts when «session» finishes» (or «dev done running · N min») next to the dev line, the button reads «Dev done queued», the backup line says «→ dev done pushes», and the backup window explains that «Back up now» makes file/DB copies only and never pushes to GitHub

## [0.6.7]
**Deploy**
- Auto redeploy after a fixed failure (`deploy.autoRetry` + `deploy.gateFiles`, off by default): when a deploy you started fails a pre-deploy check, the fix session queued at the front ends ✅ and the board redeploys by itself after a 5-minute notice card (close it to stop). Temporary failures (rate limit, memory, connection) retry once 5 minutes later without a fix. Only within 6 h of your press, at most twice, and only if production is untouched, the deploy/check files did not change and no other session's work slipped in — otherwise the card says why and waits for your button
- A deploy that finished while the board was restarting is no longer «result unknown»: the runner records the script's exit code next to the log and judges it the same way (exit code + production marker) when it comes back
- The failure title no longer shows a «=====» divider line as the cause
**Backup**
- «needs approval» now says what and why: «backup settings not approved» (never approved — a session's «Confirm done» is not an approval) · «backup script changed — re-approve» (with when) · «backup paths changed — re-approve», and that scheduled backups keep running. An «Approve backup settings…» button sits right in the card's backup details. Deploy-side wording now reads «deploy command not approved» so the two approvals are not confused
**Connection**
- «Keep it open» suggestion on a Mac: the server now checks the tunnel itself — a shell-less tunnel (`ssh -N`, what the automatic tunnel uses) no longer gets the suggestion even when this browser lacks the «automatic tunnel» mark
- «This device drops often (N× in 7 days)» no longer counts a Mac waking from sleep (or a paused tab) as a drop — only outages over 2 minutes while the page was awake, counted once when they recover

## [0.6.6]
**Backups**
- «Connect to GitHub…» for a project with no remote: the board creates a per-project deploy key, shows the steps, refuses public repositories, checks the connection with that key only (pinned GitHub host key), then queues the first commit and push for that project's session (secret filtering and a review before pushing; never force)

**Project cards**
- The card head is tidier: three labelled summary lines (Dev · Prod · Backup) that show only what needs a look in colour; the deploy-runner line, per-copy backup lines and their small buttons move into one «More ▾» box (closed by default, remembered per project in this browser)

**Releasing (source server only)**
- «Release vX» no longer gets stuck answering «a release is already queued or running» after the previous release session was marked done (it looked for that session in the on-screen list, which hides finished sessions)

## [0.6.5]
**Backups**
- New «Backup» line on each project card: newest copy on this server, «sent to another server» (from this server's backup log) and copies received from another server — red when stale or missing, yellow when nothing is kept off this server. Works for a single server (leave sent/received empty) and for two servers that swap copies; the board never connects to the other server
- «⚙ Paths» registers the folders, log and backup script per project (`projects.json` `backup` — SERVER-GUIDE §2); saving approves them, and any change to the settings or the script needs approval again before «Back up now» runs or members see it
- The backup line also shows the code copy: whether the project's git is pushed to GitHub (or another remote) — pushed time, commits not pushed (red after the backup interval + 2h), or yellow «no code copy» when there is no remote or no commits. Read-only from this server (the remote is not queried); «Start dev done (includes push)» in the window. `"git": false` hides it
- «Back up now» (owner) runs the registered script once without a shell, in a clean environment; «Request restore» queues a restore task for that project's session — the board itself overwrites nothing

## [0.6.4]
**Updates**
- The board version and «check for updates» moved from the bottom of 🌐 Language to a chip next to the server name in the title (v… ↻ — tap to check now; shows «check failed» when the repository cannot be reached)

**Releasing (source server only)**
- Right after a release is packed (tests and review still running) the box says «packed — checking before push» instead of a red «not pushed»; it turns red only if the push is still missing 30 minutes after packing.

## [0.6.3]
**Releasing (source server only)**
- The board that publishes Server Board now counts board changes not yet released (commits since the last tag, [Unreleased] lines) and shows «Release vX» at the top; about an hour after the last change it queues the release in the server room once a day (`config.json` `"publish": {"auto": false}` turns that off). Installed boards are unaffected — they keep getting the «new version» notice within 6 hours of a release

**⚙ Team — adding a person, step by step**
- Each person is a card with four steps: ① route in (SSH account + the admin command to add their public key, or Tailscale invite) ② save ③ invitation ④ they register — each shows ✔ or what to do next
- «Make invitation & copy»: one message to send that person — sign-in link for their route, the SSH tunnel command filled with their ID (or the Tailscale address), sign-in steps and rules. Replaces the bare link pop-up · the card shows until when the link is open
- Intro shortened to the four steps; role and sign-in details folded under «Roles and sign-in rules»

**Inquiries — icon**
- The «Inquiries» row icon is now the same line icon as «Scheduled checks» (before, ✉ was left as a text character and showed as a different color emoji per device/browser)

**Status row — setup**
- After first setup is done, «Setup ✔ time / Show setup checklist» is now one line under the status row (it used to drop to a fourth cell on its own row, stacked in three lines)

**Alerts — default**
- A board that never set «Alerts to receive» now defaults to «only what needs me» (questions, needs reply, blocked; done off). Before, the default was «everything», which hides the per-task «🔔 Alerts: default / incl. done / off» picker in «New task» and the per-session «Alerts» button — so fresh installs never showed them. Boards that already chose a setting keep it; to get «done» alerts for everything again, press «Everything incl. done» in the Alerts panel (or «incl. done» for one task)

**Attachments**
- Drag and drop now works anywhere on the «New task» box and the 💬 chat box (not just the small text field). While a file is dragged over the board, the boxes that accept it get a dashed outline; dropping elsewhere no longer opens the file in the tab (and hides the board) — a short note says where to drop instead

**Deploy failures**
- A failed deploy now says why in one line, read from the deploy log: which pre-deploy check items failed, out of memory, production unreachable, or time limit — on the top card, the deploy button and the confirm box (before, the card only had the last 25 lines of output)
- The «Fix deploy failure» task goes to the front of that project's queue, and only once: a repeat failure adds its log to the same task instead of queuing another
- When the fix session ends ✅, the top of the board (and your phone) says «Deploy failure fixed — press Deploy again»
- Pressing Deploy again while the fix is still queued or working: the confirm box recommends «Deploy after the fix» — before, it recommended deploying again, which failed the same check
- Temporary failures (rate limit 429, memory, connection) first just say «press again in a few minutes» with no fix task; a second failure in a row queues one. A successful deploy drops fix tasks that have not started

**Adding people (docs)**
- OPERATIONS §1 now starts with who adds people (final approver only) and step 0 «a route in»: their own server account + SSH key (server admin, sudo) or a Tailscale invite + the Tailscale login field. Before, it began at ⚙ Team & roles, so a new member got a link they could not open
- TEAM-GUIDE gives the member the actual tunnel command and Tailscale steps (it only said «use the route you were given»); SERVER-GUIDE lists the `team` setting as final-approver-only and adds a «cannot sign in through this route» row; ⚙ Team & roles intro says a route is needed first

**Mac automatic tunnel — «keep it open» kept showing after install**
- The board only knows a Mac has the automatic tunnel from a one-time mark that the install script leaves by opening the board in the Mac's *default* browser. Using the board in another browser (or an install that stopped before that last step) meant the suggestion never went away, and «✕ Hide» came back after Mac sleep drops
- The suggestion now has «Already installed»: a one-line Mac check that lists the installed tunnels with their state and, for a running one, the address to paste into this browser once — after that it no longer shows
- `connect-mac.sh` prints that address at the end for people who use another browser

## [0.6.2]
**Inquiries**
- «Send reply» sits right on each inquiry line that has a draft — it shows the draft in a confirm box and hands it to the project session; no need to open the draft first or go to the admin page. A «Close as done after sending» tick sits next to it (on by default for «Already fixed» / «Reply only»)
- New per-project «Auto-send replies» setting at the top of the inquiry box (owner only, off by default): «Already fixed» only, or «Already fixed» + «Reply only». Matching drafts are handed to the session as soon as the list arrives — once per inquiry; the session still checks every fact against production before sending
- A line disappears from the inquiry box as soon as its «reply + close» session finishes with ✅ (it used to stay until the next inquiry check). If a later list still has it open, it shows again
- Lines nobody has judged (`확인 중`) now read «Not judged yet» instead of «Checking», and get «Ask the session to investigate»: the project session checks whether it is already fixed and why, updates the line and reports a recommendation (no reply, status change or development)
- Handed-over lines show where the job is: «#N in the queue» (waits until the session working in that folder finishes) or the session id
- Fix: reply hand-offs no longer go through the queue's «is this still needed?» pre-check — it read «the fix is done» as «the reply is done» and dropped replies unsent. Replies dropped that way are handed over again automatically when the same draft is still in the list
**First setup**
- «Open a server window» now checks for itself: when a terminal is already logged in to this server (an ssh login with a terminal — not a tunnel), the step folds into «✔ Server window — open». If the board cannot see it (other tools), «Already open — skip» folds it and is remembered in that browser; «Show the login line» opens it again
- The `ssh` line now uses the address (and port, `-p`) that current logins to this server actually use, before guessing from network cards
- Fix (0.6.0–0.6.1): «Finish setup with AI» always stopped with «Not logged in to Claude yet», even when the list showed «Log in to Claude ✔». It now reads the same login check as the list

## [0.6.1]
**Update notices**
- The board now checks for a new version every 6 hours (was once a day), and 1 hour after a failed check — a new release used to stay invisible until the next day
- When the check itself fails (cannot reach the public repository · no `git origin` in the board folder), the top of the board says so with a line to run in a server terminal, and «Check for updates» no longer answers «You are up to date» — before, a failed check looked the same as «no new version»

**Mac automatic tunnel**
- `scripts/connect-mac.sh` no longer ends silently when piped (`ssh <alias> 'cat dev-server/scripts/connect-mac.sh' | bash -s <alias>`): the whole script is read before it runs, so nothing later in it can swallow the rest of the script. 0.5.0 stopped right after «① Key login check» this way (0.6.0 already added `ssh -n`)
- If the script ends before ✅, its last line now says at which step (⓪–④) it stopped
- After the key check it says the «post-quantum key exchange» warning from older servers is harmless; the board's install step says so too

## [0.6.0]
**Mac: keep the board open without a terminal window**
- «Open on other devices» → **Mac — always open (automatic tunnel)** is now one box with the four steps in order — key, login without a password, alias, install — each with a check line, how to read it, and a copy button. The install line fetches the script from the server, so the Mac needs no copy of this repository: `S=$(ssh user@server cat dev-server/scripts/connect-mac.sh) && bash -c "$S" connect-mac <alias> user@server`
- The alias is per server (`sb-<server name>-<port>`, e.g. `sb-office-8801`), so two servers' boards no longer share `Host myserver`, the LaunchAgent name or the log file. The SSH-tunnel steps, `~/.ssh/config` sample and the reconnect checks use the same alias
- `scripts/connect-mac.sh` adds the alias to `~/.ssh/config` when it is missing (old file backed up as `~/.ssh/config.bak-serverboard`), stops if the alias already points to another server, speaks the board's language, works when piped from the server, and at the end opens the board with a marker so the board knows this Mac has the tunnel
- Right after first setup through an SSH tunnel, the board shows a card: the board is visible only while that terminal window is open → **keep it open (automatic tunnel)** / **phone too? Tailscale**. On later visits through a hand-opened tunnel it shows a one-line hint (hide it once; it comes back if this device drops twice in 7 days)
- «Could not reach the board server» on a Mac now shows, right there, one line to paste into Terminal that says what is wrong (no tunnel · stuck tunnel · automatic tunnel failing · key login), plus the install line
- The SSH instructions show the board's own port even when the page is opened through Tailscale (they used the Tailscale port)

**Also**
- A newer board version shows a **Update x.y.z** badge next to the server name; tapping it scrolls to the update box
- First setup asks for a server name first when `serverName` is empty — otherwise the authenticator entry would be «Server Board · <IP address>» (you can continue without one)
- First setup box (the «Claude Code» checklist): opens with a one-line `ssh` command for this server, numbered steps with copy buttons, sign-in without a terminal, the exact `sudo` line for start-on-reboot; the AI sign-in check no longer shows «?» when `claude auth status` prints extra lines
- First setup box: Claude Code install now uses the native installer (`curl -fsSL https://claude.ai/install.sh | bash`) instead of `npm install -g`; start-on-reboot also counts a `@reboot pm2 resurrect` crontab line as done, and its fallback line sets PATH; a private address in the `ssh` line gets a note
- `install.sh` suggests the public address first

## [0.5.0]
**New**
- Deploy connection: a project with no production server registered shows a **"Deploy · not connected"** button. The owner can connect a deploy script that is already in the project (one-line command, saving = approving it), change or disconnect it later (**⚙ Connection** on the deploy line), or — with no script yet — queue "write a deploy script" for that project's session. The board never takes or stores production addresses, accounts or keys. See [SERVER-GUIDE](docs/SERVER-GUIDE.md) section 2

**Fixes**
- An open board tab could stay on a page showing the raw `__SERVER_NAME__` placeholder after an update; the auto-reload check now compares the page as actually served
- Some session instructions and the "stopped by" label lost words in the public build (e.g. " stopped with" with no name); the release build now refuses to package text that would be cut
- First setup box: the **Copy** button no longer squeezes into a vertical column next to a long command
- `kit/verify.sh`: the terminal menu (`~/bin/dev`) is optional, so a missing menu is now △ instead of ✘
- `kit/check-host.sh`: the SSH tunnel hint uses `SB_PORT` when set
- Deploy connection refuses a script path that is a symlink (the link may be committed while the file it points to is not)
- Docs: a blank line split the `projects.json` table in the Korean server guide; the English `prodLabel` row now describes the "not connected" button

Tested with Claude Code 2.1.326 (fresh install from the README on Ubuntu, self-tests pass).

## [0.4.0]
Fixes found while installing on another server (RHEL 8 · Claude Code 2.1.311 · a Docker project).

**Fixes**
- Room list: terminal (`interactive`) entries from `claude agents --json` may have no `id` — the board and `kit/verify.sh` now read them by `sessionId` and require `id` only on background entries (verify used to fail twice with "missing field: id" and "could not read claude agents --json")
- Self-tests no longer hang where `/bin/sh` is bash (RHEL, Fedora…): the update test's fake PM2 kept the test's output pipe open; every process a test starts is now stopped by pid and its temp folder removed
- The update runner left a `/tmp/board-update-*` folder behind on every blocked or finished update — now removed
- `kit/verify.sh`: self-tests have a time limit (180s, `VERIFY_TEST_TIMEOUT`) — on timeout one ✘ line "self-tests hung" instead of a check that never ends

**Several servers**
- Boards on several servers no longer get mixed up on one computer: `install.sh` asks for a **server name** (required, default the host name; different per server) and a **board port** — it asks which ports the boards you already open from this computer use, suggests a free one and refuses ports already in use on the server. Both go to `board/config.json` and `install-info.json`. An already-installed server keeps its port; a re-run only fills an empty server name
- Sign-in cookies are per port (`sb_sess_<port>`), so signing in to one board no longer signs you out of another; the old `sb_sess` cookie is moved over once if it belongs to this board (updating keeps you signed in)
- The server name shows in the board header, the tab title and the sign-in page; `/api/ping` returns it
- No more fixed `8800`: room instructions, scheduled checks and the kit templates (`{{PORT}}`) use the configured port
- `scripts/connect-mac.sh` reads the port and name from the server, refuses a Mac-only port change, stops if the port on the Mac or a `LocalForward` in `~/.ssh/config` already belongs to another board, and checks the opened board's name. The `~/.ssh/config` sample adds `ExitOnForwardFailure yes`
- `kit/verify.sh`: ✘ when `serverName` is empty or the board answers with another name · ✘ with file:line when placed docs/commands still point to another port · △ hint on the default 8800. How to change a port: [OPERATIONS](docs/OPERATIONS.md) section 11

**Install**
- `install.sh` asks the two session settings one by one and says what each means: `permissions.defaultMode=auto` (sessions do not stop at every permission prompt) and `worktree.bgIsolation=none` (sessions work in the project folder itself; unset = each session works on its own branch and cannot see uncommitted changes). `verify.sh` shows the same explanation
- When `bgIsolation` is not `none` and the project folder has uncommitted changes, queuing or starting a task shows a warning
- `install.sh` offers the terminal menu (`~/bin/dev` + `.bashrc` block, with backup); `SB_MENU=1` adds it without asking
- New session-notes template for projects: `kit/templates/<lang>/solution-session-state.md`

**Docs / templates**
- Project rules and "Dev command settings" cover Docker projects handled only through a sudo wrapper command (no PM2: container names, wrapper commands, test command)
- [SERVER-GUIDE](docs/SERVER-GUIDE.md) section 7: pushing from the dev server to GitHub with a deploy key — the request to send the repository admin, `core.sshCommand`, allow rules for sessions, and the matching `push:` line; `/dev-done` pushes exactly that line and never works around a refusal

## [0.3.0]
**Board**
- **📎 Attachments** in "New task" and "💬 Ask the AI": add photos and files with the button, paste a screenshot, or drag and drop (25MB per file, up to 8 per send; only an allow-list of photo, document, text, archive and video types — programs such as .exe are refused). Files are stored per project in `<project>/.claude/attach-tmp/<date>/` (its own `.gitignore` is `*`, so nothing enters git). Only the owner or a member assigned to that project can upload; AI sessions and viewers cannot
- A task with attachments ends with their paths and a note: the session copies only files still needed after the task into a fitting project folder and says where in its report; reference-only files are left alone
- In 💬 chats, real images (checked by their first bytes, ≤3.5MB, 12MB per message) go straight to the model; other files are read by path, small text files are fenced as data
- Hourly cleanup: attachments are deleted `attachKeepDays` days after upload (`board/config.json`, default 7, 1–90), unsent ones after a day; files still referenced by the queue, a proposal or an open chat are kept
- "New task": attachments and "notify me about this task" share one line

## [0.2.0]
**Board**
- **Inquiries box tells you what to do:** each line gets a plain "👉 To do" (send a reply · read and decide · nothing to do) and the header counts them separately. Lines with a draft get **Copy draft** and an owner-only **Have the session send it**: it queues "send this exact draft" for that project's session, which must use the project's established reply path (dry-run first), leave the status alone, and stop and ask if a fact in the draft is not true, the customer wrote again, or no reply path exists. The same draft is never queued twice; a changed draft can be handed over again
- **Team members use their own authenticator app** (⚙ Team, on by default): sign-in link → password + own app (QR, 6 digits) + 10 backup codes; members who only have a password are asked to get a new link; lost phone = new link (old key, codes and sessions stop working)
- `serverName` in `board/config.json`: authenticator entries read "Server Board · <serverName>", so several servers no longer show identical entries
- "Already done" queue cards compare the fix time with the last production deploy (`prodMarker`): if the fix is newer, the card says it is not in production yet and to deploy first
- Owner action cards (`"act":true`) label link buttons with the site name; a to-do posted by the same session for the same work replaces its in-room action card
- Memory slots: slotted jobs run with `oom_score_adj` 500 so an out-of-memory killer picks the build, not system services

**Docs**
- New **[docs/SERVER-GUIDE.md](docs/SERVER-GUIDE.md)** (EN/KO): what differs per server and where it lives, every `projects.json` field, how sessions fill the inquiries box, what to post to the board, and a "the board shows X → do Y" table. Server and project `CLAUDE.md` templates and the dev-start command point to it
- Project settings template: new `Reply path` line (used by "Have the session send it")

## [0.1.0] — first public release
**Board**
- Rooms per project, "needs you now" box, chat view with replies, queue (one editing room per project), auto-resume, schedules, pause, deploy/dev-done buttons with confirmation
- Owner to-dos split from questions: `POST /api/todos` (steps · links · commands · `then`, optional `after` date / `waitFor` card) → "For <owner> to do" box; **Done** sends `then` to the same room (or a new queued task); stale or duplicate cards are re-checked
- Queue: add a note to a waiting task · pre-start check that skips work already done (evidence times shown in your timezone) · hand-pressed «Run now» starts even while the Claude usage limit is active
- Sessions opened in a terminal with `claude --resume` are recognised — the board never opens the same conversation again in the background
- AI login status on the board (subscription or API key); when it expires, sessions stopped by it are marked, you can log in again from the board (paste the code), and they resume by themselves once connected
- **Claude Code self-check:** whenever the Claude Code version changes, the board re-checks the Claude Code formats it relies on (commands, session list fields, session state and conversation files, `auth status`) and runs its self-tests; a failure shows a red box at the top and sends one phone alert
- Personal sign-in: password + authenticator app (TOTP) + one-time backup codes, lockouts, sessions; team roles (owner · member · viewer) with a permission table — AI sessions can only post questions, to-dos and queued tasks
- "Open as test role" for "Where to check" links: `[as=<role> <scope>=<id>]` tag → board button → signed 90-second single-use code → the project's dev-only `POST /api/auth/dev-login` (contract and reference verifier in `kit/DEV-LOGIN.md`, `kit/dev-login/verify.js`)
- English and Korean UI (`lang` in `board/config.json`), configurable timezone · AI sessions report in any language (`aiLang`, e.g. 日本語 · Español · Deutsch)
- Built-in "Open this board on another device" guide (Mac · Windows · Linux · iPhone · Android) filled with your server address; the board serves the install guide at `/docs/INSTALL.md`
- Compressed board updates, paused while the tab is hidden (less phone data)

- **Safe deploys:** with a registered deploy command, sessions only prepare or block and the board runs that command (with dry run and rollback line) from the deploy button or the scheduled check · "reviewed finished work" step before a deploy · other projects step aside during a deploy · scheduled checks deploy only if you tick «deploy» (off by default in the setup guide)
- Designer role · team member proposal cards · per-project access for members
- **Dev-site sign-in gate** (optional): nginx `auth_request` to the board, per-project on/off and exceptions, in-server test header — `kit/board-gate-install.sh <site file>:<domain>` (backs up, reloads only if `nginx -t` passes) and `kit/board-gate-uninstall.sh`
- **Login-key guard:** if Claude Code's background manager empties the login key after one failed refresh, the board restores the previous key
- **Memory slots** (optional): `kit/bin/mem-slot run <name> <MB> -- <cmd>` queues heavy jobs first-come-first-served and runs each in its own cgroup box; `kit/bin/mem-slot-guard` (a Claude Code PreToolUse hook) blocks un-slotted builds — docs/OPERATIONS.md section 8
- docs/OPERATIONS.md section 9: everything that needs the server admin (sudo) in one table
- **Updates from the board** (owner): once a day the board looks for a newer release tag (`git ls-remote` only — nothing about your server is sent). A new version shows at the top with what changed; **Update** tests the new version in a temporary folder first, then restarts the board and checks it answers — if it does not, it goes back to the previous version and your records by itself. Local edits, a changed download address or a moved tag stop it. Rule and command templates copied at install are never overwritten — **Ask the AI to apply them** queues that for the server session. No automatic updates in this version — docs/OPERATIONS.md section 10

**Install and tools**
- One-command `install.sh` (asks before installing Node/PM2/Claude Code in your account, no root; offers Claude login and permission settings; safe to re-run)
- Board **First setup** box: what's missing with commands to copy, ✔ when detected; **Finish setup with AI ▶** runs the setup prompt as a session and asks its questions as one board card
- `kit/check-host.sh` one-minute host check · "Where it runs" (shared web hosting → separate work server)
- Terminal menu (`dev`), installer prompt (EN/KO), `kit/detect.py`, `kit/verify.sh` (now also runs the self-tests and shows the Claude Code check)
- Self-tests: `cd board && node --test test/*.test.js` — no extra packages; a throwaway copy with a fake `claude`, never your real sessions
- Project `CLAUDE.md` template, server layout standard, new-project scaffold in the setup prompt · project commands in English and Korean

Tested with Claude Code 2.1.314, Node 20, Ubuntu 22.04/24.04.
