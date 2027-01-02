// 방 상태 판정·터미널 창 대화·AI 로그인 끊김 — 상황판이 «무엇을 보여 주고 무엇을 저절로 하나» 의 뿌리
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());

const now = Date.now();
const bg = (o) => Object.assign({ kind: 'background', id: 'abcd1234', name: '일', state: 'idle', status: 'idle' }, o);
const tr = (o) => Object.assign({ lastReport: '', lastActivity: now }, o);

test('꺼진 방 — 보고 첫 줄로 상태', () => {
  assert.equal(board.judge(bg({}), tr({ lastReport: '✅ 완료 — 끝' }), now).code, 'done');
  assert.equal(board.judge(bg({}), tr({ lastReport: '⏸ 답 필요\n**할까요?**' }), now).code, 'waiting');
  assert.equal(board.judge(bg({}), tr({ lastReport: '❌ 막힘 — 권한' }), now).code, 'blocked');
  assert.equal(board.judge(bg({}), tr({ lastReport: '' }), now).code, 'off');
});

test('멈춘 방 — 로그인 만료 · 대화 너무 김 · 그 밖', () => {
  const login = board.judge(bg({ state: 'blocked' }), tr({ lastReport: 'Login expired · Please run /login' }), now);
  assert.equal(login.code, 'stopped'); assert.equal(login.loginGone, true);
  const long = board.judge(bg({ state: 'blocked' }), tr({ lastReport: 'Prompt is too long' }), now);
  assert.equal(long.code, 'stopped'); assert.equal(long.tooLong, true);
  const other = board.judge(bg({ state: 'blocked' }), tr({ lastReport: 'Hook blocked' }), now);
  assert.equal(other.code, 'stopped'); assert.ok(!other.loginGone && !other.tooLong);
});

test('일하는 중 · 30분 넘게 움직임 없으면 «멈춘 것 같음»', () => {
  assert.equal(board.judge(bg({ pid: 1, status: 'busy' }), tr({}), now).code, 'working');
  assert.equal(board.judge(bg({ pid: 1, status: 'busy' }), tr({ lastActivity: now - 31 * 60e3 }), now).code, 'stuck');
});

test('터미널 창 — 허락 창이면 맨 위로(termWin), 그 밖엔 그냥 터미널 창', () => {
  const w = board.judge({ kind: 'interactive', pid: 1, status: 'waiting', waitingFor: 'permission prompt' }, tr({}), now);
  assert.equal(w.code, 'waiting'); assert.equal(w.termWin, true);
  assert.equal(board.judge({ kind: 'interactive', pid: 1, status: 'busy' }, tr({}), now).code, 'working');
});

test('터미널 창에서 --resume 으로 연 대화를 알아봄', () => {
  const proc = path.join(sb.root, 'proc');
  const sid = 'ab12cd34-1111-2222-3333-444455556666';
  const mk = (pid, argv, tty) => {
    fs.mkdirSync(path.join(proc, String(pid)), { recursive: true });
    fs.writeFileSync(path.join(proc, String(pid), 'cmdline'), argv.join('\0') + '\0');
    fs.writeFileSync(path.join(proc, String(pid), 'stat'), pid + ' (claude) S 1 ' + pid + ' ' + pid + ' ' + tty + ' 0 0');
  };
  mk(10, ['/home/x/.local/bin/claude', '--resume', sid], 0);          // 뒤에서 도는 것(터미널 없음) — 아님
  assert.equal(board.termHolder(sid, proc), null);
  mk(11, ['/home/x/.local/bin/claude', '--resume', 'ffffffff-0000'], 34817);   // 다른 대화 — 아님
  assert.equal(board.termHolder(sid, proc), null);
  mk(12, ['/home/x/.local/share/claude/versions/2.1.314', '-r', sid.slice(0, 8)], 34818);   // 터미널 + 같은 대화(앞 8자리)
  assert.deepEqual(board.termHolder(sid, proc), { pid: 12, tty: 34818 });
  mk(13, ['/usr/bin/vim', '--resume', sid], 34819);                   // claude 가 아닌 프로그램 — 아님
  fs.rmSync(path.join(proc, '12'), { recursive: true });
  assert.equal(board.termHolder(sid, proc), null);
});

test('AI 연결 — 로그인 뒤 «Login expired» 로 멈춘 방이 있으면 끊김, 오래된 것은 아님', () => {
  const room = (t) => ({ status: { loginGone: true }, lastActivity: t });
  const v = board.aiView([room(now - 60e3)], now);
  assert.equal(v.expired, true); assert.equal(v.loggedIn, false); assert.equal(v.stopped, 1);
  const old = board.aiView([room(now - 13 * 3600e3)], now);
  assert.ok(!old || !old.expired);
  // 열쇠 파일이 그 방보다 나중이면(다시 로그인함) 끊김 아님
  fs.mkdirSync(path.join(sb.home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(sb.home, '.claude', '.credentials.json'), '{}');
  const after = board.aiView([room(now - 60e3)], now);
  assert.ok(!after || !after.expired);
});

test('상황판에서 AI 다시 로그인 — 주소 받기 · 다른 주소 코드 · 틀린 코드 · 맞는 코드', async () => {
  const s = await board.aiLoginStart('claudeai');
  assert.equal(s.ok, true); assert.match(s.url, /state=STATE123/);
  const other = await board.aiLoginCode('GOOD#OTHER');
  assert.equal(other.code, 'OTHER_LINK');          // 창은 열린 채
  const bad = await board.aiLoginCode('BAD#STATE123');
  assert.equal(bad.ok, false); assert.equal(bad.code, 'BAD_CODE');
  const s2 = await board.aiLoginStart('claudeai');
  assert.equal(s2.ok, true);
  const good = await board.aiLoginCode('GOOD#STATE123');
  assert.equal(good.ok, true);
  assert.equal(board.authStatus().loggedIn, true);
  const closed = await board.aiLoginCode('GOOD#STATE123');
  assert.equal(closed.code, 'NOT_STARTED');
  board.aiLoginStop();
});

test('로그인 만료 문구 — Claude Code 가 쓰는 말들', () => {
  for (const t of ['Login expired · Please run /login', 'OAuth token has expired', 'Invalid API key · Please run /login', 'Not logged in'])
    assert.ok(board.LOGIN_GONE_RE.test(t), t);
  assert.ok(!board.LOGIN_GONE_RE.test('✅ 완료 — 로그인 화면 고침'));
});

// Claude Code 업데이트로 명령이 바뀌면 — 점검이 실패를 잡고, 기록·알림을 남김 (판매 전 조건 ③)
test('Claude Code 점검 — 그대로면 통과 · 명령이 없어지면 실패로 잡고 알림', async () => {
  const ok = await board.claudeContract();
  assert.equal(ok.version, '9.9.9'); assert.equal(ok.ok, true, JSON.stringify(ok.checks.filter((c) => !c.ok)));
  process.env.FAKE_HELP = 'old';
  try {
    const r = await board.claudeCheckRun('test');
    assert.equal(r.ok, false);
    assert.ok(r.fails.some((f) => /--bg/.test(f.detail)), JSON.stringify(r.fails));
    assert.equal(board.loadState().claudeCheck.ok, false);
    const n = JSON.parse(fs.readFileSync(path.join(sb.dir, 'log', 'notify.json'), 'utf8')).notices;
    assert.ok(n.some((x) => /9\.9\.9/.test(x.title)), '알림 한 건');
  } finally { delete process.env.FAKE_HELP; }
  const back = await board.claudeCheckRun('test');
  assert.equal(back.ok, true); assert.equal(back.okVersion, '9.9.9');
});

test('방 목록 — id 없는 터미널 창 줄: 점검 통과 · 방 목록에 sessionId 로 보임 · 둘 다 없는 줄은 건너뜀', async () => {
  const cwd = path.join(sb.root, 'proj');
  process.env.FAKE_AGENTS = JSON.stringify([
    { kind: 'interactive', sessionId: 'aaaa0001-0000-0000-0000-000000000000', cwd, startedAt: Date.now() },
    { kind: 'interactive', cwd },
  ]);
  try {
    board.resetAgentsCache();
    const c = await board.claudeContract();
    assert.equal(c.ok, true, JSON.stringify(c.checks.filter((x) => !x.ok)));
    board.resetAgentsCache();
    const b = await board.buildBoard();
    const t = b.rooms.filter((r) => r.kind === 'interactive');
    assert.equal(t.length, 1); assert.equal(t[0].id, null); assert.equal(t[0].sessionId, 'aaaa0001-0000-0000-0000-000000000000'); assert.equal(t[0].attach, null);
    process.env.FAKE_AGENTS = JSON.stringify([{ kind: 'background', sessionId: 'bbbb0001-0000-0000-0000-000000000000', cwd, name: 'x', state: 'done', startedAt: 1 }]);
    const c2 = await board.claudeContract();
    assert.ok(c2.checks.some((x) => !x.ok && /background\.id/.test(x.detail)), '작업방 줄에 id 가 없으면 잡음');
  } finally { delete process.env.FAKE_AGENTS; board.resetAgentsCache(); }
});

test('원본 폴더 작업이 none 이 아니고 커밋 안 한 변경이 있으면 일 넣을 때 경고', async () => {
  const { execFileSync } = require('child_process');
  const dir = path.join(sb.root, 'wtproj'); fs.mkdirSync(path.join(dir, '.claude'), { recursive: true });
  execFileSync('git', ['init', '-q', dir]);
  const proj = { key: 'wt', dir };
  fs.writeFileSync(path.join(sb.home, '.claude', 'settings.json'), JSON.stringify({ worktree: { bgIsolation: 'none' } }));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  assert.equal(await board.worktreeWarn(proj), '');   // none — 원본에서 일함
  fs.writeFileSync(path.join(sb.home, '.claude', 'settings.json'), JSON.stringify({ permissions: { defaultMode: 'auto' } }));
  assert.match(await board.worktreeWarn(proj), /커밋 안 한 변경 1개/);   // 비어 있음 = worktree
  fs.writeFileSync(path.join(dir, '.claude', 'settings.local.json'), JSON.stringify({ worktree: { bgIsolation: 'none' } }));
  assert.equal(board.bgIsolationOf(dir), 'none');   // 솔루션 설정이 우선
  assert.equal(await board.worktreeWarn(proj), '');
  fs.rmSync(path.join(sb.home, '.claude', 'settings.json'));
});

test('보고 뒤 마무리 검사(Stop 훅)에 막혀 덧붙인 말 — 앞 보고(✅)를 이 방의 보고로', () => {
  const cwd = path.join(sb.root, 'hookproj'), sid = 'bead0001-0000-0000-0000-000000000000';
  const file = board.transcriptPath(cwd, sid);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const L = (o) => JSON.stringify(o);
  const ts = (m) => new Date(now - m * 60e3).toISOString();
  fs.writeFileSync(file, [
    L({ type: 'user', timestamp: ts(10), message: { role: 'user', content: '일 해 줘' } }),
    L({ type: 'assistant', timestamp: ts(5), message: { role: 'assistant', content: [{ type: 'text', text: '✅ 완료 — 고쳤어요' }] } }),
    L({ type: 'user', isMeta: true, timestamp: ts(4), message: { role: 'user', content: 'Stop hook feedback: [fable-gate] 정지' } }),
    L({ type: 'assistant', timestamp: ts(3), message: { role: 'assistant', content: [{ type: 'text', text: 'This stop is not caused by this work.' }] } })
  ].join('\n') + '\n');
  const t = board.readTranscript(file);
  assert.match(t.lastReport, /^✅ 완료/);
  assert.match(t.afterHook, /This stop/);
  const j = board.judge(bg({ state: 'blocked' }), t, now);
  assert.equal(j.code, 'done'); assert.ok(j.stopNote);
  // 사람 말이 끼면 지난 차례 보고 — 쓰지 않음
  fs.appendFileSync(file, L({ type: 'user', timestamp: ts(2), message: { role: 'user', content: '다시 해 줘' } }) + '\n'
    + L({ type: 'assistant', timestamp: ts(1), message: { role: 'assistant', content: [{ type: 'text', text: '하는 중' }] } }) + '\n');
  const t2 = board.readTranscript(file);
  assert.equal(t2.lastReport, '하는 중');
  assert.equal(board.judge(bg({ state: 'blocked' }), t2, now).resolve.auto, false, '까닭 모르는 보고 없이 멈춤 — 👉 __OWNER__');
});

test('🕓 기다림 — 이름은 무엇을 · resolve 는 언제·누가 · 앞날짜는 그날까지', () => {
  const t0 = Date.parse('2026-11-01T03:00:00Z');
  const d = board.laterStatus('🕓 나중에 — 11-09 새 기능 출시: 11-02~11-08 시험을 지나야', t0);
  assert.equal(d.until, 20261109); assert.match(d.label, /11-09/); assert.equal(d.resolve.auto, true);
  assert.equal(board.laterStatus('🕓 나중에 — 운영 배포 뒤 확인', t0).wait, 'deploy');
  assert.equal(board.laterStatus('🕓 나중에 — __OWNER__ 가 키를 보내 주시면', t0).resolve.auto, false);
  assert.equal(board.laterStatus('🕓 나중에 — 태블릿 종이 확인(할 일 카드 «태블릿에 … 확인하기»)이 «✓ 좋아요» 가 되면', t0).wait, 'owner', '카드 기다림은 __OWNER__ 행동');
  assert.equal(board.laterStatus('🕓 나중에 — 10-20 에 했던 것 다시 볼 때', t0).until, undefined, '지난 날짜는 무시');
  assert.equal(board.laterUntil('버전 1.2.3 · 07:00', t0), null);
  assert.equal(board.laterUntil('11월 5일 이후', t0), 20261105);
});

test('🕓 기다림 — 시각까지 적었으면 그 시각까지 (자정에 일찍 깨우지 않음)', () => {
  const now = Date.parse('2026-12-24T16:00:06Z'), Z = (x) => Date.parse(x), at = (t, n = now) => (board.laterUntilAt(t, n) || {}).ms || null;   // 시험 상황판 시간대 = 서울
  const nine = Z('2026-12-25T00:00:00Z');
  for (const t of ['12-25 00:00 UTC(한국 09:00)에 하루 한도가 열리기를', '12-25 09:00(한국) 뒤', '2026-12-25T00:00:00Z 뒤', '2026-12-25T09:00:00+09:00 뒤', '12월 25일 오전 9시에', '12-25 09시 이후', '12/25 09:00 (UTC 00:00)', '한국 시각 12-25 09:00', '12-25 09:00 설정한 시간대', '12-25 09:00-10:00 사이', '12-25 09:00 UTC+9'])
    assert.equal(at(t), nine, t);
  const d27 = Z('2026-12-26T00:00:00Z'), n907 = Z('2026-12-27T00:07:00Z');
  for (const t of ['한도가 풀리면 내일(12-27) 한국 시간 오전 9시 7분에 이어서 해요', '12-27에 09:07 KST', '12-27 (일요일) 09:07 KST', '12-27(일)에 09:07 KST', '내일(12-27 일요일) 오전 9시 7분', '내일(12월 27일)에는 오전 9시 7분에', '(2026-12-27) 00:07 UTC'])
    assert.equal(at(t, d27), n907, t);
  for (const t of ['12-27에 3시간 걸리는 검사', '12-27에 방 2개가 끝나면 09:07 에 시작한 것 확인', '내일(12-27) 점검 뒤 09:07 기록 보기', '12-27까지 09:07 판'])
    assert.equal(at(t, d27), Z('2026-12-26T15:00:00Z'), '다른 일의 시각은 안 읽음: ' + t);
  assert.equal(at('12-25 오후 2시 30분'), Z('2026-12-25T05:30:00Z'));
  assert.equal(at('12-25 00:30 에 시작한 검사'), null, '지난 시각은 무시');
  assert.equal(at('12-26 출시 점검'), Z('2026-12-25T15:00:00Z'), '시각이 없으면 그날 0시');
  assert.equal(at('01-02 점검', Z('2026-12-30T00:00:00Z')), Z('2027-01-01T15:00:00Z'), '해를 넘김');
  const rep = '🕓 나중에 — 12-25 00:00 UTC(한국 09:00)에 개발서버 AI 하루 한도가 새로 열리기를 기다립니다. 남은 화면 검사는 지금 돌고 있습니다.';
  const prog = '🕓 진행 중 — 다시 돌리는 화면 검사와, 하루 한도가 새로 열리는 12-25 00:00 UTC(한국 09:00)를 기다립니다.';
  const repAt = Z('2026-12-24T14:57:00Z'), sid = 'cafe0088-0000-0000-0000-000000000000';
  for (const text of [rep, prog]) {
    const tr = { lastReport: text, lastReportAt: repAt, lastText: text };
    const room = (n) => ({ kind: 'background', id: sid.slice(0, 8), sessionId: sid, project: 'demo', name: '🧪 묶음 검증', lastReport: text, lastReportAt: repAt,
      status: text === rep ? board.laterStatus(text, n) : board.judge({ kind: 'background', state: 'done' }, tr, n) });
    const st = () => ({ queue: [], parked: {}, completed: {}, userStopped: {}, handover: {}, fableWait: {}, laterResume: {} });
    assert.match(room(now).status.label, /12-25 09:00/, text);
    assert.equal(board.verifyRoomState(st(), room(now)), 'wait', '때가 안 됨 — 멈춤 아님');
    const s1 = st(); board.queueLaterRooms([room(now)], s1, now); assert.equal(s1.queue.length, 0, '일찍 안 깨움');
    const due = nine + 1000;
    assert.equal(board.verifyRoomState(st(), room(due)), 'stuck', '때가 됨');
    assert.equal(board.verifyStuckAct(st(), { wakes: [repAt - 9e6, repAt - 6e6] }, room(due), due), 'wake', '이미 두 번 깨웠어도 때가 되면 한 번 더 — 새 검증으로 버리지 않음');
    assert.equal(board.verifyStuckAct(st(), { wakes: [repAt - 9e6, due] }, room(due), due + 3600e3), 'renew', '깨웠는데도 그대로면 전처럼 새 검증');
    const s2 = st(); s2.laterResume[sid] = { repAt: repAt - 1, times: [repAt - 60e3], wait: 'other' };
    board.queueLaterRooms([room(due)], s2, due); assert.equal(s2.queue.length, 1, '때가 되면 바로 넣음');
  }
});

test('묵은 멈춤 정리 — 뒤 점검이 끝난 점검 방 · 쌍둥이 방이 이어 간 허락 창 방 · 보통 «■ 중지» 는 그대로', () => {
  const st = { parked: {}, completed: {}, queue: [], stopInfo: { s2: { by: 'aside', at: new Date(now - 3600e3).toISOString() } } };
  const R = (o) => Object.assign({ kind: 'background', alive: false, project: 'demo', cwd: '/nowhere' }, o);
  const rooms = [
    R({ id: 's1', sessionId: 's1', name: '정기 점검 10/28 00:00', startedAt: now - 5 * 864e5, status: { code: 'stopped' } }),
    R({ id: 'n1', sessionId: 'n1', name: '정기 점검 10/29 00:00', startedAt: now - 4 * 864e5, status: { code: 'done' } }),
    R({ id: 's2', sessionId: 's2', name: '관리자 메뉴', startedAt: now - 2 * 3600e3, status: { code: 'stopped' } }),
    R({ id: 't2', sessionId: 't2', name: '관리자  메뉴', startedAt: now - 3000e3, status: { code: 'done' } }),
    R({ id: 's3', sessionId: 's3', name: '보통 일', startedAt: now - 3600e3, status: { code: 'stopped' } }),
    R({ id: 's4', sessionId: 's4', name: '정기 점검 11/01 00:00', startedAt: now - 3600e3, status: { code: 'stopped' } })
  ];
  const out = board.retireStops(rooms, st, now).map((x) => x.r.id).sort();
  assert.deepEqual(out, ['s1', 's2']);
  assert.equal(board.gateKind('아침 점검 10/01'), '정기 점검');
});

test('문제없이 끝난 점검·배포 방 정리 — ✅ 이고 남은 카드 없는 정해진 일 방만', () => {
  const st = { parked: {}, completed: {}, queue: [{ resumeSessionId: 'q1' }], asks: { x: { sessionId: 'c1' } } };
  const R = (o) => Object.assign({ kind: 'background', alive: false, project: 'demo', cwd: '/nowhere', status: { code: 'done' }, lastReport: '✅ 완료 — 끝' }, o);
  const rooms = [
    R({ id: 'a1', sessionId: 'a1', name: '정기 점검 11/03 00:00' }),
    R({ id: 'a2', sessionId: 'a2', name: '할 일 점검: 3장' }),
    R({ id: 'a3', sessionId: 'a3', name: '답: WorkApp 정기 점검 — 배포는 뺌(확인 안 된 일 9개)' }),
    R({ id: 'a4', sessionId: 'a4', name: '답: ShopApp 운영 배포가 밀림 — 1일째' }),
    R({ id: 'c1', sessionId: 'c1', name: '답: ShopApp 정기 점검 — 배포는 뺌(35개)' }),
    R({ id: 'w1', sessionId: 'w1', name: '정기 점검 11/02 00:00', lastReport: '⏸ 답 필요 — 배포할까요?' }),
    R({ id: 'q1', sessionId: 'q1', name: '할 일 점검: 1장' }),   // 답이 줄 서 있음
    R({ id: 'o1', sessionId: 'o1', name: '레스토랑 오너 발주 승인 탭 검토' }),
    R({ id: 'b1', sessionId: 'b1', name: '정기 점검 11/04 00:00', alive: true, idle: false }),
    R({ id: 'l1', sessionId: 'l1', name: '할 일 점검: 2장', status: { code: 'later' } })
  ];
  const out = board.retireStops(rooms, st, now).map((x) => x.r.id).sort();
  assert.deepEqual(out, ['a1', 'a2', 'a3', 'a4']);
});

test('배포 준비 방 — 일시정지를 쥔 동안은 치우지 않음 · 앞말 붙은 ✅ 도 ✅', () => {
  const R = (o) => Object.assign({ kind: 'background', alive: false, project: 'demo', cwd: '/nowhere', status: { code: 'done' }, lastReport: '✅ 배포 준비 끝' }, o);
  const st = { parked: {}, completed: {}, queue: [], asks: {}, paused: { demo: { gate: 'deploy', gateRoom: 'p1', runnerPending: true } } };
  const rooms = [R({ id: 'p1', sessionId: 'p1', name: '배포 준비' }), R({ id: 'p2', sessionId: 'p2', name: '배포 준비' })];
  assert.deepEqual(board.retireStops(rooms, st, now).map((x) => x.r.id), ['p2']);
  assert.equal(board.reportOk('✅ 배포 준비 끝'), true);
  assert.equal(board.reportOk('이제 보고만 남았습니다.\n\n✅ 배포 준비 끝'), true);
  assert.equal(board.reportOk('⏸ 답 필요\n✅ 준비는 끝'), false);
  assert.equal(board.reportOk('배포 준비 끝'), false);
  assert.equal(board.reportOk(''), false);
});

test('받을 알림 — 정하지 않았으면 «내가 할 것만»(끝남 끔) · 그래서 일·방마다 «알림 기본» 고르기가 보임', () => {
  const k = board.notifyKinds();   // 시험 상자 config 에는 notifyKinds 가 없다(새로 설치한 서버와 같음)
  assert.deepEqual(k, { ask: true, waiting: true, blocked: true, done: false });
  assert.equal(Object.values(k).every(Boolean), false);   // notifyAll 아님
  assert.equal(board.notifyWanted('done', 'r1', k, {}), false);
  assert.equal(board.notifyWanted('done', 'r1', k, { r1: 'all' }), true);   // 이 일만 «끝나면 알리기»
  assert.equal(board.notifyWanted('ask', 'r1', k, { r1: 'off' }), true);
  assert.equal(board.notifyWanted('blocked', 'r1', { ...k, blocked: false }, { r1: 'all' }), false);   // «끝나면 알리기» 는 끝남만 더함
});

test('휴대폰 알림 받는 곳 — 마지막 기기를 휴대폰 회사가 버리면(410) «받는 곳 없음» 과 그때를 남김 · 다시 받으면 지움 (2026-12-07)', async () => {
  const pushFile = path.join(sb.dir, 'log', 'push.json');
  fs.mkdirSync(path.dirname(pushFile), { recursive: true });
  const b = (n) => Buffer.alloc(n, 7).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const crypto = require('crypto'); const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const p256dh = e.getPublicKey().toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  fs.writeFileSync(pushFile, JSON.stringify({ subs: [{ endpoint: 'https://push.example.invalid/x1', keys: { p256dh, auth: b(16) }, device: 'iPhone', at: '2026-10-01T00:00:00Z' }] }));
  assert.equal(board.notifyReach().none, false);
  assert.equal(board.notifyReach().devices, 1);
  const f0 = global.fetch;
  global.fetch = async () => ({ ok: false, status: 410, text: async () => '' });
  try { await board.sendPushAll({ id: 1, kind: 'done', title: 't', body: '' }); } finally { global.fetch = f0; }
  const r = board.notifyReach();
  assert.equal(r.devices, 0);
  assert.equal(r.none, true);
  assert.equal(r.gone.device, 'iPhone');
  assert.ok(Date.parse(r.gone.at) > 0);
  const saved = JSON.parse(fs.readFileSync(path.join(sb.dir, 'log', 'notify.json'), 'utf8'));
  assert.equal(saved.pushGone.device, 'iPhone');   // 다시 켜도 남음
  board.notifyState().pushGone = null;
});

test('끝남 카드 — 만들기 · 같은 방은 하나 · 다시 일하거나 완료 처리하면 빠짐 · 카드만 닫기', () => {
  const st = { asks: {}, completed: {} };
  const r = { id: 'abcd1234', sessionId: 's-1', name: '알림 시험 방', project: 'server', status: { code: 'done' },
    lastReport: '✅ 완료 — 시험을 마쳤어요\n\n### 확인할 곳\n- http://localhost:8800 — 카드', links: [{ url: 'http://localhost:8800', text: '카드' }] };
  const aid = board.doneWatchMake(st, r);
  const a = st.asks[aid];
  assert.equal(a.kind, 'seen'); assert.equal(a.watch, true); assert.equal(a.room, 'abcd1234');
  assert.match(a.title, /알림 시험 방/); assert.match(a.question, /시험을 마쳤어요/); assert.equal(a.links.length, 1);
  const aid2 = board.doneWatchMake(st, r);
  assert.equal(Object.keys(st.asks).length, 1); assert.ok(st.asks[aid2]);
  assert.equal(board.doneWatchKeep(st, st.asks[aid2], [r]), true);
  assert.equal(board.doneWatchKeep(st, st.asks[aid2], []), true);   // 목록에 안 보여도 남김
  assert.equal(board.doneWatchKeep(st, st.asks[aid2], [{ ...r, status: { code: 'working' } }]), false);
  assert.equal(board.doneWatchKeep({ ...st, completed: { 's-1': {} } }, st.asks[aid2], [r]), false);
  const ok = board.seenAnswer(st, aid2, 'ok');
  assert.equal(ok.ok, true); assert.equal(Object.keys(st.asks).length, 0);
});

test('끝남 카드 — AI 테스트 중엔 목록에서 빠짐 · 문제면 결과 달고 다시 올라옴(알림) · 다 통과(AI 봤어요)면 카드 빠짐', () => {
  const base = () => board.loadState();
  const r = { kind: 'background', id: 'abcd5678', sessionId: 's-ai', name: 'AI 시험 방', project: 'server', status: { code: 'done' }, lastReport: '✅ 완료 — 끝\n- http://localhost:8800 — 카드', links: [] };
  const chk = { kind: 'background', id: 'cc001122', sessionId: 's-chk', name: '🤖 AI 테스트: AI 시험 방', project: 'server', status: { code: 'working' }, lastReport: '' };
  const ids = (st, rooms) => board.collectAsks([], rooms, st).filter((a) => a.watch).map((a) => a.room);
  for (const kind of ['problem', 'pass']) {
    const st = base(); st.asks = {}; st.completed = {}; st.queue = []; st.reviewed = {};
    const aid = board.doneWatchMake(st, r);
    const at = new Date(Date.now() - 60000).toISOString();
    st.browseJobs = { 's-ai': { kind: 'check', qid: 'q1', project: 'server', at, n: 1 } };
    st.qStarted = { q1: { id: 'cc001122', at } };
    assert.deepEqual(ids(st, [r, chk]), []);                       // 테스트 중 — 목록에서 빠짐
    assert.ok(st.asks[aid].aiHold);
    assert.deepEqual(ids(st, [r, { ...chk, status: { code: 'waiting' } }]), []);   // 확인 방이 묻는 중 — 아직 빠짐
    st.browseJobs['s-ai'].result = kind === 'pass' ? { pass: 1, problem: 0, unseen: 0, of: 1, at: new Date().toISOString(), auto: true } : { pass: 0, problem: 1, unseen: 0, of: 1, at: new Date().toISOString() };
    if (kind === 'pass') st.reviewed['s-ai'] = { ai: true, at: new Date().toISOString() };
    const done = { ...chk, status: { code: 'done' }, lastReport: '✅ 완료' };
    if (kind === 'pass') { assert.deepEqual(ids(st, [r, done]), []); assert.equal(st.asks[aid], undefined); }
    else {
      assert.deepEqual(ids(st, [r, done]), ['abcd5678']);
      assert.equal(st.asks[aid].aiBack.problem, 1); assert.equal(st.asks[aid].aiNotify, true); assert.equal(st.asks[aid].aiHold, undefined);
    }
  }
});

test('끝남 카드 — 이 차례 보고 전문(본 보고 + 덧붙인 보고) · 링크는 본 보고에서도', () => {
  const cwd = '/tmp/donewatch-proj', sid = 'dw-sess-1';
  const file = board.transcriptPath(cwd, sid);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const L = (o) => JSON.stringify(o);
  const msg = (type, text, extra) => L(Object.assign({ type, timestamp: '2026-12-08T03:17:00Z', message: { role: type, content: [{ type: 'text', text }] } }, extra || {}));
  fs.writeFileSync(file, [
    msg('assistant', '✅ 완료 — 옛 차례 보고'),
    msg('user', '리퍼럴 같은 처리로 바꿔 줘'),
    msg('assistant', '중간 설명 — 빌드 기다림'),
    msg('user', '<task-notification>done</task-notification>'),
    msg('assistant', '✅ 완료 — 리퍼럴: 같은 처리로 바꿨어요.\n\n**왜?** 설명\n\n### 확인할 곳\n- https://dev.workapp.kr/admin/referral — 할인 확인'),
    msg('user', 'Stop hook feedback:\n게이트', { isMeta: true }),
    msg('assistant', '✅ 완료 — Fable 확인 장치가 한 번 더 알렸지만 대상 아님'),
  ].join('\n') + '\n');
  const reps = board.turnReports(file);
  assert.equal(reps.length, 2);
  assert.match(reps[0].text, /같은 처리로 바꿨어요/);
  const st = { asks: {}, completed: {} };
  const r = { id: 'dddd1234', sessionId: sid, cwd, name: '리퍼럴', project: 'server', status: { code: 'done' }, lastReport: reps[1].text, links: [] };
  const a = st.asks[board.doneWatchMake(st, r)];
  assert.match(a.question, /같은 처리로 바꿨어요/);
  assert.doesNotMatch(a.question, /Fable 확인 장치/);
  assert.match(a.report, /왜\?/); assert.match(a.report, /덧붙임: ✅ 완료 — Fable 확인 장치/);   // 덧붙인 보고는 첫 줄만
  assert.doesNotMatch(a.report, /옛 차례/);
  assert.equal(a.links.length, 1); assert.match(a.links[0].url, /dev\.workapp\.kr/);
  assert.match(a.recommend, /«👀 봤어요»/); assert.doesNotMatch(a.recommend, /검수/); assert.match(a.recommend, /완료 처리/); assert.match(a.recommend, /덧붙여 말하기/);
  assert.equal(a.fillV, 5);
  assert.ok(a.summary && Array.isArray(a.summary.items));
});

test('끝남 카드 요약 — 번호 제목·«제목 — 첫 줄»·최종 확인 필요·주의 줄 · 확인할 곳·첫 줄·들여 쓴 세부는 빠짐', () => {
  const rep = ['✅ 완료 — 두 건 고쳤어요', '[최종 확인 필요] 화면이 바뀌었습니다.', '', '**1. 입력 멈춤**', '- 원인은 두 가지였습니다.', '  - 세부 설명', '',
    '**정리**', '- 기본은 알림 끔이에요. 뒷말', '- ⚠️ 운영 로그는 못 봤습니다.', '', '### 확인할 곳', '- https://dev.workapp.kr/a — 봄'].join('\n');
  const s = board.reportSummary(rep);
  assert.deepEqual(s.items, ['1. 입력 멈춤', '정리 — 기본은 알림 끔이에요.']);
  assert.deepEqual(s.marks, ['[최종 확인 필요] 화면이 바뀌었습니다.']);
  assert.equal(s.warns.length, 1); assert.match(s.warns[0], /운영 로그/);
  const flat = board.reportSummary('✅ 완료 — 끝\n하나입니다.\n둘입니다.\n- 셋\n- 넷\n- 다섯');
  assert.equal(flat.items.length, 4); assert.equal(flat.items[0], '하나입니다.');
  assert.deepEqual(board.reportSummary('✅ 완료 — 한 줄뿐').items, []);
});

test('최종 보고 고르기 — 확인할 곳 있는 ✅ 의 마지막 · 없으면 가장 긴 ✅ · ✅ 없으면 마지막', () => {
  const R = (t) => ({ text: t });
  const longOld = '✅ 완료 — 옛 보고 ' + 'x'.repeat(600);
  const fixed = '✅ 완료 — 고친 보고\n### 확인할 곳\n- https://dev.workapp.kr/a — 봄';
  assert.equal(board.finalReport([R(longOld), R(fixed)]), fixed);
  assert.equal(board.finalReport([R('✅ 완료 — 본 보고 길게 ' + 'y'.repeat(100)), R('✅ 완료 — 짧은 덧붙임')]).slice(0, 14), '✅ 완료 — 본 보고 길게');
  assert.equal(board.finalReport([R('⏸ 답 필요 — 물음'), R('❌ 막힘 — 끝')]), '❌ 막힘 — 끝');
  const explain = '✅ 완료 — Fable 대상 아님 설명 ' + 'z'.repeat(800);
  assert.equal(board.finalReport([R(fixed), R(explain)]), fixed);
  assert.equal(board.finalReport([]), '');
});

test('직접 할 일이 남은 방 — ✅ 여도 «직접 할 일 진행중» · 6시간 깨우기·끝남 카드에서 빠짐 · 카드가 빠지면 다시 끝남', () => {
  const todo = { aid: 'todoabc', kind: 'todo', project: 'workapp', room: 'eeee1234', sessionId: 'tw-1', title: '애플 개발자 사이트에 위젯 앱 ID 등록하기' };
  const st = { asks: { todoabc: todo }, completed: {}, queue: [], userStopped: {}, parked: {}, laterResume: {} };
  const mk = (code, extra) => ({ kind: 'background', id: 'eeee1234', sessionId: 'tw-1', name: 'iOS 위젯', project: 'workapp', status: Object.assign({ code, label: '끝남' }, extra || {}) });
  const r = mk('done');
  board.applyTodoWait([r], st);
  assert.equal(r.status.code, 'later'); assert.equal(r.status.wait, 'todo');
  assert.equal(r.status.label, '직접 할 일 진행중');
  assert.deepEqual(r.status.todoWait.map((x) => x.tid), ['todoabc']);
  assert.equal(r.status.resolve.auto, false);
  // 6시간 다시 확인으로 깨우지 않음
  assert.equal(board.queueLaterRooms([r], st, Date.now()), false); assert.equal(st.queue.length, 0);
  // 끝남 카드는 빠짐
  const a = { aid: 'd1', kind: 'seen', watch: true, room: 'eeee1234', sessionId: 'tw-1' };
  assert.equal(board.doneWatchKeep(st, a, [r]), false);
  // 🕓 로 «직접 할 일 … 기다림» 이라 쓴 방도 같게
  const l = mk('later', board.laterStatus('🕓 나중에 — 직접 할 일 «애플 위젯 앱 ID» 기다림'));
  assert.equal(l.status.wait, 'owner');
  board.applyTodoWait([l], st); assert.equal(l.status.wait, 'todo');
  // 다른 방 카드·일하는 중인 방은 그대로
  const other = Object.assign(mk('done'), { id: 'ffff1234', sessionId: 'tw-2' }); board.applyTodoWait([other], st); assert.equal(other.status.code, 'done');
  const busy = Object.assign(mk('done'), { turnOpen: true }); board.applyTodoWait([busy], st); assert.equal(busy.status.code, 'done');
  // 카드가 빠지면(«다 했어요») 다시 끝남
  delete st.asks.todoabc; const r2 = mk('done'); board.applyTodoWait([r2], st); assert.equal(r2.status.code, 'done');
});

test('직접 할 일 — 카드 제목에 배포·Fable·날짜가 있어도 __OWNER__ 할 일 기다림 · 점검·배포 방과 다른 조건 🕓 방은 그대로', () => {
  const ls = board.laterStatus('🕓 나중에 — 직접 할 일 «앱 스토어 배포 인증서 12-15 발급» 기다림');
  assert.equal(ls.wait, 'owner'); assert.equal(ls.until, undefined);
  assert.equal(board.laterStatus('🕓 나중에 — 직접 할 일 «Fable 결제 한도 올리기» 기다림').wait, 'owner');
  const todo = { aid: 'todoq1', kind: 'todo', room: 'aaaa9999', sessionId: 'q-1', title: '심사 서류 내기' };
  const st = { asks: { todoq1: todo } };
  const mk = (name, status) => ({ kind: 'background', id: 'aaaa9999', sessionId: 'q-1', name, project: 'workapp', status });
  const g = mk('정기 점검', { code: 'done', label: '끝남' }); board.applyTodoWait([g], st); assert.equal(g.status.code, 'done');
  const o = mk('일', board.laterStatus('🕓 나중에 — 애플 심사 통과하면 이어서')); board.applyTodoWait([o], st); assert.ok(!o.status.todoWait, '다른 조건을 기다리는 🕓 방은 6시간 확인 그대로');
  const c = mk('일', board.laterStatus('🕓 나중에 — __OWNER__ 님이 «심사 서류 내기» 해 주시면 이어서')); board.applyTodoWait([c], st); assert.ok(c.status.todoWait, '카드 제목을 쓴 🕓 방은 진행중');
});

test('«진행 중 — 답은 필요 없습니다» 는 맨 위에 안 올림 · 진짜 질문은 그대로 (2026-12-24)', () => {
  const real = '⏸ 진행 중 — 답은 필요 없습니다. «묶음 검사» 결과를 기다립니다.\n\n같은 경고가 다시 뜬 것은 …';
  const live = (r, o) => board.judge(bg({ pid: 1 }), tr(Object.assign({ lastReport: r }, o)), now);
  assert.equal(live(real).code, 'working');
  assert.equal(live('⏸ 아직 진행 중 — 커밋까지 끝냈고 Fable 검증을 기다립니다').code, 'working');
  assert.equal(live('🕓 진행 중 — 배포 전 검사가 끝나길 기다림').code, 'working');
  assert.equal(live('⏸ In progress — no answer needed').code, 'working');
  // 꺼졌거나 30분 넘게 조용하면 묻히지 않게 «나중에» — 상황판이 깨워 이어 감(글에 «배포» 가 있어도 배포 기다림 아님)
  for (const s of [board.judge(bg({}), tr({ lastReport: real }), now), live('⏸ 진행 중 — 배포 전 검사', { lastActivity: now - 31 * 60e3 })]) {
    assert.equal(s.code, 'later'); assert.equal(s.wait, 'other'); assert.equal(s.resolve.auto, true);
  }
  // 물을 것이 있으면 그대로 답 기다림
  for (const q of ['⏸ 진행 중 — 하나만 정해 주세요\n\n**그대로 둘까요?**', '⏸ 답 필요 — 값을 알려 주세요', '⏸ 답 필요 — 지금 진행 중인 배포를 멈출지', '⏸ 진행 중이던 배포를 멈출지 정하기', '⏸ 진행 중 — 파일 이름을 알려 주세요', '⏸ 답 필요 — 1번은 답이 필요 없고 2번만']) {
    assert.equal(live(q).code, 'waiting'); assert.equal(board.judge(bg({}), tr({ lastReport: q }), now).code, 'waiting');
  }
  assert.equal(live('🕓 나중에 — 운영 배포 기다림').wait, 'deploy');
});
