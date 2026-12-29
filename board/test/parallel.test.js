'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
const { LN } = board;
const dir = path.join(sb.root, 'proj'), home = sb.home;
process.env.MEM_SLOT_DIR = path.join(sb.root, 'slots'); fs.mkdirSync(process.env.MEM_SLOT_DIR, { recursive: true });
process.env.BOARD_TEST_LOAD = '0.2'; process.env.BOARD_TEST_MEM_MB = '9000';
board.CONFIG.laneSeats = 7;   // 시험하는 서버 크기와 상관없이
test.after(() => { for (const k of ['MEM_SLOT_DIR', 'BOARD_TEST_LOAD', 'BOARD_TEST_MEM_MB']) delete process.env[k]; sb.cleanup(); });
for (const f of ['a/one.js', 'a/two.js', 'b/three.js', 'c/four.js']) { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), '1\n'); }
const git = (...a) => execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { encoding: 'utf8' });
git('init', '-q'); git('add', '.'); git('commit', '-qm', 'x');

const now = Date.now(), iso = new Date(now).toISOString();
const proj = { key: 'demo', name: 'Demo', dir };
const room = (id, name) => ({ id, sessionId: id + '-0', project: 'demo', kind: 'background', alive: true, turnOpen: true, idle: false, name: name || '일 ' + id, startedAt: now - 600e3, status: { code: 'working' } });
const item = (qid, touch, sure, extra) => Object.assign({ qid, project: 'demo', title: qid, task: '버튼 고치기', createdAt: iso, check: { verdict: 'needed', at: iso, touch, sure: sure || 'high' } }, extra);
const state = (queue, rooms, n) => ({ queue, paused: {}, parked: {}, parallel: { demo: n || 'auto' }, laneRooms: rooms || {} });
const R = (touch, x) => Object.assign({ guard: true, touch, sure: true }, x);
const pick = async (rooms, st) => { board.setLaneTest({ ok: true }); const r = await board.lanePick({ rooms }, proj, st, now, st.queue); return r ? r.q.qid : null; };

test('방식 — 기본 하나씩 · 사람이 고른 «알아서» 는 그대로 · 옛 개수 1 → 하나씩, 2~4 → 알아서 · 화면 값이 먼저', () => {
  assert.equal(LN.mode(proj, {}), 'one'); assert.equal(LN.mode(proj, { parallel: { demo: 'auto' } }), 'auto');
  for (const [v, m] of [[1, 'one'], [0, 'one'], [2, 'auto'], [4, 'auto'], ['one', 'one'], ['auto', 'auto'], [null, 'one'], [true, 'one'], ['x', 'one']]) assert.equal(LN.mode({ ...proj, parallel: v }, {}), m, String(v));
  assert.equal(LN.mode({ ...proj, parallel: 2 }, { parallel: { demo: 1 } }), 'one');
  assert.equal(LN.mode({ ...proj, parallel: 1 }, { parallel: { demo: 'auto' } }), 'auto');
  assert.equal(board.laneBlock({ rooms: [room('r1')] }, proj, { ...state([], {}, 'one') }, now), 'off');
});

test('서버 자리 — 코어·메모리로 · laneSeats 가 먼저', () => {
  assert.deepEqual([[7894, 4], [4096, 2], [2000, 2], [16000, 8]].map(([m, c]) => LN.seats({}, m, c)), [7, 4, 0, 12]);
  assert.equal(LN.seats({ laneSeats: 3 }, 16000, 8), 3);
  assert.deepEqual([2000, 4096, 5399, 5400, 7894].map((m) => LN.buildFits({}, m)), [false, false, false, true, true], '빌드 하나가 설 메모리가 있어야');
  assert.equal(LN.buildFits({ laneSeats: 2 }, 4096), true);
});

test('크기만큼 자리가 있어야 — 가벼운 일은 여럿, 큰 일은 적게 · 다른 솔루션이 쓰는 자리도 셈', async () => {
  const sz = (n) => ({ check: { verdict: 'needed', at: iso, touch: ['b/three.js'], sure: 'high', size: n } });
  const other = (id) => ({ ...room(id), project: 'x' });
  const L = { r1: R(['a/one.js'], { size: 2 }), o1: { size: 3 } };   // 7 자리 중 5 씀
  const rooms = [room('r1'), other('o1')];
  assert.equal(board.laneUsed(rooms, state([], L), now), 5);
  assert.equal(board.laneUsed([room('zz')], state([], {}), now), 2, '모르는 방은 보통');
  assert.equal(await pick(rooms, state([item('q1', 0, 0, sz(3))], L)), null);
  assert.equal(await pick(rooms, state([item('q1', 0, 0, sz(2))], L)), 'q1');
  assert.equal(await pick(rooms, state([item('q1', 0, 0, sz(1))], L)), 'q1');
  assert.equal(await pick(rooms, state([item('big', 0, 0, sz(3)), item('q2', ['c/four.js'])], L)), 'q2', '큰 일이 안 들어가면 뒤의 가벼운 일');
  assert.equal(await pick(rooms, state([item('big', 0, 0, sz(3)), item('q2', ['b/three.js'])], L)), null, '밀린 일의 파일은 못 가져감');
  assert.equal(board.laneBlock({ rooms: [other('o1'), other('o2'), other('o3')] }, proj, state([], { o1: { size: 3 }, o2: { size: 3 }, o3: { size: 3 } }), now), 'free', '첫 방은 자리와 상관없이');
});

test('굶김 — 3번 밀리거나 30분이면 자리를 비움', async () => {
  const L = { r1: R(['a/one.js'], { size: 2 }), o1: { size: 3 } }, rooms = [room('r1'), { ...room('o1'), project: 'x' }];
  const big = (x) => item('big', ['b/three.js'], 'high', Object.assign({ check: { verdict: 'needed', at: iso, touch: ['b/three.js'], sure: 'high', size: 3 } }, x));
  const go = (x) => pick(rooms, state([big(x), item('q2', ['c/four.js'])], L));
  assert.equal(await go({ laneSkips: 2, laneWaitAt: iso }), 'q2');
  assert.equal(await go({ laneSkips: 3, laneWaitAt: iso }), null);
  assert.equal(await go({ laneWaitAt: new Date(now - 31 * 60e3).toISOString() }), null);
  board.saveState(Object.assign(board.loadState(), state([big()], L)));
  await pick(rooms, board.loadState()); assert.ok(board.loadState().queue[0].laneWaitAt);
  board.laneSkipped(['big']); assert.equal(board.loadState().queue[0].laneSkips, 1);
});

test('검증 표시가 하나인 솔루션 — 묶어서 따로를 켜야 같이 · 바로 검증 대상은 혼자', async () => {
  const L = { r1: R(['a/one.js']) }, rooms = [room('r1')], st = (v) => ({ ...state([item('q1', ['b/three.js'])], L), verifySplit: v ? { demo: v } : {} });
  board.setLaneTest({ ok: true });
  fs.mkdirSync(path.join(dir, '.claude'), { recursive: true }); fs.writeFileSync(path.join(dir, '.claude', '.fable-gate.json'), '{}');
  assert.match(String(board.laneBlock({ rooms }, proj, st(), now)), /묶어서 따로/);
  assert.match(board.laneView(proj, rooms, st(), now).fixed, /묶어서 따로/);
  assert.equal(await pick(rooms, st()), null);
  assert.equal(await pick(rooms, st({ on: true })), 'q1');
  assert.equal(await pick(rooms, st({ on: false, until: 'x' })), null);
  assert.equal(LN.sharedGate({ ...proj, sharedGate: false }), false);
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'scripts', 'verify-split.json'), JSON.stringify({ paths: ['a', 'b'], nowPaths: ['^b/'], fastNote: 'x', batch: 'y' }));
  assert.equal(await pick(rooms, st({ on: true })), null, 'b/ 는 바로 검증 대상');
  fs.rmSync(path.join(dir, 'scripts'), { recursive: true }); fs.rmSync(path.join(dir, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(dir, '.claude')); fs.writeFileSync(path.join(dir, '.claude', 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: 'x/verify-gate.sh' }] }] } }));
  assert.equal(LN.sharedGate(proj), true); fs.rmSync(path.join(dir, '.claude'), { recursive: true });
  assert.equal(LN.sharedGate(proj), false);
});

test('선검사 크기 — 1~3 만 읽고 글 길이 어림보다 먼저', () => {
  assert.equal(board.parseCheck('{"verdict":"needed","size":3}').size, 3);
  assert.equal(board.parseCheck('{"verdict":"needed","size":7}').size, undefined);
  assert.equal(board.taskSize(proj, { qid: 'z', task: '설계 '.repeat(400), check: { size: 1 } }), 1);
});

test('파일이 다르면 같이 · 같은 파일·그 폴더면 건너뛰고 다음 일', async () => {
  const L = { r1: R(['a/one.js']) };
  assert.equal(await pick([room('r1')], state([item('q1', ['b/three.js'])], L)), 'q1');
  assert.equal(await pick([room('r1')], state([item('q1', ['a/one.js']), item('q2', ['b/three.js'])], L)), 'q2');
  assert.equal(await pick([room('r1')], state([item('q1', ['a'])], L)), null);
});

test('먼저 온 겹친 일의 파일은 뒤의 일이 못 가져감', async () => {
  const st = state([item('q1', ['a/one.js', 'b/three.js']), item('q2', ['b/three.js']), item('q3', ['c/four.js'])], { r1: R(['a/one.js']) });
  assert.equal(await pick([room('r1')], st), 'q3');
});

test('어느 파일인지 모르면 둘째 방까지만', async () => {
  const L = { r1: R(['a/one.js']), r2: R(['a/two.js'], { size: 1 }) };
  assert.equal(await pick([room('r1')], state([item('q1', [], 'low')], L)), 'q1');
  assert.equal(await pick([room('r1'), room('r2')], state([item('q1', [], 'low')], L)), null);
  assert.equal(await pick([room('r1'), room('r2')], state([item('q1', ['b/three.js'])], L)), 'q1');
  assert.equal(await pick([room('r1'), room('r2')], state([item('q1', ['b/three.js'])], { ...L, r2: R([], { sure: false }) })), null);
});

test('도는 방이 실제로 고치고 커밋 안 한 파일도 봄(어림이 틀려도)', async () => {
  fs.mkdirSync(path.join(sb.dir, 'log', 'collab'), { recursive: true });
  fs.writeFileSync(path.join(sb.dir, 'log', 'collab', 'ledger.json'), JSON.stringify({ [path.join(dir, 'b/three.js')]: [{ room: 'r1', root: 'r1', at: now / 1000 }] }));
  const st = state([item('q1', ['b/three.js'])], { r1: R(['a/one.js']) });
  assert.equal(await pick([room('r1')], st), 'q1', '커밋돼 있으면 상관없음');
  fs.appendFileSync(path.join(dir, 'b/three.js'), '2\n');
  assert.equal(await pick([room('r1')], st), null);
  git('checkout', '-q', '.');
});

test('혼자 할 일 — 차례가 오면 새 방을 더 안 엶 · 도는 동안도 안 엶', async () => {
  const L = { r1: R(['a/one.js']) };
  for (const x of [{ check: { verdict: 'needed', at: iso, touch: ['b/three.js'], sure: 'high', solo: true } }, { task: '주문 스키마 변경', check: undefined, front: true }, { gate: 'check' }, { program: 'p' }, { ref: 'verify:1' }, { fableFid: 'f' }, { task: '/개발완료' }, { direct: {} }])
    assert.equal(await pick([room('r1')], state([item('q1', ['b/three.js'], 'high', x), item('q2', ['c/four.js'])], L)), null, JSON.stringify(x).slice(0, 40));
  assert.equal(await pick([room('r1')], state([item('q2', ['c/four.js'])], { r1: R(['a/one.js'], { solo: true }) })), null);
  assert.equal(await pick([room('r1', '/배포')], state([item('q2', ['c/four.js'])], L)), null);
});

test('낱말만 나온 일은 혼자 일이 아님 — 실제 대기열 글', async () => {
  for (const t of ['고객으로 로그인했는데 받은청구서에 금액이 안 보여', '검색로봇의 접근 권한 확인', 'fable이 체크해봐 메뉴 순서', '결제 버튼 색', 'Fable 독립 검증 → 커밋 순서로', '운영서버에서 본 화면이 이상해', '배포한 뒤에 로고가 깨져 ' + '가'.repeat(4000)]) {
    assert.equal(LN.soloItem({ task: t }), false, t.slice(0, 30));
    assert.equal(await pick([room('r1')], state([item('q1', ['b/three.js'], 'high', { task: t })], { r1: R(['a/one.js']) })), 'q1', t.slice(0, 30));
  }
  for (const t of ['DB 마이그레이션 만들기', '운영 DB 를 수정해', '주문 테이블 스키마 변경']) assert.equal(LN.soloItem({ task: t }), true, t);
  assert.equal(LN.soloItem({ task: '마이그레이션 화면 문구', check: { solo: false } }), false, '선검사 답이 먼저');
});

test('이어서 할 방 — 그 방이 일하는 중이면 건너뜀 · 쉬면 파일을 보고 엶', async () => {
  const back = { qid: 'u1', project: 'demo', task: '로그인 말고 색만', resumeSessionId: 'r2-0', createdAt: iso };
  const idle = { ...room('r2'), turnOpen: false, idle: true };
  assert.equal(await pick([room('r1'), idle], state([back], { r1: R(['a/one.js']), r2: R(['b/three.js']) })), 'u1');
  assert.equal(await pick([room('r1'), idle], state([back], { r1: R(['a/one.js']), r2: R(['a/one.js']) })), null);
  assert.equal(await pick([room('r1'), room('r2')], state([back, item('q9', ['c/four.js'])], { r1: R(['a/one.js']), r2: R(['b/three.js']) })), 'q9');
});

test('못 여는 까닭 — 수·메모리·부하·빌드·장치 없는 방·장치 고장', () => {
  const b = (rooms, L, n) => String(board.laneBlock({ rooms }, proj, state([], L, n), now));
  const L = { r1: R([]), r2: R([]) };
  board.setLaneTest({ ok: true });
  assert.equal(b([], {}), 'free'); assert.equal(b([room('r1')], L), 'null');
  assert.match(b([room('r1')], {}), /장치 없이/);
  assert.match(b([room('r1'), room('r2')], { r1: R([], { size: 3 }), r2: R([], { size: 3 }), }) + b([{ ...room('o1'), project: 'x' }, room('r1'), room('r2')], { r1: R([], { size: 3 }), r2: R([], { size: 3 }), o1: { size: 1 } }), /^null.*다 참\(0\/7\)/);
  process.env.BOARD_TEST_MEM_MB = '1700'; assert.match(b([room('r1')], L), /남은 메모리/); process.env.BOARD_TEST_MEM_MB = '9000';
  process.env.BOARD_TEST_LOAD = '99'; assert.match(b([room('r1')], L), /부하/); process.env.BOARD_TEST_LOAD = '0.2';
  const f = path.join(process.env.MEM_SLOT_DIR, '1.1'); fs.writeFileSync(f, `run x-build 3000 ${Math.floor(now / 1000)} 0 - 1\n`);
  assert.match(b([room('r1')], L), /빌드 중/); fs.unlinkSync(f);
  board.setLaneTest({ ok: false, why: 'git' }); assert.match(b([room('r1')], L), /장치/);
  board.setLaneTest({ ok: null }); assert.match(b([room('r1')], L), /확인하는 중/);
  board.setLaneTest({ ok: true });
});

test('메모리 바닥 — 전체의 40%(1.5~3.9GB) · 설정이 먼저', () => {
  assert.deepEqual([2000, 7894, 32000].map((m) => LN.floorMb({}, m)), [1500, 3158, 3900]);
  assert.equal(LN.floorMb({ parallelFloorMb: 2500 }, 32000), 2500);
});

test('선검사 — 켠 솔루션만 파일을 묻고, 답을 읽음', () => {
  const base = { commits: [], done: [], notes: [], live: [], queued: [] };
  assert.doesNotMatch(board.checkPrompt(proj, item('q'), base), /touch/);
  const p = board.checkPrompt(proj, item('q'), { ...base, lane: { hot: ['a/one.js'], dirs: ['a', 'b'] } });
  assert.match(p, /"touch":\["<path>"\]/); assert.match(p, /자주 바뀌는 파일 \(1\)\n- a\/one\.js/);
  const c = board.parseCheck('{"verdict":"needed","evidence":"x","repeat":0,"touch":["a/one.js",3],"sure":"high","solo":true}');
  assert.equal(c.solo, true);
  assert.deepEqual([c.touch, c.sure], [['a/one.js'], 'high']);
  assert.deepEqual(LN.touchOf(proj, { task: 'a/two.js 와 /etc/passwd.txt · ../x/y.js', check: { touch: ['없는/파일.js', './b/three.js'], sure: 'high' } }, '/x').paths.sort(), ['a/two.js', 'b/three.js']);
});

test('방마다 훅 붙이기 — 켠 솔루션만 · 전역에 있으면 안 붙임 · 이어서 할 때도 다시', async () => {
  const last = () => JSON.parse(fs.readFileSync(process.env.FAKE_BG_LOG, 'utf8').trim().split('\n').pop());
  fs.mkdirSync(path.join(sb.root, 'kit', 'bin'), { recursive: true });
  for (const n of ['collab-guard', 'mem-slot-guard']) fs.writeFileSync(path.join(sb.root, 'kit', 'bin', n), '');
  const set = (n) => { const s = board.loadState(); s.parallel = { demo: n }; board.saveState(s); };
  set('one'); await board.runClaude(['--bg', '-n', 'x', 't'], dir); assert.deepEqual(last(), ['--bg', '-n', 'x', 't']);
  set('auto');
  // 알아서여도 실제로 한 방씩인 서버(장치 확인 전·실패)엔 안 붙임 — 약속 글과 같은 조건 · 전에 붙었던 방은 표시를 지움
  for (const ok of [null, false]) {
    board.setLaneTest({ ok }); { const s = board.loadState(); s.laneRooms = { deadbeef: { guard: true } }; board.saveState(s); }
    await board.runClaude(['--bg', '--resume', 'sid', 't'], dir); assert.deepEqual(last(), ['--bg', '--resume', 'sid', 't']);
    assert.equal(board.loadState().laneRooms.deadbeef.guard, false);
  }
  board.setLaneTest({ ok: true });
  for (const a of [['--bg', '-n', 'x', 't'], ['--bg', '--resume', 'sid', 't']]) {
    await board.runClaude(a, dir); const l = last();
    assert.equal(l[1], '--settings'); assert.deepEqual(l.slice(3), a.slice(1));
    const h = JSON.parse(l[2]).hooks; assert.equal(h.PreToolUse.length, 3); assert.match(JSON.stringify(h), /kit\/bin\/collab-guard/);
  }
  assert.equal(board.loadState().laneRooms.deadbeef.guard, true);
  fs.writeFileSync(path.join(sb.root, 'collab-guard.json'), '{"mode":"on"}');
  fs.writeFileSync(path.join(home, '.claude', 'settings.json'), JSON.stringify({ hooks: { PreToolUse: [{ hooks: [{ command: '/x/collab-guard' }, { command: '/x/mem-slot-guard' }] }] } }));
  await board.runClaude(['--bg', '-n', 'x', 't'], dir); assert.deepEqual(last(), ['--bg', '-n', 'x', 't']);
  fs.unlinkSync(path.join(home, '.claude', 'settings.json')); set('one');
});

test('서로 막힘 — 15분 안에 3번이면 짝을 짚음 · 나중에 시작한 방을 세우고 대기열 앞으로', async () => {
  const ev = (room, by, min, x) => JSON.stringify(Object.assign({ room, file: path.join(dir, 'a/one.js'), tool: 'Edit', mode: 'on', at: new Date(now - min * 60e3).toISOString(), hits: [{ kind: 'ga', room: by }] }, x));
  const three = [ev('r2', 'r1', 1), ev('r2', 'r1', 2), ev('r2', 'r1', 3)].join('\n');
  assert.equal(LN.blocked(three, now).length, 1);
  assert.equal(LN.blocked([ev('r2', 'r1', 1), ev('r2', 'r1', 2), ev('r2', 'r1', 30)].join('\n'), now).length, 0);
  assert.equal(LN.blocked(three.replace(/"on"/g, '"log"'), now).length, 0);
  fs.writeFileSync(path.join(sb.dir, 'log', 'collab', 'events.jsonl'), three + '\n');
  board.saveState(Object.assign(board.loadState(), state([item('q1', ['b/three.js'])], { r1: R(['a/one.js']), r2: R([]) })));
  const rooms = [{ ...room('r1'), startedAt: now - 900e3, cwd: dir }, { ...room('r2'), cwd: dir }];
  assert.equal(await board.laneWatchTick({ rooms }, [proj], now), true);
  const s = board.loadState();
  assert.equal(s.queue[0].resumeSessionId, 'r2-0'); assert.equal(s.queue[1].qid, 'q1');
  assert.deepEqual(s.laneRooms.r2.touch, ['a/one.js']);
  assert.equal(await pick([rooms[0], { ...rooms[1], turnOpen: false, idle: true }], s), 'q1', '그 방은 r1 이 끝날 때까지 기다림');
  assert.equal(await board.laneWatchTick({ rooms }, [proj], now), false, '20분 안엔 다시 안 세움');
});

test('queueTick — 도는 방 옆에서 자리만큼 묶어 시작 · 밀린 큰 일은 한 번 셈', async () => {
  const id = 'cccc0001', far = new Date(Date.now()).toISOString(), ck = (size, t) => ({ verdict: 'needed', at: far, touch: [t], sure: 'high', size });
  process.env.FAKE_AGENTS = JSON.stringify([{ id, kind: 'background', sessionId: id + '-0000-0000-0000-000000000000', cwd: dir, name: '도는 일', status: 'busy', pid: process.pid, startedAt: Date.now() }]);
  fs.mkdirSync(path.join(sb.root, 'kit', 'bin'), { recursive: true }); for (const n of ['collab-guard', 'mem-slot-guard']) fs.writeFileSync(path.join(sb.root, 'kit', 'bin', n), '');
  const pj = path.join(home, 'dev-server', 'projects.json'), old = fs.readFileSync(pj, 'utf8'); fs.writeFileSync(pj, JSON.stringify([{ key: 'demo', name: 'Demo', dir, batch: 3 }]));
  board.CONFIG.laneSeats = 4;
  try {
    const q = (qid, size, t) => ({ qid, project: 'demo', title: qid, task: '버튼 ' + qid, createdAt: far, check: ck(size, t) });
    board.saveState(Object.assign(board.loadState(), state([q('big', 3, 'c/four.js'), q('s1', 1, 'a/two.js'), q('s2', 1, 'b/three.js'), q('s3', 1, 'a/one.js')], { [id]: R(['x/y.js'], { size: 2 }) }), { queue: [q('s1', 1, 'a/two.js'), q('s2', 1, 'b/three.js'), q('s3', 1, 'a/one.js'), Object.assign(q('big', 3, 'c/four.js'), { front: true })] }));
    board.resetAgentsCache(); board.setLaneTest({ ok: true }); board.setJustWoke('demo', null);
    await board.queueTick();
    const s = board.loadState();
    assert.deepEqual(s.queue.map((x) => x.qid).sort(), ['big', 's3'], '남은 여유 2 — 가벼운 일 둘만');
    assert.equal(s.queue.find((x) => x.qid === 'big').laneSkips, 1);
    assert.equal(s.laneRooms.deadbeef.size, 2);
  } finally { delete process.env.FAKE_AGENTS; board.resetAgentsCache(); board.CONFIG.laneSeats = 7; fs.writeFileSync(pj, old); fs.rmSync(path.join(sb.root, 'kit'), { recursive: true }); }
});

test('자체 점검 — 실제 장치로 막히는지', { skip: !LN.script(path.join(__dirname, '..', '..'), 'collab-guard') }, async () => {
  assert.deepEqual(await LN.selfTest(path.join(__dirname, '..', '..'), require('child_process').execFile), { ok: true });
});
