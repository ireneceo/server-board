// 💬 상의 — 답 속 일 상자 밑 «▶ 일 시키기»
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const dir = path.join(require('os').tmpdir(), 'cg-x');
const { board, sb } = loadBoard({ projects: [{ key: 'demo', name: 'Demo', dir, stateFile: 's.md' }, { key: 'workapp', name: 'WorkApp', dir, stateFile: 's.md' }] });
test.after(() => sb.cleanup());

const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (name) => { const i = h.indexOf('  function ' + name + '('); assert.ok(i > 0, name); return h.slice(i, h.indexOf('\n  }\n', i) + 5); };
const ui = new Function('last', 'cs', cut('csFmt') + cut('csGiveTo') + cut('csKey') + 'return { csFmt, csGiveTo, csKey };')({ projects: [{ key: 'demo' }, { key: 'workapp' }] }, { project: 'demo' });

test('상자 머리 — 받을 솔루션을 읽고, 명령 상자엔 버튼 없음', () => {
  assert.match(ui.csFmt('넘길 일\n```일 workapp\n고쳐 <b>\n```\n끝'), /data-tag="일 workapp"><pre>고쳐 &lt;b&gt;<\/pre>/);
  assert.equal(ui.csGiveTo('일 workapp', ''), 'workapp');
  assert.equal(ui.csGiveTo('task workapp', ''), 'workapp');
  assert.equal(ui.csGiveTo('일', ''), 'demo', '키가 없으면 이 창 솔루션');
  assert.equal(ui.csGiveTo('일 nowhere', ''), null, '모르는 솔루션이면 엉뚱한 곳에 안 보냄');
  assert.equal(ui.csGiveTo('bash', '«일 시키기»'), null);
  assert.equal(ui.csGiveTo('', '명령이에요'), null);
  assert.equal(ui.csGiveTo('', '«일 시키기» 에 넣을 글'), 'demo', '옛 대화 상자');
  assert.ok(!/data-tag="[^"]*"[^>]*on/.test(ui.csFmt('```x" onclick="y\nz\n```')), '머리 글로 속성을 못 끼움');
});

test('번호 — 같은 글·같은 곳은 같고 서버가 받는 모양', () => {
  const k = ui.csKey('일 하나', 'demo');
  assert.match(k, /^[\w-]{6,40}$/);
  assert.equal(k, ui.csKey('일 하나', 'demo'));
  assert.notEqual(k, ui.csKey('일 하나', 'workapp'));
  assert.notEqual(k, ui.csKey('일 둘', 'demo'));
});

test('안내 글 — 상자 모양·솔루션 키·Fable 은 일로', () => {
  const p = board.consultPrompt({ key: 'demo', name: 'Demo', dir: sb.root }, '주인');
  assert.ok(p.includes('```일 demo\n') && p.includes('demo=Demo') && p.includes('Fable'));
});

test('팀원 — 맡지 않은 솔루션으로는 못 넘김', async () => {
  board.consults.set('ctest1', { cid: 'ctest1', project: 'demo', user: 'lua' });
  const lua = { role: 'member', user: 'lua', name: '루아', projects: ['demo'] }, u = '/api/consult/ctest1/task';
  assert.equal(await board.permit(lua, u, { summary: 'x' }), null);
  assert.equal(await board.permit(lua, u, { summary: 'x', project: 'demo' }), null);
  assert.equal((await board.permit(lua, u, { summary: 'x', project: 'other' }))[0], 403);
  board.consults.delete('ctest1');
});

test('넘기기 — 고른 솔루션 대기열로, 첨부는 같은 솔루션일 때만, 모르는 곳은 거절', async () => {
  const http = require('http');
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port, got = [], f0 = global.fetch;
  global.fetch = async (u, o) => { got.push(JSON.parse(o.body)); return { status: 200, json: async () => ({ ok: true }) }; };
  const send = (body) => new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port, path: '/api/consult/ctest2/task', method: 'POST', agent: false, headers: { 'x-test-sock': 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
      (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); });
    r.on('error', no); r.end(JSON.stringify(body));
  });
  board.consults.set('ctest2', { cid: 'ctest2', project: 'demo', user: board.OWNER_ID, events: [], clients: new Set(), seq: 0, atts: ['a1'], dir });
  try {
    assert.equal(await send({ summary: '일 하나 해 줘', project: 'workapp', cid: 'csabcdef' }), 200);
    assert.equal(got[0].project, 'workapp'); assert.equal(got[0].atts, undefined); assert.equal(got[0].cid, 'csabcdef'); assert.equal(got[0].queue, true);
    assert.equal(await send({ summary: '일 하나 해 줘' }), 200);
    assert.equal(got[1].project, 'demo'); assert.deepEqual(got[1].atts, ['a1']);
    assert.equal(await send({ summary: '일 하나 해 줘', project: 'nope' }), 400);
    assert.equal(got.length, 2);
  } finally { global.fetch = f0; board.consults.delete('ctest2'); board.server.close(); }
});
