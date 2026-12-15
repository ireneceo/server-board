// 💬 상의 — 사람마다 따로 · 다른 사람 대화는 읽기만
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());

test('상의 칸 이름 — 주인은 솔루션 키 그대로(옛 대화 이어짐), 다른 사람은 솔루션~아이디', () => {
  const O = board.OWNER_ID;
  assert.equal(board.consultSlot('demo', O), 'demo');
  assert.equal(board.consultSlot('demo', 'lua'), 'demo~lua');
  assert.deepEqual(board.consultSlotParse('demo'), { project: 'demo', user: O });
  assert.deepEqual(board.consultSlotParse('demo~lua'), { project: 'demo', user: 'lua' });
  assert.equal(board.consultUser({ role: 'member', user: 'LUA' }), 'lua');
  assert.equal(board.consultUser({ role: 'system' }), O, '상황판 안쪽 부름은 주인 몫');
  assert.equal(board.consultUser(null), O);
});

test('자기 창만 쓰기 · 다른 사람 대화 목록은 맡은 솔루션만', () => {
  const O = board.OWNER_ID;
  const lua = { role: 'member', user: 'lua', name: '루아', projects: ['demo'] }, owner = { role: 'owner', user: O, name: '주인', projects: ['*'] };
  assert.equal(board.consultMine({ user: 'lua' }, lua), true);
  assert.equal(board.consultMine({ user: O }, lua), false, '주인 창에 팀원이 보내지 못함');
  assert.equal(board.consultMine({ user: 'lua' }, owner), false, '주인도 남의 창엔 보내지 못함(보기만)');
  const st = board.loadState();
  st.consults = { demo: { sessionId: 's-owner', at: '2026-12-15T01:00:00Z' }, 'demo~lua': { sessionId: 's-lua', at: '2026-12-15T02:00:00Z', by: '루아' }, 'other~lua': { sessionId: 's-x', at: '2026-12-15T03:00:00Z', by: '루아' } };
  board.saveState(st);
  const forLua = board.consultOthers(lua, (k) => lua.projects.includes(k));
  assert.deepEqual(forLua.map((o) => [o.project, o.user, o.live]), [['demo', O, false]], '루아에겐 주인 demo 대화만(자기 것·안 맡은 솔루션 빠짐)');
  const forOwner = board.consultOthers(owner, () => true);
  assert.deepEqual(forOwner.map((o) => o.project + '~' + o.user), ['other~lua', 'demo~lua'], '주인에겐 루아 대화 둘, 최근 것 먼저');
  assert.equal(forOwner[1].by, '루아');
  const l = board.consultList(lua, (k) => lua.projects.includes(k));
  assert.deepEqual(l.list, [], '켜진 창 목록엔 자기 것만');
  assert.equal(l.others.length, 1);
});

test('보기 — 쉬는 대화는 대화 파일에서, 없으면 빈 목록 · 없는 사람은 404', () => {
  const p = board.consultPeek('demo', 'lua');
  assert.equal(p.ok, true); assert.deepEqual(p.events, []); assert.equal(p.live, false);
  const n = board.consultPeek('demo', 'nobody');
  assert.equal(n.ok, false); assert.equal(n.code, 404);
});
