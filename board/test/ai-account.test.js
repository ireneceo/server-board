// AI 계정 여러 개 — 한도는 계정마다 · 바꾸기는 시험 통과 때만 · 한도 때 «다른 계정으로 바꿀까요?» 카드
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { loadBoard, SRC } = require('./sandbox');

delete process.env.CLAUDE_CODE_OAUTH_TOKEN;
const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const CG = path.join(sb.home, '.claude-cred-guard'), ACC = path.join(CG, 'accounts'), LK = path.join(CG, 'longkey');
fs.mkdirSync(ACC, { recursive: true, mode: 0o700 });
// 진짜 bin/ai-longkey 를 가짜 홈에 · 가짜 claude 는 열쇠에 LIMIT 이 있으면 한도 말을 함
const LK_SRC = path.join(SRC, '..', 'bin', 'ai-longkey'), HAS_TOOL = fs.existsSync(LK_SRC);   // 공개판 묶음엔 아직 없음 → 그 시험은 건너뜀
fs.mkdirSync(path.join(sb.home, 'dev-server', 'bin'), { recursive: true });
if (HAS_TOOL) fs.copyFileSync(path.join(SRC, '..', 'bin', 'ai-longkey'), path.join(sb.home, 'dev-server', 'bin', 'ai-longkey'));
else fs.writeFileSync(path.join(sb.home, 'dev-server', 'bin', 'ai-longkey'), '#!/bin/sh\nexit 1\n');
fs.chmodSync(path.join(sb.home, 'dev-server', 'bin', 'ai-longkey'), 0o755);
fs.renameSync(path.join(sb.bin, 'claude'), path.join(sb.bin, 'claude-real'));
const KD = 'D'.repeat(60);
fs.writeFileSync(path.join(sb.bin, 'claude'), '#!/bin/bash\nif [ "$1" = "setup-token" ]; then echo "Use the URL below"; echo "https://claude.ai/oauth/authorize?code=true&state=S1"; echo "Paste code here if prompted >"; read -r c; if [[ "$c" =~ ^GOO([D-G])#S1$ ]]; then L=${BASH_REMATCH[1]}; echo "Your token:"; echo "' + 'sk-an' + 't-oat01-$(printf "%0.s$L" {1..60})"; else echo "OAuth error: That code wasn\'t accepted."; fi; sleep 2; exit 0; fi\nif [ "$1" = "-p" ]; then case "${CLAUDE_CODE_OAUTH_TOKEN:-}" in *LIMIT*) echo "You\'ve hit your session limit · resets 3pm"; exit 1;; esac; echo OK; exit 0; fi\nexec "$(dirname "$0")/claude-real" "$@"\n', { mode: 0o755 });
process.env.PATH = sb.bin + ':' + process.env.PATH;

const KA = 'A'.repeat(50), KB = 'B'.repeat(46) + 'LIMIT';
const fp = (k) => crypto.createHash('sha256').update(k).digest('hex').slice(0, 12);
const IA = 'a' + fp(KA).slice(0, 7), IB = 'a' + fp(KB).slice(0, 7);
fs.writeFileSync(path.join(ACC, 'accounts.json'), JSON.stringify({ list: [
  { id: IA, label: '회사', fp: fp(KA), createdAt: '2026-12-09T00:00:00Z', expectExpire: '2027-12-09' },
  { id: IB, label: '한도계정', fp: fp(KB), createdAt: '2026-12-09T00:00:00Z', expectExpire: '2026-12-20' },
] }));
fs.writeFileSync(path.join(ACC, IA + '.key'), KA, { mode: 0o600 });
fs.writeFileSync(path.join(ACC, IB + '.key'), KB, { mode: 0o600 });

const now = Date.now();
const lim = (min) => ({ at: now - min * 60e3, resetsAt: now + 3 * 3600e3, guessed: false, type: 'five_hour' });

test('지금 계정 = longkey 지문 — 없으면 기본 로그인 · 장부에 없으면 «등록 안 됨»', () => {
  assert.equal(board.acctNow(), 'login');
  fs.writeFileSync(LK, KA, { mode: 0o600 });
  assert.equal(board.acctNow(), IA);
  fs.writeFileSync(LK, 'Z'.repeat(60), { mode: 0o600 });
  assert.equal(board.acctNow(), 'unregistered');
  fs.unlinkSync(LK);
  assert.equal(board.acctNow(), 'login');
  const v = board.acctView({}, now);
  assert.equal(v.registered, 2);
  assert.ok(v.list.find((x) => x.id === IB).expireSoon, '30일 안 만료');
  assert.ok(!JSON.stringify(v).includes(KA) && !JSON.stringify(v).includes(fp(KA)), '열쇠·지문 안 내보냄');
});

test('한도는 계정마다 — 기본 로그인으로 걸린 방은 회사 계정으로 바꾸면 한도가 아니고 바로 이어서 · 터미널 창 한도는 막지 않음', () => {
  board.acctNoteRoom('11111111');   // 기본 로그인으로 띄운 방
  const rooms = [{ id: '11111111', sessionId: '11111111-x', kind: 'background', cwd: '/x', name: '일', project: 'demo', state: 'idle', limitInfo: lim(10) }];
  assert.ok(board.limitNowOf(rooms, now), '기본 로그인일 때는 한도');
  fs.writeFileSync(LK, KA, { mode: 0o600 });
  assert.equal(board.limitNowOf(rooms, now), null, '회사 계정으로 바꾸면 한도 아님');
  const st = { queue: [], userStopped: {}, parked: {}, completed: {} };
  assert.equal(board.queueLimitRooms(rooms, st, now), true);
  assert.equal(st.queue[0].resumeSessionId, '11111111-x', '옛 계정 한도로 멈춘 방 → 이어서');
  const term = [{ id: '22222222', kind: 'interactive', limitInfo: lim(5) }];
  assert.equal(board.limitNowOf(term, now), null, '터미널 창(기본 로그인) 한도가 회사 계정 방을 막지 않음');
  board.acctNoteRoom('33333333');   // 회사 계정으로 이어간 방이 한도
  const l = board.limitNowOf([{ id: '33333333', kind: 'background', limitInfo: lim(1) }], now);
  assert.ok(l && l.acct === IA);
});

test('한도 카드 — 한도 아닌 다른 계정만 단추 · 같은 한도엔 한 번 · 굵은 질문', () => {
  const st = { asks: {}, queue: [], acctLimited: { [IB]: now + 3600e3 } };
  const board1 = { limit: { from: now - 60e3, until: now + 3600e3, acct: IA, label: '5시간 한도', type: 'five_hour' }, rooms: [] };
  const due = board.acctAskDue(st, board1.limit, now);
  assert.deepEqual(due.others.map((x) => x.id), ['login'], '한도계정은 빠지고 기본 로그인만');
  const aid = board.acctAskMake(st, board1, now, due);
  assert.match(st.asks[aid].question, /\*\*다른 AI 계정으로 바꿔서 지금 이어갈까요\?\*\*$/);
  assert.equal(board.acctAskDue(st, board1.limit, now), null, '카드가 있으면 또 안 만듦');
  delete st.asks[aid];
  assert.equal(board.acctAskDue(st, board1.limit, now), null, '같은 한도엔 한 번');
});

test('다른 계정이 없으면 등록 안내 — 7일에 한 번', () => {
  const st = { asks: {}, queue: [] };
  const fake = { from: now, until: now + 3600e3, acct: 'login', label: '5시간 한도' };
  const accFile = path.join(ACC, 'accounts.json'), keep = fs.readFileSync(accFile);
  fs.writeFileSync(accFile, '{"list":[]}');
  try {
    const d = board.acctAskDue(st, fake, now);
    assert.ok(d && d.others.length === 0);
    const aid = board.acctAskMake(st, { limit: fake, rooms: [] }, now, d);
    assert.match(st.asks[aid].question, /ai-longkey add/);
    assert.match(st.asks[aid].question, /\*\*다른 계정은 한가할 때 서버 창에서 등록하고, 지금은 풀릴 때까지 기다릴까요\?\*\*$/);
    delete st.asks[aid]; delete st.acctAsked;
    assert.equal(board.acctAskDue(st, fake, now + 3600e3), null, '7일 안엔 다시 안내 안 함');
  } finally { fs.writeFileSync(accFile, keep); }
});

test('작업방·팀원은 계정을 못 바꿈(주인만)', async () => {
  assert.equal((await board.permit({ role: 'agent' }, '/api/ai-account', { use: 'login' }) || [])[0], 403);
  assert.equal((await board.permit({ role: 'member', user: 'm' }, '/api/ai-account', { use: 'login' }) || [])[0], 403);
  assert.ok(board.needsFresh({ role: 'owner', via: 'tunnel', fresh: false }, '/api/ai-account'), '인증 앱 다시 확인 대상');
});

let port;
function call(url, body) {
  return new Promise((ok, no) => {
    const headers = { 'x-test-sock': 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' };
    const r = http.request({ host: '127.0.0.1', port, path: url, method: 'POST', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.on('error', no); r.write(JSON.stringify(body)); r.end();
  });
}

test('바꾸기 — 시험 통과면 longkey 가 그 열쇠 · 한도 계정이면 그대로 · 기록에 열쇠 없음', { skip: !HAS_TOOL && 'bin/ai-longkey 없음(공개판)' }, async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    fs.unlinkSync(LK);
    let [c, j] = await call('/api/ai-account', { use: IA });
    assert.equal(c, 200); assert.equal(j.ok, true, j.message);
    assert.equal(fs.readFileSync(LK, 'utf8'), KA);
    assert.equal(process.env.CLAUDE_CODE_OAUTH_TOKEN, KA, '상황판이 바로 반영');
    [c, j] = await call('/api/ai-account', { use: IB });
    assert.equal(j.ok, false, '한도 계정은 시험에서 떨어짐');
    assert.match(j.message, /그대로/);
    assert.equal(fs.readFileSync(LK, 'utf8'), KA, '그대로');
    [c, j] = await call('/api/ai-account', { use: 'login' });
    assert.equal(j.ok, true, j.message);
    assert.ok(!fs.existsSync(LK), '기본 로그인 = longkey 없음');
    [c] = await call('/api/ai-account', { use: 'a0000000' });
    assert.equal(c, 404);
    [c] = await call('/api/ai-account', { use: '../x' });
    assert.equal(c, 400);
    const logDir = path.join(sb.dir, 'log');
    const all = fs.readdirSync(logDir).map((n) => { try { return fs.readFileSync(path.join(logDir, n), 'utf8'); } catch (_) { return ''; } }).join('');
    assert.ok(/acct-switch/.test(all));
    assert.ok(!all.includes(KA) && !all.includes(KB), '열쇠 안 남김');
  } finally { board.server.close(); }
});

test('같은 열쇠에 이름만 붙으면(등록 안 된 열쇠를 장부에 올림) 계정 바꿈이 아님 — 방 기록만 새 번호로', () => {
  const KC = 'C'.repeat(55), IC = 'a' + fp(KC).slice(0, 7);
  fs.writeFileSync(LK, KC, { mode: 0o600 });
  assert.equal(board.acctNow(), 'unregistered');
  board.acctNoteRoom('44444444');
  const n = board.acctData().hist.length;
  const accFile = path.join(ACC, 'accounts.json'), d = JSON.parse(fs.readFileSync(accFile, 'utf8'));
  d.list.push({ id: IC, label: '기본 1년 열쇠', fp: fp(KC) }); fs.writeFileSync(accFile, JSON.stringify(d));
  assert.equal(board.acctNow(), IC);
  assert.equal(board.acctData().hist.length, n, '새 바꿈 이력 없음');
  assert.equal(board.acctData().roomAcct['44444444'], IC, '방 기록을 새 번호로');
  assert.equal(board.limitNowOf([{ id: '44444444', kind: 'background', limitInfo: lim(3) }], now).acct, IC, '한도가 그대로 지금 계정 것');
  fs.unlinkSync(LK);
});

test('상황판에서 계정 더하기 — 주소 받기 → 코드 → 시험·등록 · 틀린 코드는 등록 안 함', { skip: !HAS_TOOL && 'bin/ai-longkey 없음(공개판)' }, async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    { const [c0, j0] = await call('/api/ai-account/add/start', { label: '개인2' }); assert.equal(c0, 410); assert.equal(j0.code, 'USE_TERMINAL'); }
    let [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인2' });
    assert.equal(j.ok, true, j.message); assert.match(j.url, /^https:\/\/claude\.ai\/oauth\/authorize/);
    [c, j] = await call('/api/ai-account/add/code', { code: 'BAD#S1' });
    assert.equal(j.ok, false); assert.equal(j.code, 'BAD_CODE');
    [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인2' });
    assert.equal(j.ok, true);
    [c, j] = await call('/api/ai-account/add/code', { code: 'GOOD#S1' });
    assert.equal(j.ok, true, j.message);
    const led = JSON.parse(fs.readFileSync(path.join(ACC, 'accounts.json'), 'utf8')).list;
    assert.ok(led.some((a) => a.label === '개인2'), '장부에 올라감');
    [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인2' });
    assert.equal(c, 400, '같은 이름은 거절');
    [c] = await call('/api/ai-account/add/start', { legacy: true, label: 'a"b' });
    assert.equal(c, 400);
    const logDir = path.join(sb.dir, 'log');
    const all = fs.readdirSync(logDir).map((n) => { try { return fs.readFileSync(path.join(logDir, n), 'utf8'); } catch (_) { return ''; } }).join('');
    assert.ok(!all.includes(KD) && !all.includes('GOOD#S1'), '열쇠·코드 안 남김');
    assert.equal((await board.permit({ role: 'agent' }, '/api/ai-account/add/start', { label: 'x' }) || [])[0], 403);
  } finally { board.server.close(); }
});

// 등록하고 바로 바꾸기 · 바로 바꾸고 하던 계정 빼기 · 계정 빼기
test('추가하면서 바로 바꾸기 · 바꾸고 지금 계정 빼기 · 안 쓰는 계정 빼기(지금 계정은 거절)', { skip: !HAS_TOOL && 'bin/ai-longkey 없음(공개판)' }, async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  const KE = 'sk-an' + 't-oat01-' + 'E'.repeat(60), KF = 'sk-an' + 't-oat01-' + 'F'.repeat(60);
  const ledger = () => JSON.parse(fs.readFileSync(path.join(ACC, 'accounts.json'), 'utf8')).list;
  try {
    // 바로 바꾸기
    let [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인3', mode: 'use' });
    assert.equal(j.ok, true, j.message);
    [c, j] = await call('/api/ai-account/add/code', { code: 'GOOE#S1' });
    assert.equal(j.ok, true, j.message); assert.equal(j.switched, true, '바뀜');
    assert.equal(fs.readFileSync(LK, 'utf8').trim(), KE, 'longkey = 새 열쇠');
    const i3 = ledger().find((a) => a.label === '개인3').id;
    assert.equal(board.acctNow(), i3);
    // 바꾸고 지금 계정(개인3) 빼기
    [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인4', mode: 'replace' });
    assert.equal(j.ok, true, j.message);
    [c, j] = await call('/api/ai-account/add/code', { code: 'GOOF#S1' });
    assert.equal(j.ok, true, j.message); assert.equal(j.switched, true);
    assert.equal(fs.readFileSync(LK, 'utf8').trim(), KF);
    assert.ok(!ledger().some((a) => a.label === '개인3'), '하던 계정 장부에서 빠짐');
    assert.ok(!fs.existsSync(path.join(ACC, i3 + '.key')), '하던 계정 열쇠 지움');
    const i4 = ledger().find((a) => a.label === '개인4').id;
    // 시험 실패(한도 계정 등)면 아무것도 안 바뀜 — 틀린 코드
    [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인5', mode: 'replace' });
    [c, j] = await call('/api/ai-account/add/code', { code: 'BAD#S1' });
    assert.equal(j.ok, false); assert.equal(board.acctNow(), i4, '그대로');
    // 계정 빼기 — 지금 계정은 거절 · 안 쓰는 계정은 빠짐
    [c, j] = await call('/api/ai-account/remove', { id: i4 });
    assert.equal(c, 409); assert.ok(ledger().some((a) => a.id === i4));
    const i2 = ledger().find((a) => a.label === '개인2').id;
    [c, j] = await call('/api/ai-account/remove', { id: i2 });
    assert.equal(j.ok, true, j.message);
    assert.ok(!ledger().some((a) => a.id === i2)); assert.ok(!fs.existsSync(path.join(ACC, i2 + '.key')));
    [c] = await call('/api/ai-account/remove', { id: 'a0000000' });
    assert.equal(c, 404);
    assert.equal((await board.permit({ role: 'agent' }, '/api/ai-account/remove', { id: i4 }) || [])[0], 403);
    assert.equal((await board.permit({ role: 'member', user: 'm' }, '/api/ai-account/remove', { id: i4 }) || [])[0], 403);
    assert.ok(board.needsFresh({ role: 'owner', via: 'tunnel', fresh: false }, '/api/ai-account/remove'), '인증 앱 다시 확인 대상');
    // 장부에 없던 열쇠를 쓰다가 «바꾸고 빼기» — 하나뿐인 사본은 «기본 1년 열쇠» 로 남김 (Fable 완료 검증 ①)
    const KU = 'U'.repeat(55);
    fs.writeFileSync(LK, KU, { mode: 0o600 });
    assert.equal(board.acctNow(), 'unregistered');
    [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인6', mode: 'replace' });
    [c, j] = await call('/api/ai-account/add/code', { code: 'GOOE#S1' });
    assert.equal(j.ok, true, j.message); assert.equal(j.switched, true);
    const kept = ledger().find((a) => a.label === '기본 1년 열쇠' && a.fp === fp(KU));
    const offKU = fs.existsSync(LK + '.off') && fs.readFileSync(LK + '.off', 'utf8').trim() === KU;   // «기본 1년 열쇠» 이름이 이미 있으면 장부 대신 옆(.off)으로
    assert.ok((kept && fs.readFileSync(path.join(ACC, kept.id + '.key'), 'utf8').trim() === KU) || offKU, '하던 열쇠 남김');
    const logDir = path.join(sb.dir, 'log');
    const all = fs.readdirSync(logDir).map((n) => { try { return fs.readFileSync(path.join(logDir, n), 'utf8'); } catch (_) { return ''; } }).join('');
    assert.ok(!all.includes('E'.repeat(60)) && !all.includes('F'.repeat(60)), '열쇠 안 남김');
  } finally { board.server.close(); }
});

// 계정 추가 중 «등록한 뒤» 바꾸기
test('추가 중에 «등록만» → «바로 바꾸기» 로 고치면 코드 넣을 때 바뀜 · 추가 중이 아니면 409', { skip: !HAS_TOOL && 'bin/ai-longkey 없음(공개판)' }, async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  try {
    let [c, j] = await call('/api/ai-account/add/mode', { mode: 'use' });
    assert.equal(c, 409, '추가 중 아님');
    [c, j] = await call('/api/ai-account/add/start', { legacy: true, label: '개인7' });
    assert.equal(j.ok, true, j.message);
    assert.equal(board.acctView({}, Date.now()).adding.mode, 'keep');
    [c, j] = await call('/api/ai-account/add/mode', { mode: 'nope' });
    assert.equal(c, 400);
    [c, j] = await call('/api/ai-account/add/mode', { mode: 'use' });
    assert.equal(j.ok, true); assert.equal(board.acctView({}, Date.now()).adding.mode, 'use');
    [c, j] = await call('/api/ai-account/add/code', { code: 'GOOG#S1' });
    assert.equal(j.ok, true, j.message); assert.equal(j.switched, true, '바로 바뀜');
    assert.equal(fs.readFileSync(LK, 'utf8').trim(), 'sk-an' + 't-oat01-' + 'G'.repeat(60));
    assert.equal((await board.permit({ role: 'agent' }, '/api/ai-account/add/mode', { mode: 'use' }) || [])[0], 403);
    assert.ok(board.needsFresh({ role: 'owner', via: 'tunnel', fresh: false }, '/api/ai-account/add/mode'), '인증 앱 다시 확인 대상');
  } finally { board.server.close(); }
});
