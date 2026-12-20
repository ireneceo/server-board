// 끝난 일 표지 — «요청과 다름 · 남은 일 · 단계 M/N» · 중요도 · 다음 단계 대신 넣기 · 완료 가드 · ↩ 다시 볼 끝난 일
//
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const FM = require('../finish-marks');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());

test('표지 읽기 — 줄 머리만 · 코드 묶음 안은 뺌 · 영어판', () => {
  const r = FM.parseMarks('✅ 완료 — 했음\n[요청과 다름] 버튼 이름은 두고 빈 카드만 막음\n**[남은 일]** 휴대폰 확인\n[단계 2/4] 다음: 3단계 화면 붙이기\n본문에 [요청과 다름] 이라는 낱말');
  assert.equal(r.diff, '버튼 이름은 두고 빈 카드만 막음');
  assert.equal(r.left, '휴대폰 확인');
  assert.deepEqual(r.stage, { n: 2, of: 4, next: '3단계 화면 붙이기' });
  assert.deepEqual(FM.parseMarks('✅ x\n```\n[요청과 다름] 예시\n```'), {});
  assert.equal(FM.parseMarks('✅ Done\n[Differs from request] used B\n[Stage 1/2] Next: wire it').stage.n, 1);
  assert.equal(FM.parseMarks('[단계 5/4] 이상').stage, undefined);
  assert.equal(FM.needsNext(FM.parseMarks('✅ a\n[단계 4/4]'), '✅ a\n[단계 4/4]'), false);
  assert.equal(FM.needsNext(FM.parseMarks('⏸ a\n[단계 1/4]'), '⏸ a\n[단계 1/4]'), false);
  assert.equal(FM.holdReason({}, '🕓 나중에 — x'), 'not-done');
  assert.equal(FM.holdReason({}, '✅ x', { imp: 'high' }), 'high');
  assert.equal(FM.holdReason({}, '✅ x', { imp: 'mid' }), null);
});

const T0 = Date.now();
function room(id, report, extra) {
  return Object.assign({ kind: 'background', id, sessionId: id + '-0000-0000-0000-000000000000', name: '일 ' + id, project: 'demo', status: { code: 'done' }, lastReport: report, lastReportAt: T0 - 5 * 60e3, firstPrompt: '[상황판에서 __OWNER__ 가 맡긴 일]\n\n[할 일]\n\n처음 요청 ' + id }, extra || {});
}

test('다음 단계 — 안 넣었으면 정확히 1개 · 다시 돌려도 1개 · ⏸·4/4·3분 안·점검 방은 0개', () => {
  const st = board.loadState(); st.queue = []; st.chainDone = {}; st.roomMeta = { aaaa0001: { imp: 'high', rootTask: '맨 처음 요청', at: new Date().toISOString() } }; board.saveState(st);
  const rooms = [
    room('aaaa0001', '✅ 완료 — 1단계\n[단계 1/3] 다음: 2단계 화면'),
    room('aaaa0002', '⏸ 답 필요\n[단계 1/3] 다음: x'),
    room('aaaa0003', '✅ 끝\n[단계 3/3]'),
    room('aaaa0004', '✅ 끝\n[단계 1/2] 다음: y', { lastReportAt: T0 - 30e3 }),
    room('aaaa0005', '✅ 끝\n[단계 1/2] 다음: y', { name: '정기 점검 12/20 00:00' }),
  ];
  board.finishTick(rooms);
  let q = board.loadState().queue;
  assert.equal(q.length, 1, JSON.stringify(q.map((x) => x.title)));
  assert.deepEqual(q[0].chain, { n: 2, of: 3, from: 'aaaa0001' });
  assert.equal(q[0].imp, 'high');   // 중요도 물려받음
  assert.match(q[0].task, /맨 처음 요청/);   // root 처음 요청 (Fable ⑤)
  assert.match(q[0].task, /2단계 화면/);
  board.finishTick(rooms); board.finishTick(rooms);
  assert.equal(board.loadState().queue.length, 1);
  // 대기 일이 시작돼 대기열에서 빠져도(재시작 뒤) 다시 넣지 않음 — root+단계 기록
  const s2 = board.loadState(); s2.queue = []; board.saveState(s2);
  board.finishTick(rooms);
  assert.equal(board.loadState().queue.length, 0);
});

test('방이 직접 넣었으면(chain 칸 없이 origin.room 만이어도) 0개', () => {
  const st = board.loadState(); st.queue = [{ qid: 'q1', project: 'demo', task: 'x', createdAt: new Date(T0 - 4 * 60e3).toISOString(), origin: { k: 'agent', room: 'bbbb0001' } }]; st.chainDone = {}; board.saveState(st);
  board.finishTick([room('bbbb0001', '✅ 1단계\n[단계 1/2] 다음: z')]);
  const s = board.loadState();
  assert.equal(s.queue.length, 1);
  assert.equal(s.chainDone['bbbb0001:2'].by, 'room');
  const g = board.doneGuard(s, 'bbbb0001', '✅ 1단계\n[단계 1/2] 다음: z', T0 - 5 * 60e3);
  assert.equal(g.hold, null);
  assert.equal(g.next.state, 'queued');
});

test('표지는 붙으면 남음(sticky) · 완료 기록에 4000자 넘는 보고 뒤쪽 표지도', () => {
  const st = board.loadState(); st.queue = []; st.roomMeta = {}; board.saveState(st);
  board.finishTick([room('cccc0001', '✅ 했음\n[요청과 다름] 다른 화면에 붙임')]);
  const s = board.loadState();
  assert.equal(s.roomMeta.cccc0001.seen.diff, '다른 화면에 붙임');
  // 방이 표지 없이 다시 ✅ 보고 → 표지는 그대로
  assert.equal(board.doneGuard(s, 'cccc0001', '✅ 다시 보고', T0).hold, 'diff');
  const long = '✅ 완료\n' + 'x'.repeat(5000) + '\n[남은 일] 휴대폰 확인';
  const stamp = board.doneStamp(s, 'cccc0002', long, T0);
  assert.equal(stamp.marks.left, '휴대폰 확인');
  assert.equal(stamp.hold, 'left');
});

let port;
function call(url, body) {
  return new Promise((ok) => {
    const headers = { 'x-test-sock': 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' };
    const r = http.request({ host: '127.0.0.1', port, path: url, method: 'POST', agent: false, headers }, (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.end(JSON.stringify(body));
  });
}

test('새 일 — 중요도·단계 칸이 대기 일에 · 이상한 값은 버림', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r)); port = board.server.address().port;
  const st = board.loadState(); st.queue = []; st.paused = { all: { at: new Date().toISOString() } }; board.saveState(st);   // 일시정지 — 시작하지 않고 대기열에 남게
  const [c1, j1] = await call('/api/rooms', { project: 'demo', task: '중요한 일', queue: true, imp: 'high', name: '중요' });
  assert.equal(c1, 200, JSON.stringify(j1));
  const [c2] = await call('/api/rooms', { project: 'demo', task: '이상한 값', queue: true, imp: 'urgent!!', chain: { stage: 9, of: 2 }, name: '이상' });
  assert.equal(c2, 200);
  const q = board.loadState().queue;
  assert.equal(q.find((x) => x.title === '중요').imp, 'high');
  const odd = q.find((x) => x.title === '이상');
  assert.equal(odd.imp, undefined); assert.equal(odd.chain, undefined);
  // 방 시작 기록
  const s2 = board.loadState(); board.noteRoomMeta(s2, 'dddd0001', { imp: 'low', task: '낮은 일' }); board.saveState(s2);
  assert.equal(board.loadState().roomMeta.dddd0001.imp, 'low');
});

test('↩ 다시 볼 끝난 일 — 들여오기 · 이어서 하기(같은 대화로 대기) · 괜찮아요(완료 기록 그대로)', async () => {
  const sid1 = 'eeee0001-0000-0000-0000-000000000000', sid2 = 'eeee0002-0000-0000-0000-000000000000';
  const st = board.loadState(); st.queue = []; st.recheck = {};
  st.completed[sid1] = { sessionId: sid1, id: 'eeee0001', name: '다르게 한 일', project: 'demo', confirmedAt: '2026-12-15T00:00:00Z', report: '✅ x' };
  st.completed[sid2] = { sessionId: sid2, id: 'eeee0002', name: '남은 일', project: 'demo', confirmedAt: '2026-12-15T00:00:00Z', report: '✅ y' };
  board.saveState(st);
  fs.writeFileSync(path.join(sb.dir, 'log', 'recheck-import.json'), JSON.stringify([{ sid: sid1, kind: 'diff', why: '버튼 이름 그대로', left: '이름 바꾸기' }, { sid: sid2, kind: 'next', why: '2단계 안 생김' }, { sid: 'ffffffff-0000-0000-0000-000000000000', kind: 'diff', why: '완료 목록에 없음' }]));
  assert.equal(board.recheckImport(), 2);
  assert.equal(board.recheckImport(), 0);   // 파일은 .done 으로
  let list = board.recheckList(board.loadState());
  assert.equal(list.length, 2);
  const [c1, j1] = await call('/api/recheck/' + sid1 + '/resume', {});
  assert.equal(c1, 200, JSON.stringify(j1));
  const s1 = board.loadState();
  const q = s1.queue.find((x) => x.resumeSessionId === sid1);
  assert.ok(q, '같은 대화로 이어서 하는 대기 일');
  assert.match(q.task, /버튼 이름 그대로/); assert.match(q.task, /이름 바꾸기/);
  assert.equal(board.recheckList(s1).find((x) => x.sid === sid1).state, 'queued');
  const [c1b] = await call('/api/recheck/' + sid1 + '/resume', {});
  assert.equal(c1b, 409);   // 두 번 안 넣음
  const [c2, j2] = await call('/api/recheck/' + sid2 + '/ok', {});
  assert.equal(c2, 200, JSON.stringify(j2));
  const s2 = board.loadState();
  assert.equal(s2.recheck[sid2], undefined);
  assert.ok(s2.completed[sid2], '완료 기록은 그대로');
  // 이어서 한 방이 다시 완료되면 칸에서 빠짐
  s2.completed[sid1].confirmedAt = new Date(Date.now() + 1000).toISOString(); board.saveState(s2);
  board.finishTick([]);
  assert.equal(board.loadState().recheck[sid1], undefined);
  board.server.close();
});

test('일 머리글에 표지 규칙 · AI 테스트 글에 처음 요청', () => {
  const h = board.taskHeader();
  assert.match(h, /\[요청과 다름\]/); assert.match(h, /\[단계 M\/N\]/); assert.match(h, /"chain":\{"stage"/);
  const t = board.browseCheckTask({ key: 'demo', name: 'Demo' }, { id: 'aaaa0001', name: '일', claims: '', asked: '처음 요청 원문' }, [{ url: 'https://x/1' }]);
  assert.match(t, /처음 맡긴 일\(대조용\)/); assert.match(t, /처음 요청 원문/); assert.match(t, /\[요청과 다름\]/);
});
