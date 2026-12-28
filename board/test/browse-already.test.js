// 🤖 요약 — 이미 고친 문제를 «고치게 맡기기» 로 또 띄우지 않음
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');
const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());

const K1 = 'eeee0001-0000-0000-0000-000000000000', at = '2026-12-27T16:15:01.078Z';
const seed = (fix, extra) => { const st = board.loadState(); st.queue = []; st.qStarted = { t1: { id: 'abcd0011', at } }; st.checkClosed = [];
  st.browseJobs = { [K1]: { qid: 't1', project: 'demo', at, kind: 'check', autoRun: true, n: 1, fp: 'old', result: { pass: 0, problem: 1, unseen: 0, of: 1, at, room: 'abcd0011', probs: [{ k: 1, what: 'x' }] }, fix } };
  Object.assign(st, extra || {}); board.saveState(st); };
const fixOf = () => board.loadState().browseJobs[K1].fix;
const closed = (decision, more) => Object.assign({ qid: 'f1', project: 'demo', decision, auto: true, at, check: { verdict: 'done', what: '카드 문구', evidence: 'd57f1eb' }, by: { commit: { hash: 'd57f1eb' } } }, more);

test('선검사가 «이미 고침» 으로 뺀 고치기 = already(빠짐 아님) · 옛 gone 기록도 바로잡음 · 뺀 기록이 지워져도 그대로', () => {
  for (const s of ['queued', 'gone']) {
    seed({ qid: 'f1', state: s, at }, { checkClosed: [closed('auto-done')] }); board.browseFixTick([], []);
    assert.equal(fixOf().state, 'already', s); assert.deepEqual([fixOf().done.what, fixOf().done.commit, fixOf().done.need], ['카드 문구', 'd57f1eb', false]);
  }
  const st = board.loadState(); st.checkClosed = []; board.saveState(st); board.browseFixTick([], []);
  assert.equal(fixOf().state, 'already');
});
test('사람이 뺀 것은 gone · 합쳐진 것은 그 일을 따라감 · «다시 하기» 는 다시 대기', () => {
  seed({ qid: 'f1', state: 'queued', at }); board.browseFixTick([], []); assert.equal(fixOf().state, 'gone');
  seed({ qid: 'f1', state: 'queued', at }, { checkClosed: [closed('merged', { mergedInto: 'f2' })], queue: [{ qid: 'f2', project: 'demo', task: 'x' }] });
  board.browseFixTick([], []); assert.deepEqual([fixOf().qid, fixOf().state], ['f2', 'queued']);
  seed({ qid: 'f1', state: 'already', at, done: { what: 'a' } }, { checkClosed: [closed('redo')], queue: [{ qid: 'f1', project: 'demo', task: 'x' }] });
  board.browseFixTick([], []); assert.equal(fixOf().state, 'queued'); assert.equal(fixOf().done, undefined);
});
test('테스트 뒤 원래 방이 새 ✅ 보고 → moved · 그대로·⏸ 면 아님', () => {
  const v = { fp: 'old', result: { at, problem: 1 } }, t = Date.parse(at);
  assert.equal(board.browseMoved(v, { lastReport: '✅ 완료 — 더 고침', lastReportAt: t + 1000 }), true);
  assert.equal(board.browseMoved(v, { lastReport: '✅ 완료 — 더 고침', lastReportAt: t - 1000 }), false);
  assert.equal(board.browseMoved(v, { lastReport: '⏸ 답 필요', lastReportAt: t + 1000 }), false);
  assert.equal(board.browseMoved(v, null), false);
});
test('화면 — 이미 고친·고치는 중은 «정할 것» 에 안 셈 · 멈춘 곳 이름은 낱말에서 끊음', () => {
  const h = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const src = h.slice(h.indexOf('function whereShort'), h.indexOf('// 🧪 검증은 묶어서 따로 — 켬/끔(주인)'));
  const el = (tag, cls, text) => ({ tag, text: text || '', kids: [], style: {}, appendChild(c) { this.kids.push(c); }, setAttribute() {}, addEventListener() {} });
  const all = (n) => n.text + '\n' + n.kids.map(all).join('');
  const { bm, ws } = new Function('K', 'el', 'OWN_NOW', 'lastData', 'act', 'window', src + '; return { bm: browseMorning, ws: whereShort };')((a) => a, el, true, {}, () => {}, {});
  const now = new Date().toISOString();
  const run = (list) => all(bm({ rooms: list.map((x, i) => ({ sessionId: 's' + i, name: '일' + i })), browse: Object.fromEntries(list.map((x, i) => ['s' + i, Object.assign({ autoRun: true, at: now, settledAt: now, project: 'demo', tally: { problem: 1, of: 1 }, probs: [{ what: '안 보임' }] }, x)])) }));
  const past = { fix: { state: 'already', done: { what: '카드 문구', commit: 'd57f1eb' } } };
  let t = run([past]); assert.match(t, /할 일 없음 — 나온 문제는 이미 고쳤어요/); assert.match(t, /☑ 일0 — 이미 고침: 카드 문구 \(커밋 d57f1eb\)/); assert.doesNotMatch(t, /고치게 맡기기|❌/);
  t = run([past, { fix: { state: 'working' } }]); assert.match(t, /할 일 없음 — 나온 문제는 고치는 중/); assert.doesNotMatch(t, /고치게 맡기기/);
  t = run([{ moved: true }]); assert.match(t, /AI 테스트 다시/); assert.match(t, /그 전 모습/);
  t = run([past, {}]); assert.match(t, /아래 ❌ 1개를 고치게/); assert.equal(t.split('🔧 고치게 맡기기').length, 2);
  assert.equal(ws('Post-build gate: 실브라우저 mount sweep (RA+BG 전 페이지 크래시 0)...'), '실브라우저 mount sweep');
  assert.equal(ws('게이트 3 — 회귀 테스트'), '게이트 3');
});
