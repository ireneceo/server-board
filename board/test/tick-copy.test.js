'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const F = path.join(sb.dir, 'state.json');

/** fn 이 도는 동안 완료 목록이 통째로 복사된 횟수 */
async function copies(fn) {
  const real = global.structuredClone; let n = 0;
  global.structuredClone = (v, o) => { if (v && v.mark0) n++; return real(v, o); };
  try { await fn(); } finally { global.structuredClone = real; }
  return n;
}
const now = Date.now(), H = 3600e3;
const room = (i, o) => Object.assign({ id: ('0000000' + i).slice(-8), sessionId: 's' + i, name: '일 ' + i, kind: 'background', project: 'demo', cwd: sb.dir, startedAt: now - 5 * H + i, alive: false, lastReport: '✅ 끝', status: { code: 'done' } }, o);
const seed = (o) => fs.writeFileSync(F, JSON.stringify(Object.assign({ completed: { mark0: { id: 'x' } }, queue: [], setup: { doneAt: 'z' } }, o)));

test('치울 준비 방이 없으면 방이 몇 개든 완료 목록을 복사하지 않음', async () => {
  seed();
  const rooms = Array.from({ length: 100 }, (_, i) => room(i)).concat(room(200, { name: '배포 준비' }));
  assert.equal(await copies(() => board.prepTidyTick({ rooms }, now)), 0);
});

test('옛 준비 방은 그대로 치워짐 · 이미 완료한 방은 건드리지 않음', async () => {
  seed({ completed: { mark0: { id: 'x' }, s1: { id: 'keep' } } });
  const P = { name: '배포 준비' }, rooms = [room(1, P), room(2, P), room(3, P)];
  const n = await copies(() => board.prepTidyTick({ rooms }, now));
  const c = board.peekState().completed;
  assert.equal(c.s1.id, 'keep'); assert.ok(c.s2 && c.s2.auto); assert.ok(!c.s3);
  assert.equal(n, 1);   // 실제로 치운 방 하나만
});

test('첫 화면은 파일이 그대로면 다시 만들지 않고, 바뀌면 새로 만듦', () => {
  const idx = path.join(sb.dir, 'index.html'), src = fs.readFileSync(idx, 'utf8');
  const a = board.renderIndex(); assert.equal(board.renderIndex(), a);
  fs.writeFileSync(idx, src.replace('</head>', '<!--zz9--></head>'));
  assert.ok(board.renderIndex().includes('<!--zz9-->'));
  fs.writeFileSync(idx, src); assert.equal(board.renderIndex(), a);
});

test('대화 기록 여러 개를 처음 읽을 때 사이사이 다른 요청이 끼어든다 · 이미 읽은 것은 쉬지 않음', async () => {
  const list = Array.from({ length: 20 }, (_, i) => ({ cwd: sb.dir, sessionId: 'w' + i }));
  for (const a of list) { const f = board.transcriptPath(a.cwd, a.sessionId); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify({ type: 'user', message: { role: 'user', content: 'x' } }) + '\n'); }
  const turns = async () => { let n = 0, on = true; const t = () => { if (on) { n++; setImmediate(t); } }; setImmediate(t); await board.warmTranscripts(list); on = false; return n; };
  assert.ok(await turns() >= 19);
  assert.ok(await turns() <= 1);
});
