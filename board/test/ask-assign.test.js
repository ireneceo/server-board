// 질문 담당 — 최종 컨펌자가 질문 하나를 팀원에게 맡김 · 맡긴 팀원만 그 질문에 답·돌려주기 · 명령·act·상황판 카드는 못 맡김
//
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const http = require('http');
const path = require('path');
const { loadBoard } = require('./sandbox');

const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-assign-'));
const { board, sb } = loadBoard({
  projects: [
    { key: 'demo', name: 'Demo', dir: path.join(tmpRoot, 'proj'), stateFile: 'session-state.md' },
    { key: 'other', name: 'Other', dir: path.join(tmpRoot, 'proj2'), stateFile: 'session-state.md' },
  ],
  config: { team: { memberAnswers: 'none', members: [
    { user: 'mem', name: '팀원', role: 'member', projects: ['demo'] },
    { user: 'mem2', name: '둘째', role: 'member', projects: ['demo'] },
    { user: 'vw', name: '보기', role: 'viewer', projects: ['demo'] },
    { user: 'out', name: '남솔', role: 'member', projects: ['other'] },
  ] } },
});
test.after(() => { sb.cleanup(); fs.rmSync(tmpRoot, { recursive: true, force: true }); });
const who = (id) => Object.assign(board.personOf(id), { via: 'tunnel' });
const now = () => new Date().toISOString();

function seed() {
  const st = board.loadState();
  st.asks = {
    aska: { aid: 'aska', kind: 'ask', room: 'aaaa1111', project: 'demo', title: '버튼 문구 A/B 중 고르기', question: '어느 쪽?', options: ['A', 'B'], terminal: [], createdAt: now() },
    askact: { aid: 'askact', kind: 'ask', act: true, room: 'bbbb2222', project: 'demo', title: '관리자 화면 설정하기', steps: ['1'], terminal: [], createdAt: now() },
    askcmd: { aid: 'askcmd', kind: 'ask', room: 'cccc3333', project: 'demo', title: '명령 붙여 넣기', terminal: ['! ls'], createdAt: now() },
    asknoroom: { aid: 'asknoroom', kind: 'ask', project: 'demo', title: '방 없는 질문', terminal: [], createdAt: now() },
    todoa: { aid: 'todoa', kind: 'todo', project: 'demo', title: '외부 화면 할 일', steps: ['x'], terminal: [], links: [], then: 'y', createdAt: now() },
  };
  st.askAssign = {}; st.todoAssign = {}; st.queue = []; board.saveState(st);
}

test('맡길 수 있는 질문 · 담당이 빠지면 최종 컨펌자로', () => {
  seed();
  const st = board.loadState();
  assert.equal(board.askAssignOk(st.asks.aska), true);
  for (const k of ['askact', 'askcmd', 'asknoroom', 'todoa']) assert.equal(board.askAssignOk(st.asks[k]), false, k + ' 는 못 맡김');
  assert.equal(board.askAssignOk({ ...st.asks.aska, terminalHint: true }), false, '터미널 일');
  assert.equal(board.askAssignOk({ ...st.asks.aska, kind: 'seen' }), false, '상황판 확인 카드');
  assert.equal(board.askAssignOk({ ...st.asks.aska, roomName: '/배포 workapp' }), false, '배포 방 질문 (Fable 완료 검증 ②)');
  assert.equal(board.askAssignOk({ ...st.asks.aska, roomName: '/개발완료' }), false, '개발완료 방 질문');
  assert.equal(board.askAssignOk({ ...st.asks.aska, expiresAt: now() }), false, '«지금 배포할까요?» 같은 만료 카드');
  st.askAssign = { aska: { user: 'mem', by: '주인', at: 'x' }, askact: { user: 'mem' } };
  assert.equal(board.askAssignee(st, st.asks.aska).user, 'mem');
  assert.equal(board.askAssignee(st, st.asks.askact), null, 'act 는 맡겨져 있어도 주인 것');
  for (const u of ['vw', 'gone', 'out']) { st.askAssign.aska = { user: u }; assert.equal(board.askAssignee(st, st.asks.aska), null, u + ' → 주인'); }
});

test('권한표 — 답함·돌려주기는 맡은 팀원만 · 맡기기는 최종 컨펌자만 · AI 못 함', async () => {
  seed();
  const st = board.loadState(); st.askAssign = { aska: { user: 'mem', by: '주인', at: 'x' } }; board.saveState(st);
  const P = async (id, url, body) => { const r = await board.permit(id === 'owner' ? { role: 'owner', user: 'o', projects: ['*'] } : who(id), url, body); return r ? r[0] : 200; };
  assert.equal(await P('mem', '/api/asks/answered', { aid: 'aska' }), 200, '맡은 팀원 — 설정 «답하는 방: 없음» 이어도');
  assert.equal(await P('mem2', '/api/asks/answered', { aid: 'aska' }), 403, '안 맡은 팀원');
  assert.equal(await P('mem', '/api/asks/giveback', { aid: 'aska' }), 200);
  assert.equal(await P('mem2', '/api/asks/giveback', { aid: 'aska' }), 403);
  assert.equal(await P('vw', '/api/asks/giveback', { aid: 'aska' }), 403);
  assert.equal(await P('mem', '/api/asks/assign', { aid: 'aska', user: 'mem' }), 403, '팀원은 맡기기 못 함');
  const ag = await board.permit({ role: 'agent', user: 'agent', projects: ['*'] }, '/api/asks/assign', { aid: 'aska', user: 'mem' });
  assert.equal(ag && ag[0], 403, 'AI 방은 맡기기 못 함');
  assert.equal(board.askAssignedRoom(who('mem'), 'aaaa1111').aid, 'aska', '맡긴 질문의 방 → 답하기 허용');
  assert.equal(board.askAssignedRoom(who('mem2'), 'aaaa1111'), null);
  assert.equal(board.askAssignedRoom(who('mem'), 'bbbb2222'), null);
});

test('팀원 응답 — 질문 «내 것» 표시 · 명령은 계속 가림', () => {
  seed();
  const out = { asks: [
    { aid: 'aska', kind: 'ask', room: 'aaaa1111', project: 'demo', title: 'A', terminal: [], assignee: { user: 'mem', name: '팀원' }, assignable: true },
    { aid: 'askb', kind: 'ask', room: 'dddd4444', project: 'demo', title: 'B', terminal: ['! x'], assignable: false },
  ], rooms: [], projects: [{ key: 'demo' }], paused: {} };
  const m = board.scopeBoard(out, who('mem'));
  assert.equal(m.asks.find((x) => x.aid === 'aska').mine, true);
  assert.equal(m.asks.find((x) => x.aid === 'askb').mine, false, '설정 «없음» + 안 맡김');
  assert.deepEqual(m.asks.find((x) => x.aid === 'askb').terminal, []);
  const m2 = board.scopeBoard(out, who('mem2'));
  assert.equal(m2.asks.find((x) => x.aid === 'aska').mine, false, '다른 팀원에게 맡긴 질문');
});

let port;
const tok = {};
function call(as, url, body) {
  return new Promise((ok, no) => {
    const headers = { 'x-test-sock': 'tunnel', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' };
    if (as === 'owner') headers['x-test-sock'] = 'terminal'; else headers.cookie = 'sb_sess_8800=' + encodeURIComponent(tok[as]);
    const r = http.request({ host: '127.0.0.1', port, path: url, method: body ? 'POST' : 'GET', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.on('error', no); if (body) r.write(JSON.stringify(body)); r.end();
  });
}

test('맡기기 → 돌려주기 → 다시 맡기기 → 답하면 담당도 빠짐 · 못 맡기는 것 400', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  port = board.server.address().port;
  for (const u of ['mem', 'mem2']) tok[u] = board.auth.createSession(u, 'tunnel', true);
  try {
    seed();
    let [c] = await call('owner', '/api/asks/assign', { aid: 'askact', user: 'mem' }); assert.equal(c, 400, 'act');
    [c] = await call('owner', '/api/asks/assign', { aid: 'askcmd', user: 'mem' }); assert.equal(c, 400, '명령');
    [c] = await call('owner', '/api/asks/assign', { aid: 'aska', user: 'out' }); assert.equal(c, 400, '안 맡은 솔루션 팀원');
    [c] = await call('owner', '/api/asks/assign', { aid: 'todoa', user: 'mem' }); assert.equal(c, 404, '직접 할 일은 따로 길');
    [c] = await call('owner', '/api/asks/assign', { aid: 'aska', user: 'mem' }); assert.equal(c, 200);
    assert.equal(board.loadState().askAssign.aska.user, 'mem');
    [c] = await call('mem2', '/api/asks/giveback', { aid: 'aska' }); assert.equal(c, 403);
    [c] = await call('mem', '/api/asks/giveback', { aid: 'aska' }); assert.equal(c, 200);
    assert.equal(board.loadState().askAssign.aska, undefined);
    [c] = await call('owner', '/api/asks/assign', { aid: 'aska', user: 'mem' }); assert.equal(c, 200);
    [c] = await call('mem', '/api/asks/answered', { aid: 'aska' }); assert.equal(c, 200);
    const st = board.loadState();
    assert.equal(st.asks.aska, undefined); assert.equal(st.askAssign.aska, undefined, '답하면 담당 기록도 정리');
    assert.equal(board.askAssignedRoom(who('mem'), 'aaaa1111'), null, '답한 뒤엔 그 방 답하기 권한도 끝');
  } finally { await new Promise((r) => board.server.close(r)); }
});
