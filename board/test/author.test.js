'use strict';
// 작성자 표시 — 대화 말풍선·대기 일·방 넣은 사람
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard();

test('말풍선 머리글로 누가 썼는지 가름', () => {

  const own = board.msgAuthor('그냥 한 말').name;
  assert.ok(own);
  assert.deepEqual(board.msgAuthor('[상황판에서 __OWNER__ 가 맡긴 일]\n- 규칙\n\n[할 일]\n고쳐 줘'), { task: true });
  const m = board.msgAuthor('[상황판에서 __OWNER__ 가 보낸 답]\n[팀원 민지 의 말 — 최종 컨펌자(__OWNER__) 말 아님] 이거 바꿔요');
  assert.equal(m.name, '민지'); assert.equal(m.member, true);
  const t = board.msgAuthor('[상황판에서 __OWNER__ 가 맡긴 일]\n- 규칙\n[이 일: 팀원 민지(디자이너) 제안 · __OWNER__ 승인]\n본문');
  assert.equal(t.name, '민지'); assert.equal(t.task, true);
  assert.equal(board.msgAuthor('[Answer from team member Jo — __OWNER__ assigned').name, 'Jo');
});

test('대기 일 넣은 사람 — 팀원·답·AI 방·주인', () => {
  assert.deepEqual(board.queueAuthor({ by: { role: 'member', user: 'm', name: '민지' }, approvedBy: '__OWNER__' }), { k: 'member', name: '민지', approvedBy: '__OWNER__' });
  assert.deepEqual(board.queueAuthor({ resumeSessionId: 's', byName: '민지' }), { k: 'reply', name: '민지' });
  assert.deepEqual(board.queueAuthor({ origin: { k: 'agent', room: 'abcd1234', roomName: '방' } }), { k: 'agent', room: 'abcd1234', roomName: '방' });
  assert.equal(board.queueAuthor({}), undefined);
  assert.deepEqual(board.queueAuthor({ madeBy: { k: 'board' } }), { k: 'board' });
  assert.deepEqual(board.queueAuthor({ resumeSessionId: 's', madeBy: { k: 'owner', name: '__OWNER__' } }), { k: 'reply', name: '__OWNER__' });
  assert.equal(board.queueAuthor({ resumeSessionId: 's' }), undefined);
});

test('대화 처음 지시에 방 넣은 사람을 채움 — 캐시 글은 그대로', () => {
  const st = board.loadState();
  st.roomOrigin = { aaaa1111: { origin: { k: 'agent', room: 'bbbb2222', roomName: '설계 방' }, at: new Date().toISOString() } };
  st.roomBy = { cccc3333: { user: 'm', name: '민지', at: new Date().toISOString() } };
  board.saveState(st);
  assert.deepEqual(board.roomAuthor(board.loadState(), 'cccc3333'), { k: 'member', name: '민지', approvedBy: undefined });
  const f = path.join(sb.root, 'au.jsonl');
  const u = (t) => JSON.stringify({ type: 'user', timestamp: new Date().toISOString(), message: { role: 'user', content: t } });
  fs.writeFileSync(f, u('[상황판에서 __OWNER__ 가 맡긴 일]\n[할 일]\n하기') + '\n' + u('답이에요') + '\n');
  const raw = board.readMessages(f);
  const out = board.withAuthors(raw, 'aaaa1111');
  assert.equal(out[0].by.k, 'agent'); assert.equal(out[0].by.roomName, '설계 방'); assert.equal(out[0].name, undefined);
  assert.equal(raw[0].by, undefined);   // 캐시 안 건드림
  assert.ok(out[1].name);
  const out2 = board.withAuthors(raw, 'cccc3333');
  assert.equal(out2[0].name, '민지'); assert.equal(out2[0].member, true);
});

test('저장 때 도장 — 요청 밖에서 넣은 새 일은 상황판', () => {
  const st = board.loadState();
  st.queue.push({ qid: 'zz1', project: 'server', task: 't', title: 't', createdAt: new Date().toISOString() });
  board.saveState(st);
  const q = board.loadState().queue.find((x) => x.qid === 'zz1');
  assert.deepEqual(q.madeBy, { k: 'board' });
  assert.deepEqual(board.queueAuthor(q), { k: 'board' });
});
