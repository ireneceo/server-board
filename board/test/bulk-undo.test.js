// 한꺼번에 완료 처리 되돌리기 — 묶음(bid)만 진행 목록으로 · «봤어요» 되살림 · 이 묶음이 남긴 배포 전 확인만 되돌림 · 옛 묶음은 기록(log)으로 이어 붙임
//
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());

let port;
function call(url, body) {
  return new Promise((ok) => {
    const headers = { 'x-test-sock': 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' };
    const r = http.request({ host: '127.0.0.1', port, path: url, method: 'POST', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.end(JSON.stringify(body));
  });
}
const sid = (n) => '00000000-0000-0000-0000-00000000000' + n;

test('묶음 되돌리기 · 다른 묶음·하나씩 완료한 방은 그대로', async () => {
  const st = board.loadState();
  const at = '2026-12-16T01:34:30.000Z';
  st.completed = {
    [sid(1)]: { sessionId: sid(1), id: 'aaaa0001', name: '일 1', project: 'demo', confirmedAt: at, bulk: { bid: 'bx1', at }, reviewed: { by: '__OWNER__', at } },
    [sid(2)]: { sessionId: sid(2), id: 'aaaa0002', name: '일 2', project: 'demo', confirmedAt: at, bulk: { bid: 'bx1', at, ck: { prev: null, at: 'T1' } } },
    [sid(3)]: { sessionId: sid(3), id: 'aaaa0003', name: '일 3', project: 'demo', confirmedAt: at, bulk: { bid: 'bx2', at } },
    [sid(4)]: { sessionId: sid(4), id: 'aaaa0004', name: '일 4', project: 'demo', confirmedAt: at },
  };
  st.deployChecked = { [sid(2)]: { by: '__OWNER__', at: 'T1', level: 'final', via: 'room-confirm-all' } };
  board.saveState(st);
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r)); port = board.server.address().port;
  try {
    const [c, j] = await call('/api/completed/undo-bulk', { bid: 'bx1' });
    assert.equal(c, 200, JSON.stringify(j)); assert.equal(j.back.length, 2);
    const s2 = board.loadState();
    assert.deepEqual(Object.keys(s2.completed).sort(), [sid(3), sid(4)]);
    assert.equal(s2.reviewed[sid(1)].by, '__OWNER__');
    assert.equal(s2.deployChecked[sid(2)], undefined);
    const [c2] = await call('/api/completed/undo-bulk', { bid: 'bx1' });
    assert.equal(c2, 404);
    const [c3] = await call('/api/completed/undo-bulk', { bid: '../x' });
    assert.equal(c3, 400);
    // ✕ 닫기 — 그 솔루션 몫만 숨김 표시 · 완료 목록은 그대로
    const s3 = board.loadState(); s3.completed[sid(8)] = { sessionId: sid(8), id: 'aaaa0008', name: '다른 솔루션', project: 'other', confirmedAt: at, bulk: { bid: 'bx2', at } }; board.saveState(s3);
    const [h1, hj] = await call('/api/completed/bulk-hide', { bid: 'bx2', project: 'demo' });
    assert.equal(h1, 200, JSON.stringify(hj)); assert.equal(hj.n, 1);
    const s4 = board.loadState();
    assert.ok(s4.completed[sid(3)].bulk.hidden); assert.equal(s4.completed[sid(8)].bulk.hidden, undefined);
    const [h2] = await call('/api/completed/bulk-hide', { bid: 'bnone' });
    assert.equal(h2, 404);
  } finally { await new Promise((r) => board.server.close(r)); }
});

test('옛 묶음 — 기록의 confirm-bulk 줄로 표지를 붙임(그 뒤 하나씩 완료한 방은 아님)', () => {
  const st = board.loadState();
  const t = new Date(Date.now() - 3600e3), at = t.toISOString();
  st.completed = {
    [sid(5)]: { sessionId: sid(5), id: 'bbbb0005', name: '옛 1', project: 'demo', confirmedAt: new Date(t - 8000).toISOString() },
    [sid(6)]: { sessionId: sid(6), id: 'bbbb0006', name: '나중 하나씩', project: 'demo', confirmedAt: new Date(t.getTime() + 3600e3 / 2).toISOString() },
    [sid(7)]: { sessionId: sid(7), id: 'bbbb0007', name: '묶음 밖', project: 'demo', confirmedAt: at },
  };
  board.saveState(st);
  const logDir = path.join(sb.dir, 'log'); fs.mkdirSync(logDir, { recursive: true });
  fs.appendFileSync(path.join(logDir, at.slice(0, 10) + '.log'), JSON.stringify({ at, action: 'confirm-bulk', project: 'demo', ids: ['bbbb0005', 'bbbb0006'] }) + '\n');
  board.bulkBackfill();
  const s2 = board.loadState();
  assert.ok(s2.completed[sid(5)].bulk && /^L/.test(s2.completed[sid(5)].bulk.bid));
  assert.equal(s2.completed[sid(6)].bulk, undefined);
  assert.equal(s2.completed[sid(7)].bulk, undefined);
});
