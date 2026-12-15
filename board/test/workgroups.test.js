// 📊 같은 맥락 일 저절로 묶기 — DEV_FLOW_V2_PLAN.md · Fable 설계 판정 시험 목록
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const WG = require('../workgroups');

const day = 864e5;
const mk = () => ({ queue: [], completed: {}, handover: {}, qStarted: {} });
const q = (qid, extra) => Object.assign({ qid, project: 'pa', task: '일 ' + qid, title: '제목 ' + qid }, extra || {});
const room = (id, code, extra) => Object.assign({ id, sessionId: id + '-s', project: 'pa', name: '방 ' + id, kind: 'background', status: { code } }, extra || {});

test('거름 — 상황판 일·명령·이어서는 빼고, 우선 실행·front 는 묶음', () => {
  assert.equal(WG.groupable(q('a', { priority: true })), true);
  assert.equal(WG.groupable(q('a', { front: true })), true);
  for (const x of [{ gate: 'deploy' }, { program: 'g1' }, { resumeSessionId: 's' }, { todoAsk: true }, { inqFlow: true }, { ref: 'reply:1:x' }, { ref: 'browsecheck:1' }, { ref: 'audit:clean' }, { task: '/개발완료' }, { task: '[상황판 — 개발 계획] …' }, { handoverFrom: 's' }])
    assert.equal(WG.groupable(q('a', x)), false, JSON.stringify(x));
});

test('배정 — new 로 묶음 · 보여 준 후보 밖 번호는 none · 손으로 뺀 일은 다시 안 묶음', () => {
  const st = mk(); st.queue.push(q('a'), q('b'), q('c'));
  const ia = WG.nextItem(st); assert.equal(ia.qid, 'a');
  const g1 = WG.applyAssign(st, ia, WG.parseAssign('{"group":"new","name":"업무 알림"}', []));
  assert.ok(g1);
  const cands = WG.candidates(st, 'pa').map((g) => g.gid);
  assert.ok(cands.includes(g1), '혼자 묶음도 후보 (Fable ⑥)');
  assert.deepEqual(WG.parseAssign('{"group":"wNOPE"}', cands), { group: 'none', bad: 'wNOPE' });
  const ib = WG.nextItem(st); assert.equal(ib.qid, 'b');
  assert.equal(WG.applyAssign(st, ib, WG.parseAssign('{"group":"' + g1 + '"}', cands)), g1);
  assert.equal(st.workGroups[g1].members.length, 2);
  assert.ok(WG.dropMember(st, g1, 'q:b'));
  st.wgSeen = {};   // 다시 보더라도
  assert.equal(WG.applyAssign(st, ib, { group: g1 }), null, '뺀 일은 다시 안 묶음');
  assert.equal(WG.nextItem(st).qid, 'a', 'seen 지운 뒤 — 하지만 a 는 이미 일원이라 applyAssign 이 거름');
  assert.equal(WG.applyAssign(st, { qid: 'a', project: 'pa', title: 't' }, { group: g1 }), null);
});

test('방 시작 순간 방 번호 · qStarted 가 잘려도 이어짐 · 완료면 confirmed', () => {
  const st = mk(); st.queue.push(q('a'), q('b'));
  const g = WG.applyAssign(st, WG.nextItem(st), { group: 'new', name: 'X' });
  WG.applyAssign(st, WG.nextItem(st), { group: g });
  WG.started(st, [st.queue[0]], 'aaaa0001'); st.queue.shift(); st.qStarted = {};   // 잘림
  st.queue.shift(); WG.started(st, [q('b')], 'bbbb0002');
  const rooms = [room('aaaa0001', 'working'), room('bbbb0002', 'done')];
  let v = WG.view(st, 'pa', rooms)[0];
  assert.equal(v.total, 2); assert.equal(v.working, 1); assert.equal(v.finished, 1);
  st.completed.x = { id: 'bbbb0002' };
  v = WG.view(st, 'pa', rooms.slice(0, 1))[0];
  assert.equal(v.confirmed, 1);
});

test('묶이기 전에 시작한 일(우선 실행) — 방 번호와 함께 묶을 차례에', () => {
  const st = mk();
  WG.started(st, [q('p', { priority: true })], 'cccc0003');
  const it = WG.nextItem(st); assert.equal(it.qid, 'p'); assert.equal(it.id, 'cccc0003');
  const g = WG.applyAssign(st, it, { group: 'new', name: 'Y' });
  assert.equal(st.workGroups[g].members[0].id, 'cccc0003');
  assert.equal(WG.nextItem(st), null);
});

test('넘긴 방(handover) 따라감 — 앞 방이 completed 여도 묶음이 닫히지 않음 (Fable ①)', () => {
  const st = mk();
  st.workGroups = { w1abcdef: { gid: 'w1abcdef', project: 'pa', name: 'Z', createdAt: new Date().toISOString(), members: [{ qid: 'a', id: 'old00001' }, { qid: 'b', id: 'dddd0004' }] } };
  st.completed.o = { id: 'old00001' }; st.completed.d = { id: 'dddd0004' };
  st.handover.s = { id: 'old00001', newId: 'new00001' };
  WG.closeTick(st, [room('new00001', 'working')]);
  assert.equal(st.workGroups.w1abcdef.members[0].id, 'new00001');
  assert.ok(!st.workGroups.w1abcdef.closedAt);
});

test('닫기 — 다 완료면 done · 다시 일하면 다시 엶 · 살아 있는 일원 있으면 idle 안 닫음 · 14일 조용하면 idle', () => {
  const now = Date.now(); const st = mk();
  st.workGroups = { w2abcdef: { gid: 'w2abcdef', project: 'pa', name: 'A', createdAt: new Date(now - 20 * day).toISOString(), touchedAt: new Date(now - 20 * day).toISOString(), members: [{ id: 'eeee0001' }, { id: 'eeee0002' }] } };
  st.completed.a = { id: 'eeee0001' }; st.completed.b = { id: 'eeee0002' };
  WG.closeTick(st, [], now); assert.equal(st.workGroups.w2abcdef.closeWhy, 'done');
  assert.equal(WG.view(st, 'pa', [], now)[0].closed, true, '3일 동안 «끝난 묶음» 으로 보임');
  delete st.completed.b;   // 답 받아 다시 일함
  WG.closeTick(st, [room('eeee0002', 'working')], now); assert.ok(!st.workGroups.w2abcdef.closedAt, '다시 엶');
  WG.closeTick(st, [room('eeee0002', 'waiting', { lastActivity: now - 20 * day })], now); assert.ok(!st.workGroups.w2abcdef.closedAt, '답 기다림 일원 — idle 안 닫음');
  st.workGroups.w2abcdef.touchedAt = new Date(now - 20 * day).toISOString();
  WG.closeTick(st, [room('eeee0002', 'stopped', { lastActivity: now - 20 * day })], now); assert.equal(st.workGroups.w2abcdef.closeWhy, 'idle');
});

test('혼자 묶음은 화면에 안 보임 · 사라진 일원은 셈에서 뺌', () => {
  const st = mk(); st.queue.push(q('a'));
  WG.applyAssign(st, WG.nextItem(st), { group: 'new', name: 'S' });
  assert.equal(WG.view(st, 'pa', []).length, 0);
});

test('처음 묶기 — 다 완료된 묶음은 안 만듦 · 범위 밖 번호 거름', () => {
  const now = Date.now(); const st = mk();
  st.completed = { 1: { id: 'f1', project: 'pa', name: '알림 고침', confirmedAt: new Date(now).toISOString() }, 2: { id: 'f2', project: 'pa', name: '알림 문구', confirmedAt: new Date(now).toISOString() }, 3: { id: 'f3', project: 'pa', name: '정기 점검 12/14', confirmedAt: new Date(now).toISOString() } };
  const rooms = [room('r1', 'working', { name: '알림 소리', startedAt: now })];
  const items = WG.backfillItems(st, 'pa', rooms, now);
  assert.equal(items.length, 3, '정기 점검은 뺌');
  const parsed = WG.parseBackfill('blah {"groups":[{"name":"알림","items":[1,2,3,99]},{"name":"끝난것","items":[1,2]}]}', items.length);
  assert.deepEqual(parsed[0].items, [1, 2, 3]); assert.equal(parsed.length, 1, '같은 번호 두 번 안 씀 → 두 번째 묶음은 1개라 빠짐');
  assert.equal(WG.applyBackfill(st, 'pa', items, parsed, now), 1);
  const only = WG.parseBackfill('{"groups":[{"name":"끝","items":[1,2]}]}', 3);
  const st2 = mk(); st2.completed = st.completed;
  assert.equal(WG.applyBackfill(st2, 'pa', items, only, now), 0, '다 완료면 안 만듦');
  assert.ok(st2.wgBackfill.pa);
});

test('기다리는 사이 우선 실행으로 시작 — 방 번호 안 잃음 · gone 으로 닫힌 묶음도 다시 엶 · 답 줄 선 ✅ 방은 끝남 아님 (Fable 완료 검증)', () => {
  const st = mk();
  const it = { qid: 'z', project: 'pa', title: 't', task: 'x' };   // 대기열에서 집어 옴
  WG.started(st, [q('z')], 'zzzz0001');                            // haiku 기다리는 사이 시작
  const g = WG.applyAssign(st, it, { group: 'new', name: 'N' });
  assert.equal(st.workGroups[g].members[0].id, 'zzzz0001');
  st.workGroups[g].members.push({ id: 'zzzz0002' });
  st.workGroups[g].closedAt = new Date().toISOString(); st.workGroups[g].closeWhy = 'gone';
  WG.closeTick(st, [room('zzzz0001', 'working')]);
  assert.ok(!st.workGroups[g].closedAt, 'gone 으로 닫혔어도 일원이 다시 보이면 엶');
  assert.equal(WG.memberState({ id: 'zzzz0002' }, { roomById: new Map([['zzzz0002', room('zzzz0002', 'done', { pendingReply: { qid: 'r' } })]]), doneIds: new Set(), queued: new Set() }), 'working');
});
