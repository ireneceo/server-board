// 맨 위 카드 단추 — «권고대로» 는 정하기만 하면 되는 카드에만, 직접 할 것이 있으면 «✓ 했어요»
//
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const cut = (a, b) => { const i = h.indexOf(a), j = h.indexOf(b, i); assert.ok(i > 0 && j > i, a); return h.slice(i, j); };
const make = (K) => { const sent = []; const f = new Function('K', 'sendAnswer',
  'var OWN_NOW = true;' + cut('  function askEnd(a) {', '  // 카드 맨 아래 한 칸') + cut('  function pickLabel(p) {', '  function sendPick(') + cut('  function recSkips(', '  function sendRec(') + '; return { askSpec: askSpec, sendDone: sendDone, pickLabel: pickLabel, pickHot: pickHot, own: function (v) { OWN_NOW = v; } };')(K, (a, r, k, b, text) => sent.push(text)); return Object.assign(f, { sent }); };
const S = make((k) => k), room = { id: 'abcd0001' };
const has = (a, r) => { const s = S.askSpec(a, r === undefined ? room : r); return { done: s.done && s.doneLabel, rec: s.rec && s.recLabel, hot: s.recHot, reply: s.abHot }; };

test('명령 + 정할 것 + 권고 — «✓ 했어요 · 나머지는 권고대로» 하나(맨 권고대로 없음)', () => {
  const a = { question: '**정리 명령을 돌리고, 결정 셋은 권고대로 갈까요?**', recommend: '정리 명령 실행 · ① (가) · ② 예 · ③ 아니오', terminal: ['sudo x', 'sudo x --apply'] };
  for (const r of [room, null]) assert.deepEqual(has(a, r), { done: '✓ 했어요 · 나머지는 권고대로', rec: false, hot: false, reply: false });
  S.sendDone(a, room);
  assert.match(S.sent.pop(), /^했어요 — .*권고대로 진행해 줘\. \(권고: 정리 명령 실행/);
});

test('정하기만 하는 카드 — «권고대로» 주황 · 권고가 없으면 답하기', () => {
  assert.deepEqual(has({ question: '**어느 쪽으로 할까요?**', recommend: '①' }), { done: false, rec: '권고대로', hot: true, reply: false });
  assert.deepEqual(has({ question: '**어느 쪽으로 할까요?**' }), { done: false, rec: false, hot: false, reply: true });
});

test('직접 할 것(act) — 권고가 있어도 «✓ 했어요» 만 · 보내는 말에 안 보인 권고를 넣지 않음', () => {
  const a = { act: true, question: '**«배포» 를 누르고 «했어요» 라고 답해 주실래요?**', recommend: '지금 눌러도 됩니다' };
  assert.deepEqual(has(a), { done: '✓ 했어요', rec: false, hot: false, reply: false });
  S.sendDone(a, room); assert.doesNotMatch(S.sent.pop(), /권고/);
  assert.equal(has({ question: 'q', terminal: ['! node x.js'] }).done, '✓ 했어요', '권고·act 없이 명령만');
});

test('결과를 적어야 하는 일 — 답하기가 주 단추 · «안 해도 됨» 권고면 넘어가기 단추(보통 색)', () => {
  const q = '**시험 알림이 떴는지 알려 주실래요?**';
  assert.deepEqual(has({ act: true, question: q, recommend: '한 번만 해 보기' }), { done: false, rec: false, hot: false, reply: true });
  for (const rec of ['안 봐도 됨 — 사진에 있어요', 'Opus 의견: 건너뛰기', '«안 봐도 됨»'])
    assert.deepEqual(has({ act: true, question: q, recommend: rec }), { done: false, rec: '권고대로 — 안 하고 넘어가기', hot: false, reply: true }, rec);
  assert.equal(has({ question: '돌릴까요?', recommend: '하지 않기', terminal: ['sudo x'] }).done, '✓ 했어요');
});

test('허락 창에 멈춘 방 — 했어요·권고대로 둘 다 없음', () => {
  assert.deepEqual(has({ act: true, question: 'q', recommend: 'r', terminal: ['x'] }, { id: 'a', permission: true }), { done: false, rec: false, hot: false, reply: false });
});

test('영어 화면도 같은 규칙', () => {
  const E = make((k, e) => e), s = E.askSpec({ question: '**Run it and go as recommended?**', recommend: 'Run it', terminal: ['sudo x'] }, room);
  assert.equal(s.doneLabel, '✓ Done · rest as recommended'); assert.equal(s.rec, false);
  assert.equal(E.askSpec({ act: true, question: '**Tell me what you saw?**', recommend: "Skip it", terminal: [] }, room).recLabel, 'As recommended — skip it');
});

const ASK = require('../asks');
test('선택지 카드 — 버튼이 나오고 «답하기» 는 «다른 답 쓰기» 로 · 되돌리기 어려운 것은 주인만', () => {
  const a = { title: 't', question: '**어느 쪽으로 할까요?**', options: [{ label: '가' }, { label: '나', rec: true }] }; a.btn = ASK.ui(a);
  const s = S.askSpec(a, room);
  assert.deepEqual(s.btns.map(S.pickLabel), ['가', '나 (권고)', '안 함 · 그대로 두기']);
  assert.deepEqual(s.btns.map((p) => S.pickHot(s.btns, p)), [false, true, false]);
  assert.equal(s.abLabel, '다른 답 쓰기'); assert.equal(s.abHot, false); assert.equal(s.rec, false);
  const d = { title: 't', question: '**운영에 배포할까요?**', recommend: '예' }; d.btn = ASK.ui(d);
  S.own(false); const m = S.askSpec(d, room); assert.deepEqual(m.btns.map((p) => p.id), ['keep']); assert.equal(m.rec, false, '옛 «권고대로» 로 새지 않음'); S.own(true);
  assert.deepEqual(S.askSpec(d, room).btns.map((p) => p.id), ['rec', 'keep']);
});

test('배포 결과 카드 — 권고는 한 번만(카드 공통 줄) · 단추는 «✓ 확인함»', () => {
  assert.match(h, /if \(a\.recommend && special\) it\.appendChild/); assert.match(h, /var special = [^;]*a\.deployBook/);
  const part = cut('      if (a.deployBook) {', "      if (a.kind === 'acctwarn') {");
  assert.doesNotMatch(part, /a\.recommend/); assert.match(part, /✓ 확인함/);
});
