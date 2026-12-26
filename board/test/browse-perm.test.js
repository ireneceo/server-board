'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({
  projects: undefined,
  config: { team: { members: [
    { user: 'rev', name: '검토', role: 'reviewer', projects: ['demo'] },
    { user: 'mem', name: '팀원', role: 'member', projects: ['demo'] },
    { user: 'vw', name: '보기', role: 'viewer', projects: ['demo'] },
  ] } },
});
test.after(() => sb.cleanup());
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([
  { key: 'demo', name: 'Demo', dir: path.join(sb.root, 'proj'), stateFile: 'session-state.md', devUrl: 'https://dev.demo.test' },
  { key: 'other', name: 'Other', dir: path.join(sb.root, 'proj'), stateFile: 'session-state.md', devUrl: 'https://dev.other.test' },
]));
const who = (id) => Object.assign(board.personOf(id), { via: 'tunnel' });
const owner = { role: 'owner', user: 'owner', name: '__OWNER__', projects: ['*'], via: 'terminal' };
const agent = { role: 'agent', user: 'owner', name: 'AI', projects: ['*'], via: 'agent' };
const team = (memberBrowse) => board.setTeamForTest({ memberBrowse, members: [
  { user: 'rev', name: '검토', role: 'reviewer', projects: ['demo'] },
  { user: 'mem', name: '팀원', role: 'member', projects: ['demo'] },
  { user: 'vw', name: '보기', role: 'viewer', projects: ['demo'] },
] });

test('누가 누를 수 있나 — 표대로', async () => {
  team(false);
  const st = board.loadState(); st.roomBy = { aaaa0001: { user: 'mem' }, aaaa0002: { user: 'rev' } }; board.saveState(st);
  assert.equal(board.browseMay(owner, 'other', 'x'), true);
  assert.equal(board.browseMay(who('rev'), 'demo', 'aaaa0001'), true, '중간 컨펌자 — 맡은 솔루션 남의 일도');
  assert.equal(board.browseMay(who('rev'), 'other', 'aaaa0001'), false, '맡지 않은 솔루션');
  assert.equal(board.browseMay(who('mem'), 'demo', 'aaaa0001'), false, '팀원 — 설정 꺼짐(기본)');
  assert.equal(board.browseMay(who('vw'), 'demo', 'aaaa0001'), false, '보기만');
  assert.equal(board.browseMay(agent, 'demo', 'aaaa0001'), false, '작업방');
  team(true);
  assert.equal(board.browseMay(who('mem'), 'demo', 'aaaa0001'), true, '팀원 — 켜면 자기 일');
  assert.equal(board.browseMay(who('mem'), 'demo', 'aaaa0002'), false, '팀원 — 남의 일 안 됨');
  assert.deepEqual(board.browseCanOf(who('rev')), { projects: ['demo'] });
  assert.deepEqual(board.browseCanOf(who('mem')), { own: true, perDay: 5 });
  assert.deepEqual(board.browseCanOf(who('vw')), {});
  // 길 문지기(permit)
  assert.equal(await board.permit(who('rev'), '/api/browse-check-all', { project: 'demo' }), null, '중간 컨펌자 — 맡은 솔루션 묶음');
  assert.equal((await board.permit(who('rev'), '/api/browse-check-all', {}))[0], 403, '서버 전체는 주인만');
  assert.equal((await board.permit(who('rev'), '/api/browse-check-all', { project: 'other' }))[0], 403);
  assert.equal((await board.permit(who('mem'), '/api/browse-check-all', { project: 'demo' }))[0], 403, '팀원은 묶음 없음');
  for (const u of ['/api/todo-try', '/api/todo-try-all', '/api/mac-jobs', '/api/mac-runner']) assert.equal((await board.permit(who('rev'), u, { project: 'demo' }))[0], 403, u + ' 는 주인만');
  assert.equal((await board.permit(who('vw'), '/api/browse-check', {}))[0], 403, '보기만');
  assert.equal((await board.permit(agent, '/api/browse-check', {}))[0], 403, '작업방');
  team(false);
});

test('결과 줄 — 볼 수 있는 솔루션의 테스트만 · 할 일·내 컴퓨터 크롬은 주인만', () => {
  const out = {
    browse: { s1: { kind: 'check', project: 'demo', tally: { pass: 1, of: 1 } }, s2: { kind: 'check', project: 'other' }, t1: { kind: 'todo', project: 'demo' } },
    browseBulk: { demo: { check: 3, todo: 2 }, other: { check: 1 } }, mac: { jobs: [{ mid: 'm' }] }, rooms: [], asks: [],
  };
  const rv = board.scopeBoard(out, who('rev'));
  assert.deepEqual(Object.keys(rv.browse), ['s1']); assert.deepEqual(rv.browseBulk, { demo: { check: 3 } }); assert.equal(rv.mac, null);
  assert.deepEqual(rv.browseCan, { projects: ['demo'] });
  const vw = board.scopeBoard(out, who('vw'));
  assert.deepEqual(Object.keys(vw.browse), ['s1'], '보기만도 결과 줄은 봄'); assert.deepEqual(vw.browseBulk, {}); assert.deepEqual(vw.browseCan, {});
  // 팀원(설정 켬) — 자기가 넣은 방에만 browseMine (Fable 완료 검증)
  team(true);
  const st = board.loadState(); st.roomBy = { aaaa0001: { user: 'mem' }, aaaa0002: { user: 'rev' } }; board.saveState(st);
  const mm = board.scopeBoard(Object.assign({}, out, { rooms: [{ id: 'aaaa0001', project: 'demo' }, { id: 'aaaa0002', project: 'demo' }], completed: [{ id: 'aaaa0001', project: 'demo' }] }), who('mem'));
  assert.deepEqual(mm.rooms.map((r) => !!r.browseMine), [true, false]); assert.equal(mm.completed[0].browseMine, true);
  assert.equal(board.browseCanOf(who('rev')).own, undefined, '중간 컨펌자엔 browseMine 안 붙임(솔루션 단위)');
  team(false);
  const ow = board.scopeBoard(out, owner);
  assert.equal(Object.keys(ow.browse).length, 3); assert.ok(ow.mac);
});

test('API: 방 하나 테스트 — 중간 컨펌자 맡은 솔루션 200 · 다른 솔루션 403 · 팀원 자기 일 · 하루 5번 · 서버 전체 403', async () => {
  const http = require('http');
  fs.writeFileSync(path.join(sb.root, 'bin', 'browse'), '#!/bin/sh\n', { mode: 0o755 });
  team(true);
  const SID = (n) => 'cccc000' + n + '-0000-0000-0000-000000000000';
  const st = board.loadState(); st.completed = {}; st.queue = []; st.browseJobs = {}; st.browseDay = {};
  const rep = (p) => '✅ 완료\n확인할 곳\n- https://dev.' + p + '.test/a — 목록';
  for (let i = 1; i <= 7; i++) st.completed[SID(i)] = { project: i === 7 ? 'other' : 'demo', sessionId: SID(i), id: SID(i).slice(0, 8), name: 'n' + i, report: rep(i === 7 ? 'other' : 'demo'), confirmedAt: new Date().toISOString() };
  st.roomBy = {}; for (let i = 1; i <= 6; i++) st.roomBy[SID(i).slice(0, 8)] = { user: i === 6 ? 'rev' : 'mem' };
  board.saveState(st);
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const tok = { rev: board.auth.createSession('rev', 'tunnel', true), mem: board.auth.createSession('mem', 'tunnel', true), vw: board.auth.createSession('vw', 'tunnel', true) };
  const call = (as, url, body) => new Promise((ok, no) => {
    const headers = { 'x-test-sock': 'tunnel', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json', cookie: 'sb_sess_8800=' + encodeURIComponent(tok[as]) };
    const r = http.request({ host: '127.0.0.1', port, path: url, method: 'POST', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.on('error', no); r.write(JSON.stringify(body)); r.end();
  });
  const clearQ = () => { const s = board.loadState(); s.queue = []; s.browseJobs = {}; board.saveState(s); };
  try {
    { const s = board.loadState(); s.completed[SID(2)].name = '🤖 AI 자동 테스트 1개'; board.saveState(s); }
    { const x = await call('rev', '/api/browse-check', { sessionId: SID(2) }); assert.equal(x[0], 400, JSON.stringify(x[1])); assert.equal(board.loadState().queue.length, 0); }
    { const s = board.loadState(); s.completed[SID(2)].name = 'n2'; board.saveState(s); }
    let r = await call('rev', '/api/browse-check', { sessionId: SID(1) });
    assert.equal(r[0], 200, JSON.stringify(r[1]));
    clearQ();
    assert.equal((await call('rev', '/api/browse-check', { sessionId: SID(7) }))[0], 403, '맡지 않은 솔루션');
    assert.equal((await call('rev', '/api/browse-check-all', {}))[0], 403, '서버 전체');
    assert.equal((await call('vw', '/api/browse-check', { sessionId: SID(1) }))[0], 403, '보기만');
    assert.equal((await call('mem', '/api/browse-check', { sessionId: SID(6) }))[0], 403, '팀원 — 남의 일');
    for (let i = 1; i <= 5; i++) { r = await call('mem', '/api/browse-check', { sessionId: SID(i) }); assert.equal(r[0], 200, i + ' ' + JSON.stringify(r[1])); clearQ(); }
    r = await call('mem', '/api/browse-check', { sessionId: SID(1) });
    assert.equal(r[0], 429, '하루 5번'); assert.match(r[1].message, /5번/);
    team(false);
    assert.equal((await call('mem', '/api/browse-check', { sessionId: SID(2) }))[0], 403, '설정 끄면 못 누름');
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); team(false); }
});
