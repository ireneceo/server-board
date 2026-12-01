#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');
const updater = require('./updater');
const acct = require('./account');

const DIR = path.join(__dirname, '..');
const CONF = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8')); } catch (_) { return {}; } })();
const KO = CONF.lang === 'ko';
const L = (ko, en) => (KO ? ko : en);
const PORT = Number(CONF.port) || 8800;
const YES = process.argv.includes('--yes') || process.argv.includes('-y');

function underAi() {
  if (process.env.CLAUDECODE) return true;
  for (let p = process.ppid, i = 0; p > 1 && i < 40; i++) {
    try {
      if (/(^|\/)claude$/.test(fs.readFileSync('/proc/' + p + '/cmdline', 'utf8').split('\0')[0])) return true;
      if (/(^|\0)CLAUDECODE=1(\0|$)/.test(fs.readFileSync('/proc/' + p + '/environ', 'utf8'))) return true;
      p = Number(fs.readFileSync('/proc/' + p + '/stat', 'utf8').replace(/^.*\)\s+/, '').split(' ')[1]);
    } catch (_) { break; }
  }
  return false;
}
function log(entry) {
  try {
    const d = new Date(), dir = path.join(__dirname, 'log');
    fs.mkdirSync(dir, { recursive: true });
    fs.appendFileSync(path.join(dir, d.toISOString().slice(0, 10) + '.log'), JSON.stringify({ at: d.toISOString(), by: 'terminal:' + String(acct.OWNER_ACCOUNT).toLowerCase(), ...entry }) + '\n');
  } catch (_) {}
}
/** PM2 에서 이 설치본의 server.js 를 돌리는 앱 번호 — 상황판 안에서는 process.env.pm_id 를 쓰지만 터미널은 jlist 로 찾는다 */
function findPm2Id() {
  const probe = updater.pm2Info('0');
  if (!probe) return null;
  try {
    const out = String(acct.execFileSync('self', probe.bin, ['jlist'], { timeout: 20000, maxBuffer: 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }));
    const a = JSON.parse(out.slice(out.indexOf('[')));
    const me = a.find((x) => path.resolve((x.pm2_env && x.pm2_env.pm_exec_path) || '') === path.join(DIR, 'board', 'server.js'));
    return me ? String(me.pm_id) : null;
  } catch (_) { return null; }
}
const ask = (q) => new Promise((r) => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, (a) => { rl.close(); r(a); }); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const WHY = {
  off: L('이 서버는 업데이트를 꺼 두었어요(config.json update.off)', 'Updates are turned off on this server (config.json update.off)'),
  'no-version': L('판 번호(board/VERSION)가 없어요 — 공개판으로 설치한 서버가 아니에요', 'No board/VERSION — not an install of the public release'),
  'no-origin': L('받아 올 저장소(git origin)가 없어요', 'No git origin to update from'),
  fetch: L('저장소에 연결하지 못했어요 — 인터넷 연결을 확인하세요', 'Could not reach the repository — check the network'),
  'origin-changed': L('받아 오는 주소가 처음과 달라졌어요(OPERATIONS 10절 «저장소를 옮겼으면»)', 'The repository address changed (OPERATIONS §10)'),
  'tag-moved': L('같은 판 번호가 다른 코드를 가리켜요 — 받지 않아요', 'The same version tag points to different code — not installing'),
  'tag-version': L('새 판 표시와 판 번호가 맞지 않아요 — 받지 않아요', 'Tag and VERSION do not match — not installing'),
  'no-pm2': L('PM2 에 이 상황판(dev-board)이 없어요 — pm2 list 로 확인하세요', 'This board (dev-board) is not in PM2 — check pm2 list'),
  dirty: L('커밋하지 않고 고친 파일이 있어요 — git status 로 보세요', 'There are uncommitted edits — see git status'),
  diverged: L('이 서버에서 따로 한 커밋이 새 판과 겹쳐요 — 서버 방 AI 에게 풀기를 맡기세요(OPERATIONS 10절)', 'Commits made on this server conflict with the new version — ask the server room AI (OPERATIONS §10)'),
  git: L('git 명령이 실패했어요', 'A git command failed'),
  memory: L('서버 메모리가 모자라요 — 무거운 작업이 끝난 뒤 다시', 'Not enough free memory — try again later'),
};

(async () => {
  if (!process.stdin.isTTY || !process.stdout.isTTY) { console.error(L('✘ 사람이 친 서버 터미널에서만 됩니다(TTY).', '✘ Only from a server terminal typed by a person (TTY).')); process.exit(2); }
  if (underAi()) { console.error(L('✘ 작업방(AI) 안에서는 새 판을 받을 수 없습니다 — 서버 창에서 직접 dev update', '✘ Cannot update from inside an AI session — run dev update in a server shell')); log({ action: 'update-cli-refused', why: 'ai' }); process.exit(3); }
  const lk = updater.running(DIR);
  if (lk) { console.log(L('이미 받는 중이에요(pid ' + lk.pid + ') — 1~3분 뒤 dev update 로 다시 보세요', 'Already updating (pid ' + lk.pid + ') — check again in 1–3 min')); process.exit(0); }
  if (updater.stalled(DIR)) console.log(L('⚠ 지난 받기가 도중에 멈춘 기록이 있어요(board/update-result.json) — 상황판 맨 위 «되돌리기/그대로 쓰기» 또는 OPERATIONS 10절', '⚠ A previous update stopped midway (board/update-result.json) — see OPERATIONS §10'));

  const pmId = findPm2Id();
  let seen = {};
  try { seen = (JSON.parse(fs.readFileSync(path.join(__dirname, 'state.json'), 'utf8')).update) || {}; } catch (_) {}
  console.log(L('새 판 확인 중…', 'Checking for a new version…'));
  const c = await updater.check(DIR, CONF, seen, pmId);
  log({ action: 'update-cli-check', current: c.current, latest: c.latest || null, canApply: !!c.canApply, reason: c.why || null });
  console.log(L('지금 판: ', 'Current: ') + (c.current || '?') + (c.latest ? L(' · 최신: ', ' · latest: ') + c.latest : ''));
  if (!c.newer) {
    if (c.why) { console.log('✘ ' + (WHY[c.why] || c.why) + (c.err ? '\n  ' + c.err : '')); process.exit(1); }
    console.log(L('✔ 이미 최신이에요.', '✔ Already up to date.')); process.exit(0);
  }
  if (c.notes) console.log('\n' + L('바뀐 점:', 'Changes:') + '\n' + c.notes.split('\n').slice(0, 40).join('\n') + '\n');
  if (!c.canApply) {
    console.log('✘ ' + L('받을 수 없어요: ', 'Cannot install: ') + (WHY[c.why] || WHY[String(c.why).replace(/-.*/, '')] || c.why));
    if (c.dirty && c.dirty.length) console.log('  ' + c.dirty.join('\n  '));
    if (c.conflict && c.conflict.length) console.log(L('  겹친 파일: ', '  Conflicting files: ') + c.conflict.join(', '));
    process.exit(1);
  }
  if (!YES) {
    const a = String(await ask(L(c.latest + ' 을 받을까요? 시험 뒤 상황판이 잠깐 꺼졌다 켜지고, 안 뜨면 저절로 지금 판으로 돌아가요 [y/N] ', 'Install ' + c.latest + '? The board restarts briefly after testing and goes back by itself if it does not come up [y/N] '))).trim().toLowerCase();
    if (!/^(y|yes|예|네|ㅇ)$/.test(a)) { console.log(L('받지 않았어요.', 'Not installed.')); process.exit(0); }
  }
  const before = updater.readResult(DIR);
  const r = updater.start(DIR, { tag: c.tag, port: PORT, pm2: updater.pm2Info(pmId) });
  log({ action: 'update-apply', via: 'terminal', tag: c.tag, from: c.current, ok: r.ok, err: r.err || null });
  if (!r.ok) { console.log('✘ ' + L('시작하지 못했어요: ', 'Could not start: ') + r.err); process.exit(1); }
  console.log(L('받는 중 — 새 판 시험(1~3분) → 상황판 다시 켜기 → 20초 확인. 이 창을 닫아도 계속됩니다.', 'Updating — testing (1–3 min) → restart → 20 s check. It continues even if you close this window.'));
  // 결과 기다리기(최대 8분) — 실행기는 따로 도니 이 창이 끊겨도 받기는 끝까지 간다
  const t0 = Date.now();
  let last = '';
  while (Date.now() - t0 < 8 * 60e3) {
    await sleep(3000);
    const res = updater.readResult(DIR);
    if (!res || (before && res.startedAt === before.startedAt)) continue;
    if (res.phase && res.phase !== last) { last = res.phase; process.stdout.write('  · ' + res.phase + '\n'); }
    if (res.result) {
      const ok = res.result === 'done';
      console.log((ok ? '✔ ' : '✘ ') + (ok ? L(c.latest + ' 으로 바꿨어요. 상황판을 새로고침하세요.', 'Now on ' + c.latest + '. Reload the board.')
        : res.result === 'rolled-back' ? L('새 판이 뜨지 않아 지금 판으로 되돌렸어요.', 'The new version did not come up — went back.')
        : L('받지 않았어요(' + res.result + ').', 'Not installed (' + res.result + ').')) + (res.why ? ' (' + res.why + (res.why === 'tests' && res.failed ? ': ' + [].concat(res.failed).slice(0, 5).join(', ') : '') + ')' : ''));
      console.log(L('  기록: ', '  Log: ') + path.join(DIR, res.log || 'board/log/update'));
      process.exit(ok ? 0 : 1);
    }
  }
  console.log(L('아직 끝나지 않았어요 — 몇 분 뒤 dev update 로 다시 보거나 board/update-result.json 을 보세요.', 'Not finished yet — run dev update again in a few minutes or see board/update-result.json.'));
})();
