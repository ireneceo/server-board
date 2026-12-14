# Team guide (Propose and View only)

> For people who request work on this board (any job — developer, designer, planner…). No server knowledge needed.

## Getting in
1. Install an authenticator app on your phone (Google Authenticator or any standard app). It must be **your own phone and app** — never borrow someone else's.
2. Open the **sign-in link** the final approver sent you (24 hours, single use). Follow the screen: app ＋ → scan the QR (on a phone, tap «Add to authenticator») → type the 6 digits of the new **«Server Board · server name»** entry → set a password (10+ characters) → write down the **10 backup codes** (password manager or paper — not photos, chat or an AI chat).
3. Next time, open the board address and sign in with **ID + password + the 6 digits**. ID = your server account name.
- **Several servers?** Each server has its own link and registration. The app shows one «Server Board · server name» entry per server — use the one for the server you are signing in to.
- Code keeps failing? Follow the sign-in screen — first turn on **automatic** date & time on the phone (usually the fix) · check you read the «Server Board · server name» entry · still failing with no backup code: ask the final approver for a **new sign-in link** (register again from scratch).
- Lost your phone? A backup code (each works once) gets you in. To register a new phone, ask the final approver for a **new sign-in link** (you set the password again too).
- If the final approver turned off «Members also use an authenticator» on a server, its link has no app step — password only.
- **Route in** (the board is not open to the internet — the final approver creates your server account):
  - SSH tunnel: if the invitation has «Put in your access key», paste those lines once into a terminal on your computer (Mac Terminal · Linux · Windows Git Bash; ends with OK — then delete the message). Developers (server shell accounts) too — the final approver makes the key on the board and puts it in the invitation (to use your own key instead, send them one line of `~/.ssh/id_ed25519.pub`); then keep `ssh -N -L <port>:127.0.0.1:<port> <your id>@<server>` running (nothing prints once it is connected — leave that window open) and open `http://localhost:<port>`. The tunnel must be opened **with your own account**
  - Only job «Developer» gets a server shell — other accounts get the board tunnel only (no shell or commands)
  - Tailscale (optional, if the final approver added it): accept the invite, turn on the Tailscale app and open `https://<server>.ts.net`
  - Any route gives the same ID and role. Open the sign-in link on the address that matches your route (localhost or ts.net).
4. **👤 name · role** at the top: sign out · change password · new backup codes.
- After 48 hours idle or 7 days you sign in again.
- 5 wrong passwords lock you out for 15 minutes. Forgot it? Ask the final approver for a new link.

## What you can do
- You see only your assigned projects.
- **Requests go in as proposals.** The final approver chooses do / edit & do / don't before work starts (depending on settings).
- You can answer questions from sessions started from your own proposals (setting «Sessions members answer» — the final approver may set it per person to «every session in their projects» or «none»).
- If the final approver assigns a question to you, the card shows «Who answers: you» and you answer it (separate from the setting above). If you can't, press «Hand back». Commands, terminal work and session actions are never assigned.
- Deploys, settings, deletes and team changes are for the final approver.
- **Check list before deploy** (project card «Check list n · needed k» — when the project has a «Normal tasks» mode on): the board splits finished tasks into «final check needed» (touched screens, DB structure, login, permissions, money or deletion, marked by the session, or could not be graded) and «normal». Anyone can **raise** a «normal» task to «needed» (only the final approver lowers). The final approver checks «needed» tasks one by one or with **«Tick all»** (still recorded per task, who and when). Risk words in a report (permissions, payment…) count toward «needed» only when that session changed code or ran a data-changing command. A task the final approver marks done in the session list («✓ Mark done») also counts as checked before deploy, so the deploy is not asked again («Mark all finished as done» skips only tasks a person raised to «needed»).
- With **Reviewer** access you «Review» «normal» tasks in your projects and approve or decline members' proposals as written (editing is for the final approver). Not your own tasks or proposals. «Final check needed» tasks and deploys stay with the final approver.
- What you can press is set by your **access** (Reviewer / Propose / View only). Job (developer, designer…) and title (lead, member…) are labels — they do not change access, and the session gets them with your request (e.g. «proposed by designer Park»).
- **Designer (frontend) direct start** — if the final approver set your account to «Frontend scope at once» and gave the project frontend paths, your tasks start without approval (you see «Starting directly within the frontend scope»). That session can only edit files inside those screen folders — never login, permission or payment files, build config or package.json. Inside them it can restyle (CSS/styled, classes, wrapper layout, wording, images) but cannot add, remove, reorder or regroup items bound to data (form fields, table columns, lists), change code that loads or processes data, or create new code files — those go up as your proposal. The same «data lock» applies to every task a designer puts in, even ones started after approval, unless the approver ticks «Also allow data changes». If the API, server code, DB or a deploy is needed, the session sends just that part up as your «proposal» for the final approver. Finished work is checked by the final approver before deploy. Tasks starting with «/» are always proposals.

## Writing a good request
- What · why · which screen (address) · what «done» looks like, in one piece.
- Paste screen addresses as they are.

## Don't
- **Never put passwords, keys, customer personal data or production data in a request.** Requests are passed to an AI session as written.
- Don't share your sign-in or authenticator. Everyone gets their own.
