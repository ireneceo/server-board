// 알림 기본 — 모든 솔루션 같게 / 솔루션마다 따로 · 방마다 «끝나면 알리기»
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { loadBoard } = require('./sandbox');

const root0 = require('os').tmpdir();
const { board, sb } = loadBoard({ projects: [
  { key: 'demo', name: 'Demo', dir: path.join(root0, 'nk-a'), stateFile: 'session-state.md' },
  { key: 'other', name: 'Other', dir: path.join(root0, 'nk-b'), stateFile: 'session-state.md' },
] });
test.after(() => sb.cleanup());

let port;
test.before(async () => { await new Promise((r) => board.server.listen(0, '127.0.0.1', r)); port = board.server.address().port; });
test.after(() => board.server.close());
function post(url, body) {
  return new Promise((ok, no) => {
    const headers = { 'x-test-sock': 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' };
    const r = http.request({ host: '127.0.0.1', port, path: url, method: 'POST', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.on('error', no); r.end(JSON.stringify(body));
  });
}
const cfg = () => JSON.parse(fs.readFileSync(path.join(sb.dir, 'config.json'), 'utf8'));
const ACT = { ask: true, waiting: true, blocked: true, done: false }, ALL = { ask: true, waiting: true, blocked: true, done: true };

test('처음엔 모든 솔루션 같게 — 솔루션 값 = 전체 값', () => {
  const v = board.notifyView();
  assert.equal(v.each, false);
  assert.deepEqual(v.projects.demo, ACT); assert.deepEqual(v.projects.other, ACT);
});

test('⚙ 에서 한 솔루션만 바꾸면 «솔루션마다 따로» — 다른 솔루션은 그때 전체 값', async () => {
  const [s, j] = await post('/api/notify-kinds', { project: 'demo', kinds: ALL });
  assert.equal(s, 200); assert.equal(j.view.each, true);
  assert.deepEqual(j.view.projects.demo, ALL); assert.deepEqual(j.view.projects.other, ACT);
  assert.equal(cfg().notifyEach, true);
  assert.deepEqual(board.notifyKinds('demo'), ALL); assert.deepEqual(board.notifyKinds('other'), ACT);
  // 알림 거르기도 솔루션마다
  assert.equal(board.notifyWanted('done', 'x', board.notifyKinds('demo'), {}), true);
  assert.equal(board.notifyWanted('done', 'x', board.notifyKinds('other'), {}), false);
  const [s2] = await post('/api/notify-kinds', { project: 'nope', kinds: ALL });
  assert.equal(s2, 400);
});

test('«모든 솔루션 같게» 로 덮어쓰면 솔루션마다 값이 지워지고 하나로', async () => {
  const [, j] = await post('/api/notify-kinds', { each: false });
  assert.equal(j.view.each, false);
  assert.deepEqual(j.view.projects.demo, ACT);
  assert.equal(cfg().notifyEach, undefined); assert.equal(cfg().notifyProjects, undefined);
  // 같게일 때 전체를 바꾸면 모든 솔루션이 같이 바뀜
  const [, j2] = await post('/api/notify-kinds', { kinds: ALL });
  assert.deepEqual(j2.view.projects.demo, ALL); assert.deepEqual(j2.view.projects.other, ALL);
});

test('«솔루션마다 따로» 를 누르면 지금 전체 값으로 채워 시작', async () => {
  await post('/api/notify-kinds', { each: false, kinds: ACT });
  const [, j] = await post('/api/notify-kinds', { each: true });
  assert.equal(j.view.each, true);
  assert.deepEqual(cfg().notifyProjects, { demo: ACT, other: ACT });
});

test('방마다 «끝나면 알리기» — 체크(all)·해제만 · 옛 «끔» 은 받지 않음', async () => {
  const [, a] = await post('/api/rooms/abcd1234/notify', { mode: 'all' });
  assert.equal(a.mode, 'all');
  const [, b] = await post('/api/rooms/abcd1234/notify', { mode: 'off' });
  assert.equal(b.mode, null);
});
