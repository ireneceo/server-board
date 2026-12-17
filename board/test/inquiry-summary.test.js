// 들어온 문의 «요약 전» 줄에도 내용이 보이게 — 처리 방 한 줄 요약(summary) → 처리 방 메모 → «관리자 화면에서» 안내
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadBoard, makeSandbox } = require('./sandbox');
const tmp = makeSandbox();
const { board, sb } = loadBoard({ projects: [] });
test.after(() => { sb.cleanup(); tmp.cleanup(); });
const M = '새 피드백 fb#480 — 요약 전(다음 문의 확인 때 채움)';

test('요약 전 줄 — 처리 방 요약 > 처리 방 메모 > 안내 · 방이 쓴 제목은 그대로', () => {
  const x = { ref: 'fb#480', kind: 'feedback', title: M };
  assert.deepEqual(board.inqShownTitle(x, { summary: '알림 종 목록에 읽은 알림까지 쌓임' }), { title: 'fb#480 — 알림 종 목록에 읽은 알림까지 쌓임', titleFrom: 'flow' });
  assert.match(board.inqShownTitle(x, { basis: '종 드롭다운 안 읽은 것만' }).title, /^fb#480 — 처리 방 메모: 종 드롭다운 안 읽은 것만$/);
  const none = board.inqShownTitle(x, null);
  assert.equal(none.titleFrom, 'none'); assert.doesNotMatch(none.title, /요약 전\(다음/); assert.match(none.title, /관리자 화면/);
  assert.deepEqual(board.inqShownTitle({ ref: 'fb#1', title: '메일 화면 깨짐' }, { summary: 'x' }), { title: '메일 화면 깨짐' });
  assert.ok(board.inqrIsMachine(M)); assert.ok(board.inqrIsMachine('')); assert.ok(!board.inqrIsMachine('메일 화면 깨짐'));
});

test('summary — 80자 자름 · 메일·전화 무늬·자리표 거절', () => {
  assert.equal(board.inqSummaryText('  알림   목록 정리  '), '알림 목록 정리');
  assert.equal(board.inqSummaryText('a@b.com 님 문의'), '');
  assert.equal(board.inqSummaryText('010-1234-5678 로 연락 요청'), '');
  assert.equal(board.inqSummaryText('<60자 — 고객이 무엇을 말했는지>'), '');
  assert.ok(board.inqSummaryText('가'.repeat(200)).length <= 81);
});

test('20분 확인 — build 가 준 우리 말 제목이 «요약 전» 을 대신 · 방이 쓴 제목은 지킴', () => {
  const b = (ref, title) => ({ ref, kind: 'feedback', title, verdict: '확인 중', replied: '아직', needsOwner: true });
  const prev = { items: [{ ref: 'fb#2', title: M.replace('480', '2') }, { ref: 'fb#3', title: '방이 쓴 요약' }] };
  const f = board.inqrFill([b('fb#1', ''), b('fb#2', 'AI 조사 요약'), b('fb#3', 'AI 조사 요약')], prev, null);
  const t = Object.fromEntries(f.items.map((x) => [x.ref, x.title]));
  assert.match(t['fb#1'], /요약 전/);
  assert.equal(t['fb#2'], 'AI 조사 요약');
  assert.equal(t['fb#3'], '방이 쓴 요약');
});
