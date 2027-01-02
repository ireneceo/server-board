'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const A = require('../asks');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ config: { team: { memberAnswers: 'project', members: [{ user: 'mem', name: '팀원', role: 'member', projects: ['demo'] }] } } });
test.after(() => { delete process.env.FAKE_AGENTS; sb.cleanup(); });
const cwd = path.join(sb.root, 'proj'), PJ = path.join(sb.home, 'dev-server', 'projects.json');
const setProj = (x) => fs.writeFileSync(PJ, JSON.stringify([Object.assign({ key: 'demo', name: 'Demo', dir: cwd, stateFile: 'session-state.md' }, x)]));
const tdir = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-')); fs.mkdirSync(tdir, { recursive: true });
const sid = (id) => id + '-0000-0000-0000-000000000000';
const T0 = Date.now() - 3600e3, iso = (m) => new Date(T0 + m * 60e3).toISOString();   // 분 단위 가짜 시각
const say = (id, lines) => fs.writeFileSync(path.join(tdir, sid(id) + '.jsonl'), lines.map(([w, t, m]) => JSON.stringify(w === 'u' ? { type: 'user', timestamp: iso(m), message: { role: 'user', content: t } } : { type: 'assistant', timestamp: iso(m), message: { role: 'assistant', content: [{ type: 'text', text: t }], stop_reason: 'end_turn' } })).join('\n') + '\n');
let agents = [];
const rooms = (list) => { agents = list.map(([id, name, status], i) => ({ id, kind: 'background', sessionId: sid(id), cwd, name, status: status || 'idle', startedAt: T0 - 1000 + i, pid: status === 'busy' ? process.pid : undefined })); process.env.FAKE_AGENTS = JSON.stringify(agents); board.resetAgentsCache(); };
const wipe = (x) => { const st = board.loadState(); Object.assign(st, { asks: {}, queue: [], askLines: {}, roomMeta: {}, bundles: {}, pairs: {}, qStarted: {}, completed: {}, answeredState: {}, laneRooms: {} }, x); board.saveState(st); };
const build = async () => { board.resetAgentsCache(); return board.buildBoard(); };
const edit = (f) => { const st = board.loadState(); f(st); board.saveState(st); };
let port;
const req = (p, body, sock) => new Promise((ok, no) => {
  const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': sock || 'agent', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
    (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
  pr.on('error', no); pr.end(JSON.stringify(body));
});
test.before(() => new Promise((r) => board.server.listen(0, '127.0.0.1', () => { port = board.server.address().port; r(); })));
test.after(() => { board.server.closeAllConnections(); board.server.close(); });
const askOf = (d) => d.asks.filter((a) => a.project === 'demo' && !a.kind);
const cmd = (n) => ['T=' + n + ' sudo /usr/local/sbin/app-deploy /opt/apps/x/deploy/' + n + '.tar ' + 'ab12'.repeat(8)];

test('버튼 — 본문 표의 1안/2안/3안 · 권고 · «안 함» · 읽으면 안 되는 글', () => {
  const u = A.ui({ question: '| 안 | 뜻 |\n|---|---|\n| **1안 미완료 (권고)** | 할 것만 |\n| 2안 휴대폰과 같게 | 전체 |\n| 3안 처리 중 | 처리 |\n\n**요청함을 «미완료» 탭으로 열리게 바꿀까요?**' });
  assert.deepEqual(u.buttons.map((b) => b.label || b.id), ['1안 미완료', '2안 휴대폰과 같게', '3안 처리 중', 'keep']);
  assert.equal(u.buttons[0].rec, true);
  assert.deepEqual(A.ui({ question: 'A안: 지금\nB안: 내일\n**어느 쪽?**', recommend: 'B안' }).buttons.map((b) => !!b.rec), [false, true, false]);
  const ids = (q, x) => A.ui(Object.assign({ question: q }, x)).buttons.map((b) => b.id);
  assert.deepEqual(ids('지난번 1안으로 했고 2안은 폐기\n**어느 화면부터 볼까요?**'), []);
  assert.deepEqual(ids('1안 가\n2안 나\n**이걸로 할까요?** **저것도 할까요?**'), [], '굵은 질문 둘');
  assert.deepEqual(ids('1안 가\nA안 나\n**어느 쪽?**'), [], '표시 두 벌');
  assert.deepEqual(ids('1. 먼저 이것\n2. 다음 저것\n**어디까지 됐나요?**'), [], '순서는 선택지가 아님');
  assert.deepEqual(ids('**그대로 둘까요?**'), ['yes'], '«안 함» 이 뜻을 뒤집는 질문');
  assert.deepEqual(ids('**바꿀까요?**'), ['yes', 'keep']);
  assert.deepEqual(ids('**바꿀까요?**', { recommend: '안 해도 됨' }), ['rec', 'yes']);
  assert.deepEqual(ids('**오늘 할까요, 내일 할까요?**'), []);
  assert.deepEqual(ids('**Should I change it?**'), ['yes', 'keep']);
  assert.deepEqual(ids('**했어요 라고 답해 주실래요?**', { act: true }), [], '직접 할 일은 «했어요» 쪽');
  assert.equal(A.ui({ question: '**운영에 배포할까요?**' }).danger, true);
  assert.equal(A.ui({ question: '**탭을 바꿀까요?**' }).danger, false);
  assert.deepEqual(A.normOptions(['가 (권고)', { label: '나', send: '나로 해' }]), [{ label: '가', send: undefined, rec: true }, { label: '나', send: '나로 해', rec: undefined }]);
});

test('줄 어림 — 묶음 번호만, 날짜·판 번호는 아님 · 거절 출력', () => {
  assert.equal(A.guessLine(cmd(398)).seq, 398); assert.equal(A.guessLine(cmd(398)).line, A.guessLine(cmd(402)).line, '번호·해시만 다르면 같은 줄');
  for (const f of ['v0.6.105.tgz', '1229.tar', '20261229.tar', '2026.zip']) assert.equal(A.guessLine(['sudo x /a/' + f]), null, f);
  assert.ok(A.rejected('넣지 않았습니다: 398.tar 은(는) 지금 서버 판(abc1234)에 얹을 수 없는 묶음입니다'));
  assert.ok(!A.rejected('했어요. 402 들어갔어요')); assert.ok(A.rejected('E77 nope', 'E\\d+ nope'));
});

test('398 → 401 → 402 (한 번에 하나씩 도는 서버) — 새 판 하나만 · 새 카드를 빼면 옛 카드가 다시', async () => {
  setProj({}); wipe();
  const R = [['aa000398', '배포 묶음 A'], ['aa000401', '검색 고침 B'], ['aa000402', '알림 고침 C']]; rooms(R);
  for (const [i, [id]] of R.entries()) say(id, [['u', '해 줘', i], ['a', '⏸ 답 필요 — 묶음 올리기\n\n**명령을 넣고 «했어요» 라고 답해 주실래요?**', i + 1]]);
  for (const [id] of R) { const n = +id.slice(-3); const r = await req('/api/asks', { room: id, title: n + ' 묶음 올리기 ' + id, question: '**명령을 넣고 «했어요» 라고 답해 주실래요?**', act: true, terminal: cmd(n), line: 'bundle', seq: n }); assert.equal(r.code, 200, JSON.stringify(r.j)); }
  let d = await build(), q = askOf(d);
  assert.deepEqual(q.map((a) => a.seq), [402]); assert.deepEqual(q[0].older.map((o) => o.seq).sort(), [398, 401]);
  assert.equal(d.rooms.find((r) => r.id === 'aa000398').status.superseded.seq, 402, '옛 방은 «답 필요» 가 아님');
  assert.equal(d.rooms.find((r) => r.id === 'aa000398').status.code, 'later');
  { const s2 = board.loadState(); board.queueLaterRooms(d.rooms, s2, Date.now()); assert.equal(s2.queue.length, 0, '«나중에» 깨우기 장치도 새 판이 대신한 방은 안 깨움'); }
  const old = await req('/api/asks', { room: 'aa000398', title: '398 다시', question: '**넣어 주실래요?**', terminal: cmd(398), line: 'bundle', seq: 398 });
  assert.equal(old.code, 409); assert.match(old.j.message, /402번이 더 새 것/);
  edit((st) => { delete st.asks[q[0].aid]; });
  assert.deepEqual(askOf(await build()).map((a) => a.seq), [401], '402 카드를 빼면 401 이 다시');
});

test('줄을 안 적은 카드는 표시만 — 숨기지 않음 · projects.json bundle 이면 접음', async () => {
  setProj({}); wipe(); rooms([['ab000398', '가'], ['ab000401', '나']]);
  for (const id of ['ab000398', 'ab000401']) say(id, [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
  for (const n of [398, 401]) await req('/api/asks', { room: 'ab000' + n, title: '묶음 ' + n + ' 넣기', question: '**«했어요» 라고 답해 주실래요?**', terminal: cmd(n) });
  assert.equal(askOf(await build()).length, 2);
  setProj({ bundle: true }); wipe();
  for (const n of [398, 401]) await req('/api/asks', { room: 'ab000' + n, title: '묶음 ' + n + ' 넣기', question: '**«했어요» 라고 답해 주실래요?**', terminal: cmd(n) });
  assert.deepEqual(askOf(await build()).map((a) => a.seq), [401]);
  // 카드 없이 보고 글로만 명령을 준 방도 접힘
  wipe(); say('ab000398', [['u', 'x', 0], ['a', '⏸ 답 필요\n\n! ' + cmd(398)[0] + '\n\n**했어요 라고 답해 주실래요?**', 1]]); say('ab000401', [['u', 'x', 0], ['a', '⏸ 답 필요\n\n! ' + cmd(401)[0] + '\n\n**했어요 라고 답해 주실래요?**', 2]]);
  const d = await build(); assert.equal(d.rooms.find((r) => r.id === 'ab000398').status.superseded.seq, 401); assert.equal(d.rooms.find((r) => r.id === 'ab000401').older[0].seq, 398);
  setProj({});
});

test('«했어요» 만으로는 안 깨움 — 새 판 방이 ✅ 로 확인한 뒤 옛 방을 한 번만', async () => {
  setProj({}); wipe(); rooms([['ac000401', '옛 판 방'], ['ac000402', '새 판 방']]);
  for (const id of ['ac000401', 'ac000402']) say(id, [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
  for (const n of [401, 402]) await req('/api/asks', { room: 'ac000' + n, title: '묶음 ' + n + ' 넣기', question: '**«했어요» 라고 답해 주실래요?**', act: true, terminal: cmd(n), line: 'bundle', seq: n });
  const aid = Object.values(board.loadState().asks).find((a) => a.seq === 402).aid;
  assert.equal((await req('/api/asks/answered', { aid, project: 'demo' }, 'terminal')).code, 200);
  assert.equal(askOf(await build()).length, 0, '확인하는 동안 401 이 도로 뜨지 않음');
  assert.equal(board.loadState().queue.length, 0, '아직 안 깨움');
  const at = (m) => new Date(Date.now() + m * 1000).toISOString();
  const rep = (t) => fs.appendFileSync(path.join(tdir, sid('ac000402') + '.jsonl'), JSON.stringify({ type: 'assistant', timestamp: at(5), message: { role: 'assistant', content: [{ type: 'text', text: t }], stop_reason: 'end_turn' } }) + '\n');
  rep('✅ 완료 — 402 가 들어간 것을 읽기로 확인');
  await build();
  let q = board.loadState().queue; assert.deepEqual(q.map((x) => x.resumeSessionId), [sid('ac000401')]); assert.match(q[0].task, /^\[상황판 — 새 판이 들어감\]/);
  await build(); assert.equal(board.loadState().queue.length, 1, '한 번만');
  assert.equal(Object.values(board.loadState().asks).length, 0);
  assert.equal((await req('/api/asks', { room: 'ac000401', title: '401 또', question: '**넣어 주실래요?**', terminal: cmd(401), line: 'bundle', seq: 401 })).code, 409, '이미 더 새 판이 들어감');
  // 새 판 방이 ✅ 가 아니면(안 됨) 옛 카드가 다시 보임
  wipe(); for (const n of [401, 402]) await req('/api/asks', { room: 'ac000' + n, title: '묶음 ' + n + ' 넣기', question: '**«했어요»?**', act: true, terminal: cmd(n), line: 'bundle', seq: n });
  const a2 = Object.values(board.loadState().asks).find((a) => a.seq === 402).aid; await req('/api/asks/answered', { aid: a2, project: 'demo' }, 'terminal');
  edit((st) => { st.askLines['demo|bundle'].at = new Date(Date.now() - 1000).toISOString(); }); rep('❌ 막힘 — 안 들어감');
  assert.deepEqual(askOf(await build()).map((a) => a.seq), [401]); assert.equal(board.loadState().queue.length, 0);
});

test('거절 출력을 붙임 — 방에 «현재 판부터» 가 가고 같은 번호는 까닭을 적어 한 번, 두 번째는 거절', async () => {
  setProj({}); wipe(); rooms([['ad000398', '묶음 방']]); say('ad000398', [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
  const post = (x) => req('/api/asks', Object.assign({ room: 'ad000398', title: '398 넣기', question: '**«했어요» 라고 답해 주실래요?**', act: true, terminal: cmd(398), line: 'bundle', seq: 398 }, x));
  const reject = async () => {
    const aid = Object.values(board.loadState().asks)[0].aid;
    const r = await req('/api/rooms/ad000398/reply', { aid, text: '올린 질문(398 넣기)에 대한 주인 답 (질문 ' + aid + '): 넣지 않았습니다: 398.tar 은(는) 지금 서버 판에 얹을 수 없는 묶음입니다' }, 'terminal');
    await req('/api/asks/answered', { aid, project: 'demo' }, 'terminal'); return r;
  };
  assert.equal((await post()).code, 200); assert.equal((await post()).code, 200, '같은 방이 같은 번호를 고쳐 다시 올림');
  await reject();
  const sent = fs.readFileSync(path.join(sb.root, 'bg.log'), 'utf8').trim().split('\n').pop() + JSON.stringify(board.loadState().queue);
  assert.match(sent, /현재 판을 읽기로 확인/); assert.match(sent, /에만 해당한다/);
  assert.equal((await post()).code, 409); assert.equal((await post({ retryWhy: '디스크를 비움' })).code, 200);
  await reject(); const r = await post({ retryWhy: '또' }); assert.equal(r.code, 409); assert.match(r.j.message, /두 번 거절/);
});

test('선택지를 본문에만 쓰면 돌려보냄 — 카드는 본문 버튼으로 남고, 버튼을 넣어 다시 올리면 바뀜', async () => {
  setProj({}); wipe(); rooms([['ae000001', '기본값']]); say('ae000001', [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
  const q = { room: 'ae000001', title: '요청함 기본값', question: '1안 미완료\n2안 전체\n**어느 쪽으로 할까요?**' };
  const r = await req('/api/asks', q); assert.equal(r.code, 400); assert.equal(r.j.code, 'OPTIONS'); assert.match(r.j.message, /"options"/);
  let a = askOf(await build()); assert.deepEqual(a[0].btn.buttons.map((b) => b.label || b.id), ['1안 미완료', '2안 전체', 'keep']);
  assert.equal((await req('/api/asks', Object.assign({ options: [{ label: '미완료', send: '미완료로 바꿔', rec: true }, '전체'] }, q))).code, 200);
  a = askOf(await build()); assert.equal(a.length, 1); assert.deepEqual(a[0].btn.buttons.map((b) => b.label || b.id), ['미완료', '전체', 'keep']);
  assert.equal((await req('/api/asks', { room: 'ae000001', title: '옛 방', question: '**이대로 갈까요?**' })).code, 200, '옛 규칙 방(options·qid 없음)도 받음');
});

test('같은 화면을 다루는 두 방 — 한쪽 «안 함» 이 다른 쪽 질문·작업기록 줄을 건드리지 않음', async () => {
  setProj({}); wipe(); rooms([['af000001', '업무 화면 기본 탭'], ['af000002', '업무 화면 내 업무 탭']]);
  for (const id of ['af000001', 'af000002']) say(id, [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
  fs.writeFileSync(path.join(cwd, 'session-state.md'), '### 답 기다림 — 업무 화면 내 업무 탭 (작업방 af000002)\n- **업무 화면 내 업무 탭을 맨 앞에 둘까요?**\n');
  await req('/api/asks', { room: 'af000001', title: '업무 화면 기본 탭', question: '업무 화면을 열 때 처음 보이는 탭을 미완료로\n**업무 화면 기본 탭을 바꿀까요?**' });
  await req('/api/asks', { room: 'af000002', title: '업무 화면 내 업무 탭', question: '업무 화면을 열 때 내 업무 탭을 맨 앞에\n**업무 화면 내 업무 탭을 맨 앞에 둘까요?**' });
  assert.equal(askOf(await build()).length, 2, '제목이 비슷해도 둘 다 남음');
  const a1 = Object.values(board.loadState().asks).find((a) => a.room === 'af000001');
  assert.equal((await req('/api/rooms/af000001/reply', { aid: a1.aid, pick: 'keep', text: '올린 질문(' + a1.title + ')에 대한 주인 답 (질문 ' + a1.aid + '): 결정: 안 함' }, 'terminal')).code, 200);
  await req('/api/asks/answered', { aid: a1.aid, project: 'demo' }, 'terminal');
  const d = await build(), left = askOf(d); assert.deepEqual(left.map((a) => a.room), ['af000002']);
  assert.equal(Object.keys(board.loadState().answeredState).length, 0, '다른 방 작업기록 줄은 «답함» 이 아님');
  assert.ok(!JSON.stringify(board.loadState().queue).includes(sid('af000002')), '다른 방에 답이 안 감');
  fs.rmSync(path.join(cwd, 'session-state.md'));
});

test('질문 둘인 묶음 방 — 번호 적힌 답은 그 질문만 · 번호 없는 말은 다음 차례가 끝나야 · 상황판 글은 답이 아님', () => {
  const m = (text, at) => [{ text, at: iso(at) }];
  assert.equal(A.answeredBy('askaaaaaaaa', m('… (질문 askaaaaaaaa): 결정', 5), 1), 'id'); assert.equal(A.answeredBy('askbbbbbbbb', m('… (질문 askaaaaaaaa): 결정', 5), 1, { reportAt: T0 + 9e6 }), null);
  assert.equal(A.answeredBy('askaaaaaaaa', m('그렇게 해', 5), 0), 'only'); assert.equal(A.answeredBy('askaaaaaaaa', m('그렇게 해', 5), 1, { open: true, reportAt: T0 }), null);
  assert.equal(A.answeredBy('askaaaaaaaa', m('그렇게 해', 5), 1, { open: false, reportAt: T0 + 6 * 60e3 }), 'stale');
});

test('묶음 방 — 질문은 일마다(qid) · 남의 qid 는 무시 · 일마다 안 나눈 보고는 한 번 되돌림 · 완료도 일마다', async () => {
  setProj({}); wipe(); rooms([['ba000001', '작은 일 외 2건']]);
  edit((st) => { st.roomMeta = { ba000001: { tasks: [{ qid: 'q1', title: '버튼 색' }, { qid: 'q2', title: '안내 글' }, { qid: 'q3', title: '큰 일' }], at: iso(0) } }; });
  say('ba000001', [['u', 'x', 0], ['a', '⏸ 답 필요 — 둘 다 물어볼 것', 1]]);
  await req('/api/asks', { room: 'ba000001', qid: 'q1', title: '색', question: '**파랑으로 할까요?**' }); await req('/api/asks', { room: 'ba000001', qid: 'q2', title: '글', question: '**짧게 할까요?**' });
  const w = await req('/api/asks', { room: 'ba000001', qid: '남의것', title: '전체', question: '**계속할까요?**' }); assert.equal(w.code, 200); assert.equal(w.j.warn, 'TASK');
  assert.deepEqual(askOf(await build()).map((a) => a.task || null).sort(), ['버튼 색', '안내 글', null].sort());
  let q = board.loadState().queue; assert.equal(q.length, 1); assert.match(q[0].task, /일마다 나눠서 다시 보고/);
  edit((st) => { st.queue = [{ qid: 'back', project: 'demo', title: '큰 일', task: '큰 일', createdAt: iso(3), origin: { k: 'agent', room: 'ba000001' } }]; st.asks = {}; });
  await build(); assert.equal(board.loadState().queue.length, 1, '되돌려 보내기는 한 번만');
  say('ba000001', [['u', 'x', 0], ['a', '✅ 완료\n\n### 1. 버튼 색\n✅ 파랑으로\n- 확인할 곳 …\n### 2. 안내 글\n✅ 짧게 고침', 2]]);
  let d = await build(); const r = d.rooms.find((x) => x.id === 'ba000001'); assert.deepEqual(r.parts.map((x) => x.state), ['done', 'done', 'back']); assert.ok(!(r.fm && r.fm.hold), '되돌린 일은 막지 않음');
  assert.equal((await req('/api/rooms/ba000001/task-done', { n: 1 })).code, 403, '작업방은 못 누름');
  assert.match((await req('/api/rooms/ba000001/task-done', { n: 1 }, 'terminal')).j.message, /남은 일 1개/); assert.ok(!board.loadState().completed[sid('ba000001')]);
  await req('/api/rooms/ba000001/task-done', { n: 2 }, 'terminal'); const c = board.loadState().completed[sid('ba000001')]; assert.ok(c, '다 끝나면 방도 완료'); assert.equal(c.parts.length, 3);
  edit((st) => { st.queue = []; }); assert.equal(board.roomParts(board.loadState(), 'ba000001', '✅ 완료\n### 1. 버튼 색\n✅ 됨')[1].state, 'missing');
});

test('되돌리기 어려운 결정의 «하기» 버튼 — 주인만 · 팀원은 «안 함» 과 글만', async () => {
  setProj({}); wipe({ roomBy: { bb000001: { user: 'mem' } } }); rooms([['bb000001', '내보내기']]); say('bb000001', [['u', 'x', 0], ['a', '⏸ 답 필요\n\n**운영에 배포할까요?**', 1]]);
  await req('/api/asks', { room: 'bb000001', title: '내보내기', question: '**운영에 배포할까요?**' });
  const aid = Object.values(board.loadState().asks)[0].aid, a = agents[0]; assert.ok(a);
  assert.equal(A.ui(board.loadState().asks[aid]).danger, true);
  const src = fs.readFileSync(path.join(__dirname, '..', 'server.js'), 'utf8');
  assert.match(src, /body\.pick !== 'keep' && !isOwner\(who\)[^\n]*b\.danger : u\.danger[^\n]*return send\(res, 403/);
  assert.equal((await req('/api/rooms/bb000001/reply', { aid, pick: 'yes', text: '결정: 네' }, 'terminal')).code, 200, '주인은 됨');
});

test('옛 판은 카드, 새 판은 보고로만 — 새 판이 들어가면 옛 방을 한 번 깨움', async () => {
  setProj({ bundle: true }); wipe(); rooms([['bf000401', '옛'], ['bf000402', '새']]);
  say('bf000401', [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]); const rep = '⏸ 답 필요\n\n! ' + cmd(402)[0] + '\n\n**했어요 라고 답해 주실래요?**';
  await req('/api/asks', { room: 'bf000401', title: '401 넣기', question: '**«했어요»?**', act: true, terminal: cmd(401), line: 'bundle', seq: 401 });
  say('bf000402', [['u', 'x', 0], ['a', rep, 2]]); assert.equal(askOf(await build()).length, 0);
  say('bf000402', [['u', 'x', 0], ['a', rep, 2], ['u', '했어요', 3], ['a', '✅ 완료 — 402 확인', 4]]); await build(); await build();
  assert.deepEqual(board.loadState().queue.map((q) => q.resumeSessionId), [sid('bf000401')]); assert.equal(askOf(await build()).length, 0);
  setProj({});
});

test('위험 여부는 버튼마다 — 선택지·권고 글에만 있어도 그 버튼은 주인만', () => {
  const u = A.ui({ question: '**어느 안으로 할까요?**', options: ['운영 배포 실행', '내일 다시 보기'] });
  assert.deepEqual(u.buttons.map((b) => !!b.danger), [true, false, false]); assert.equal(u.danger, true);
  assert.equal(A.ui({ question: '**이대로 진행할까요?**', recommend: '운영 배포 진행' }).buttons[0].danger, true);
});

test('보고로만 올린 명령(bundle 솔루션) — 새 판 방이 ✅ 면 옛 방을 한 번 깨우고, 그 뒤 옛 번호 보고는 숨지 않음 · 다른 압축 파일 명령은 안 섞임', async () => {
  setProj({ bundle: true }); wipe(); rooms([['be000401', '옛'], ['be000402', '새'], ['be000003', '백업']]);
  const cmdRep = (n) => '⏸ 답 필요\n\n! ' + cmd(n)[0] + '\n\n**했어요 라고 답해 주실래요?**';
  say('be000401', [['u', 'x', 0], ['a', cmdRep(401), 1]]); say('be000402', [['u', 'x', 0], ['a', cmdRep(402), 2]]);
  say('be000003', [['u', 'x', 0], ['a', '⏸ 답 필요\n```\nsudo tar xzf /var/backups/db-3.tar.gz\n```\n**어제 백업으로 되돌릴까요?**', 2]]);
  let d = await build(); const S = (id) => d.rooms.find((r) => r.id === id).status;
  assert.equal(S('be000401').superseded.seq, 402); assert.equal(S('be000003').code, 'waiting', '무관한 질문은 숨지 않음');
  say('be000402', [['u', 'x', 0], ['a', cmdRep(402), 2], ['u', '했어요', 3], ['a', '✅ 완료 — 402 확인', 4]]);
  await build(); await build();
  assert.deepEqual(board.loadState().queue.map((q) => q.resumeSessionId), [sid('be000401')]);
  edit((s) => { s.queue = []; }); say('be000401', [['u', 'x', 0], ['a', cmdRep(401), 6]]);
  d = await build(); assert.equal(S('be000401').code, 'waiting', '이미 들어간 뒤의 보고는 «할 것 없음» 으로 숨기지 않음');
  setProj({});
});

test('묶음은 한 곳 — 열린 카드가 있으면 안 만들고, 끝나면 하나로 한 번 · 버튼은 주인만 · 다른 방엔 «커밋까지만»', async () => {
  setProj({ bundle: { re: 'make-bundle' } }); wipe(); rooms([['bc000001', '가'], ['bc000002', '나'], ['bc000003', '다'], ['bc000402', '묶음']]);
  for (const [i, id] of ['bc000001', 'bc000002', 'bc000003'].entries()) say(id, [['u', 'x', 0], ['a', '✅ 완료\n[묶음 대기] 고침 ' + i, 1]]);
  say('bc000402', [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
  await req('/api/asks', { room: 'bc000402', title: '402 넣기', question: '**«했어요»?**', act: true, terminal: cmd(402), line: 'bundle', seq: 402 });
  let d = await build(), p = d.projects.find((x) => x.key === 'demo'); assert.equal(p.bundle.items.length, 3); assert.equal(p.bundle.open, 402);
  assert.equal((await req('/api/projects/demo/bundle', {})).code, 403); assert.equal((await req('/api/projects/demo/bundle', {}, 'terminal')).code, 409);
  edit((st) => { st.asks = {}; const x = board.bundleQueue(st, { key: 'demo', bundle: true }, { k: 'owner' }); assert.ok(x.ok); assert.ok(!board.bundleQueue(st, { key: 'demo', bundle: true }, { k: 'owner' }).ok, '두 번째는 안 넣음'); });
  const q = board.loadState().queue; assert.equal(q.length, 1); assert.ok(board.LN.soloItem(q[0]), '혼자 도는 일'); assert.match(q[0].task, /하나만 만든다/);
  assert.match(board.bundleNote({ key: 'demo', bundle: true }, board.loadState()), /커밋까지만/); assert.equal(board.bundleNote({ key: 'x' }, {}), '', '묶음을 안 쓰는 솔루션엔 글이 없음');
  board.liveRoomsExport([{ id: 'bc000001', pid: 1, name: '가' }, { id: 'bc000009', pid: 1, name: '/배포 demo' }]);
  const live = JSON.parse(fs.readFileSync(path.join(sb.dir, 'log', 'live-rooms.json'), 'utf8')); assert.deepEqual(live.bundle[cwd].ok, ['bc000009']);
  setProj({});
});

test('같은 화면을 다루는 두 방 — 한 번 묻고, 묶으면 뒤 방이 멈춘 뒤 앞 방으로 넘김 · 다음 일 고를 때도 피함', async () => {
  setProj({ parallel: 'auto' }); wipe(); rooms([['bd000001', '업무 화면 기본 탭 정하기', 'busy'], ['bd000002', '업무 화면 기본 탭 순서']]);
  say('bd000001', [['u', 'x', 0]]); say('bd000002', [['u', '순서 바꿔', 0], ['a', '⏸ 답 필요\n**앞으로 옮길까요?**', 1]]);
  const d = await build(), c = d.asks.filter((a) => a.kind === 'pair'); assert.equal(c.length, 1); assert.match(c[0].question, /기본|업무/);
  assert.equal((await req('/api/asks/' + c[0].aid + '/pair', { merge: true })).code, 403);
  assert.equal((await req('/api/asks/' + c[0].aid + '/pair', { merge: true }, 'terminal')).code, 200);
  let st = board.loadState(); assert.equal(st.pairs['bd000001|bd000002'].state, 'merge'); assert.match(JSON.stringify(st.queue), /다른 방에 묶음/);
  assert.equal((await build()).asks.filter((a) => a.kind === 'pair').length, 0, '다시 묻지 않음');
  // 하던 차례의 보고(정리 전)로는 안 넘김 — 정리 글을 읽고 낸 보고여야
  edit((s) => { s.queue = []; s.pairs['bd000001|bd000002'].mergeAt = new Date(Date.now() - 1000).toISOString(); });
  fs.appendFileSync(path.join(tdir, sid('bd000002') + '.jsonl'), JSON.stringify({ type: 'assistant', timestamp: new Date().toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: '✅ 순서 반쯤 고침' }], stop_reason: 'end_turn' } }) + '\n');
  await board.mergeTick(await build(), JSON.parse(fs.readFileSync(PJ, 'utf8')), Date.now());
  assert.equal(board.loadState().pairs['bd000001|bd000002'].state, 'merge'); assert.ok(!board.loadState().completed[sid('bd000002')], '커밋 전에 멈추지 않음');
  fs.appendFileSync(path.join(tdir, sid('bd000002') + '.jsonl'), JSON.stringify({ type: 'assistant', timestamp: new Date(Date.now() + 1000).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: '🕓 나중에 — 다른 방에 묶음\n커밋 abc' }], stop_reason: 'end_turn' } }) + '\n');
  { const s2 = board.loadState(); board.queueLaterRooms((await build()).rooms, s2, Date.now()); assert.equal(s2.queue.filter((x) => x.resumeSessionId === sid('bd000002')).length, 0, '넘기는 중인 방을 다시 깨우지 않음'); }
  await board.mergeTick(await build(), JSON.parse(fs.readFileSync(PJ, 'utf8')), Date.now());
  st = board.loadState(); assert.equal(st.queue.length, 1); assert.equal(st.queue[0].resumeSessionId, sid('bd000001')); assert.ok(st.completed[sid('bd000002')]);
  assert.equal(A.sameTopic('버튼 색 고치기', '안내 글 고치기'), null); assert.equal(board.LN.pick([{ q: { qid: 'a' }, topic: '업무 화면' }, { q: { qid: 'b' }, touch: { paths: ['z'], sure: true } }], [], 9).q.qid, 'b');
});

test('같은 화면 카드 — 폴더만 겹치면 안 묻고, 앞뒤가 바뀌어도·묶는 중에도 다시 안 물음 · 자리가 없어 못 전한 묶기는 취소 안 함', async () => {
  const pairs = async () => (await build()).asks.filter((a) => a.kind === 'pair');
  const two = [['be000001', 'Drive 반영 켜기', 'busy'], ['be000002', '드라이브 원본 연결 설계', 'busy']];
  setProj({ parallel: 'auto' }); wipe({ pairs: {}, laneRooms: { be000001: { touch: ['docs', 'src/services'] }, be000002: { touch: ['docs'] } } }); rooms(two);
  for (const n of ['be000001', 'be000002', 'be000003']) say(n, [['u', 'x', 0]]);
  assert.equal((await pairs()).length, 0, '폴더만 겹침');
  edit((s) => { s.asks.askold1 = { aid: 'askold1', kind: 'pair', pair: ['be000001', 'be000002'], project: 'demo', title: 't', question: '**묶을까요?**', options: [], terminal: [], createdAt: new Date().toISOString() }; });
  assert.equal((await pairs()).length, 0, '이미 떠 있던 헛카드도 빠짐');
  // 다른 솔루션 이름은 겹친 낱말로 안 셈
  { const pj = JSON.parse(fs.readFileSync(PJ, 'utf8')); fs.writeFileSync(PJ, JSON.stringify(pj.concat({ key: 'workapp', name: 'WorkApp', dir: '/none' })));
    rooms([['be000001', 'WorkApp 겹친 두 방 묶기 · 반복 표시 해결', 'busy'], ['be000002', 'WorkApp 배포 안내 의미 설명 · 반복 표시 확인', 'busy']]);
    assert.equal((await pairs()).length, 0, '솔루션 이름'); fs.writeFileSync(PJ, JSON.stringify(pj)); }
  // 앞뒤만 바뀐 같은 두 방
  rooms([['be000001', '업무 화면 기본 탭 정하기', 'busy'], ['be000002', '업무 화면 기본 탭 순서', 'busy']]);
  edit((s) => { s.pairs = { 'be000002|be000001': { at: new Date().toISOString(), state: 'done' }}; });
  assert.equal((await pairs()).length, 0, '앞뒤가 바뀌어도 안 물음');
  edit((s) => { s.pairs = {}; }); assert.equal((await pairs()).length, 1);
  // 묶는 중인 방은 셋째 방과도 안 물음
  rooms([['be000001', '업무 화면 기본 탭 정하기', 'busy'], ['be000002', '업무 화면 기본 탭 순서', 'busy'], ['be000003', '업무 화면 기본 탭 색', 'busy']]);
  const long = new Date(Date.now() - 3 * 3600e3).toISOString(), PJS = () => JSON.parse(fs.readFileSync(PJ, 'utf8'));
  edit((s) => { s.asks = {}; s.pairs = { 'be000001|be000002': { at: long, state: 'merge', mergeAt: long } }; s.queue = [{ qid: 'replyx', project: 'demo', title: '묶기 전 정리', resumeSessionId: sid('be000002'), task: '멈춰 줘', createdAt: long }]; });
  assert.deepEqual((await pairs()).filter((a) => a.pair.includes('be000001') || a.pair.includes('be000002')), []);
  await board.mergeTick(await build(), PJS(), Date.now());
  assert.equal(board.loadState().pairs['be000001|be000002'].state, 'merge', '대기열에 있는 동안은 취소 안 함');
  edit((s) => { s.queue = []; }); await board.mergeTick(await build(), PJS(), Date.now());
  assert.equal(board.loadState().pairs['be000001|be000002'].state, 'merge', '전한 때부터 2시간');
  await board.mergeTick(await build(), PJS(), Date.now() + 3 * 3600e3);
  assert.equal(board.loadState().pairs['be000001|be000002'].state, 'done');
});

test('같은 질문을 두 방이 그대로 올린 것만 한 장', () => {
  const q = { project: 'demo', title: '상품 4건 옮기기', question: '창고 상품 네 건을 새 분류로 옮기는 일 사진 이름 가격 재고 확인 끝\n**상품 4건을 옮길까요?**' };
  assert.ok(board.sameAsk({ ...q, room: 'a' }, { ...q, room: 'b' })); assert.ok(!board.sameAsk({ ...q, room: 'a' }, { ...q, room: 'b', question: '**분류 이름을 바꿀까요?**' }));
});

test('줄을 안 적은 서버 — 가장 새 카드에서 한 번 묻고, «네» 면 그 모양만 접음 · «아니요»·바꾸기 · 주인만', async () => {
  setProj({}); wipe({ lineSay: {} }); rooms([['bf000401', '기본 탭'], ['bf000402', '내 업무 탭'], ['bf000012', '복원 가'], ['bf000013', '복원 나']]);
  for (const id of ['bf000401', 'bf000402', 'bf000012', 'bf000013']) say(id, [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
  const put = (n, c, o) => req('/api/asks', Object.assign({ room: 'bf000' + n, title: n + ' 넣기', question: '**«했어요» 라고 답해 주실래요?**', act: true, terminal: c || cmd(+n) }, o));
  await put('401');
  assert.ok(askOf(await build()).every((a) => !a.lineAsk), '한 장이면 안 물음');
  await put('401', cmd(400)); assert.ok(askOf(await build()).every((a) => !a.lineAsk), '같은 방이 번호를 바꿔 다시 올린 것은 안 셈');
  await put('401'); await put('402');
  await put('012', ['sudo /usr/local/sbin/restore /b/12.tar']); await put('013', ['sudo /usr/local/sbin/restore /b/13.tar']);
  let q = askOf(await build()); assert.equal(q.length, 4, '답 전엔 아무것도 안 숨김');
  const by = (n) => q.find((a) => a.room === 'bf000' + n), L = by('402').lineAsk; assert.deepEqual(L.seqs, [401, 402]); assert.equal(by('401').lineAsk, undefined); assert.ok(by('013').lineAsk);
  assert.equal((await req('/api/line-say', { project: 'demo', shape: L.shape, yes: true })).code, 403, '방은 못 누름');
  assert.equal((await req('/api/line-say', { project: 'demo', shape: L.shape, yes: true }, 'terminal')).code, 200);
  let d = await build(); q = askOf(d);
  assert.deepEqual(q.map((a) => a.room).sort(), ['bf000012', 'bf000013', 'bf000402'], '그 모양만 접힘'); assert.equal(by('402').lineAsk, undefined); assert.equal(by('402').older[0].seq, 401);
  assert.equal(d.rooms.find((r) => r.id === 'bf000401').status.superseded.seq, 402);
  assert.deepEqual(d.projects.find((p) => p.key === 'demo').lineSay, [{ shape: L.shape, yes: true }]);
  const no = await put('401'); assert.equal(no.code, 409); assert.match(no.j.message, /402번이 더 새 것.*번호 명령/s);
  assert.notEqual(board.bundleNote({ key: 'demo' }, board.loadState()), '', '새 방은 커밋까지만');
  const keep = board.loadState().asks[by('402').aid]; edit((st) => { delete st.asks[keep.aid]; });
  assert.ok(askOf(await build()).some((a) => a.room === 'bf000401'), '402 가 빠지면 401 이 다시'); edit((st) => { st.asks[keep.aid] = keep; });
  // 바꾸기 — 따로 보기로
  await req('/api/line-say', { project: 'demo', shape: L.shape, yes: false }, 'terminal'); q = askOf(await build());
  assert.equal(q.length, 4); assert.equal(by('402').lineAsk, undefined, '«아니요» 뒤 다시 안 물음'); assert.equal((await put('401')).code, 200);
  // projects.json 에 값이 있으면 안 물음
  setProj({ bundle: false }); edit((st) => { st.lineSay = {}; }); assert.ok(askOf(await build()).every((a) => !a.lineAsk));
  assert.equal((await req('/api/line-say', { project: 'demo', shape: L.shape, yes: true }, 'terminal')).code, 409);
  setProj({});
});

test('⏸ 보고로만 올린 명령 둘(다른 서버 사진 모양) — 묻고, «네» 면 접고, 새 판이 들어가면 옛 방을 한 번 깨움', async () => {
  setProj({}); wipe({ lineSay: {} }); rooms([['ca000401', '기본 탭'], ['ca000402', '내 업무 탭']]);
  const rp = (n) => '⏸ 답 필요\n\n' + n + ' 묶음을 시험 서버에 올려 주세요\n\n' + cmd(n)[0] + '\n\n**명령을 넣고 «했어요» 라고 답해 주실래요?**';
  for (const [i, n] of [401, 402].entries()) say('ca000' + n, [['u', 'x', 0], ['a', rp(n), 1 + i]]);
  let d = await build(); const R = (n) => d.rooms.find((r) => r.id === 'ca000' + n);
  assert.deepEqual(R(402).lineAsk.seqs, [401, 402]); assert.equal(R(401).status.code, 'waiting');
  await req('/api/line-say', { project: 'demo', shape: R(402).lineAsk.shape, yes: true }, 'terminal');
  d = await build(); assert.equal(R(401).status.superseded.seq, 402); assert.equal(R(402).older[0].seq, 401); assert.equal(R(402).lineAsk, undefined);
  say('ca000402', [['u', 'x', 0], ['a', rp(402), 2], ['u', '했어요', 3], ['a', '✅ 완료 — 402 확인', 4]]); await build(); await build();
  assert.deepEqual(board.loadState().queue.map((q) => q.resumeSessionId), [sid('ca000401')]);
});

test('작은 일 묶기 — 넣은 사람이 다른 일은 한 방에 안 묶음', () => {
  const q = (qid, u) => ({ qid, project: 'demo', title: qid, task: '문구 고치기 ' + qid, by: u ? { user: u } : undefined });
  const st = { queue: [q('a', 'kim'), q('b', 'lee'), q('c', 'kim'), q('d')] }, P = { key: 'demo', dir: cwd, batch: 4 };
  assert.deepEqual(board.withBatch(st, P, st.queue[0], () => true).batch.map((x) => x.qid), ['a', 'c']);
  assert.equal(board.withBatch(st, P, st.queue[1], () => true).batch, undefined);
});

test('묶음 대기 — 번호 명령이 들어가면 그 앞에 기다리던 것은 저절로 빠지고(되돌리기 됨), 그 뒤 것은 남음', async () => {
  const at = (m) => new Date(Date.now() - m * 6e4).toISOString(), w = (n, m) => ({ name: n, items: [n], at: at(m) });
  const P = { key: 'demo', bundle: true }, st = { queue: [], asks: {}, roomMeta: {}, askLines: { 'demo|b': { state: 'done', seq: 406, at: at(5), madeAt: at(20), rooms: [] } }, bundles: { demo: { seen: {}, waits: { a1: w('쪽 번호', 60), a2: w('세부 정리', 30), a3: w('늦게 커밋', 10) } } } };
  const R = (id, t, m) => ({ id, sessionId: id, kind: 'background', project: 'demo', lastReport: t, lastReportAt: Date.now() - m * 6e4 });
  board.bundleTick(st, [], () => P, Date.now());
  assert.deepEqual(Object.keys(st.bundles.demo.waits), ['a3']); assert.equal(st.bundles.demo.went.length, 2); assert.equal(st.bundles.demo.went[0].seq, 406);
  board.bundleTick(st, [R('a3', '⏸ 답 필요', 3)], () => P, Date.now()); assert.ok(st.bundles.demo.waits.a3, '끝났다는 보고가 아니면 그대로');
  board.bundleTick(st, [R('a3', '✅ 완료\n묶음이 서버에 반영됐습니다', 1)], () => P, Date.now());
  assert.deepEqual(st.bundles.demo.waits, {}); const v = board.bundleView(P, st); assert.equal(v.items.length, 0); assert.equal(v.went.length, 3);
  st.bundles.demo.waits.a1 = Object.assign(w('쪽 번호', 60), { kept: true }); board.bundleTick(st, [], () => P, Date.now()); assert.ok(st.bundles.demo.waits.a1, '«아직이에요» 로 되돌린 것은 다시 안 뺌');
});

test('끝남 카드 — 이미 완료 처리한 다른 방 일의 확인 주소는 뺌', () => {
  wipe(); edit((s) => { s.completed = { zz: { id: 'zz000001', sessionId: 'zz', name: '쪽 번호', project: 'demo', confirmedAt: new Date().toISOString(), report: '✅ 완료\n## 확인할 곳\n- https://dev.example.com/req — 아래 쪽 번호가 10개까지 나오는지' } }; });
  const a = { project: 'demo', room: 'zz000002' };
  board.doneWatchFill(a, { sessionId: 'none', cwd: '/none', lastReport: '✅ 완료\n## 확인할 곳\n- https://dev.example.com/req — 줄을 펼쳐 상태·메모가 모였는지\n- https://dev.example.com/req?p=2 — 다른 화면\n' });
  assert.equal(a.links.length, 2);
  const b = { project: 'demo', room: 'zz000002' };
  board.doneWatchFill(b, { sessionId: 'none', cwd: '/none', lastReport: '✅ 완료\n## 확인할 곳\n- https://dev.example.com/a — 줄 펼치기\n- https://dev.example.com/req — 쪽 번호가 숫자 10개까지 나오는지 확인\n' });
  assert.deepEqual(b.links.map((l) => l.url), ['https://dev.example.com/a']);
});

test('서버 창에서 바로 넣어 답이 안 온 번호 — 방이 «406번 반영됐다» 고 ✅ 하면 들어간 것으로 세고 묶음 대기도 비움', async () => {
  for (const [t, want] of [['✅ 완료 — 406 묶음이 시험 서버에 반영됐습니다(12-29 20:58).', true], ['✅ #406 is in', true], ['✅ 406 묶음을 만들었습니다', false], ['✅ 406번은 아직 반영됐는지 모릅니다', false], ['✅ 1406 반영됐습니다', false], ['⏸ 406 반영됐습니다', false], ['✅ 406번은 이미 들어갔습니다 — 넣지 않았습니다', false], ['✅ 406번이 반영되면 확인합니다', false], ['✅ 405 는 반영됐습니다. 406 은 다음에 넣습니다', false], ['✅ 406 묶음 만들었습니다. 405 반영됐습니다', false], ['✅ 406 묶음을 만들었고 405 는 반영됐습니다', false], ['✅ 파일 406개에 적용됐습니다', false], ['✅ server.js:406 고침이 반영됐습니다', false], ['✅ 406 반영됐는지 확인 필요', false], ['✅ 406 반영됐나요?', false], ['✅ 406 은 민수 님이 넣으면 반영 완료', false], ['✅ 406 묶음 적용 완료 예정', false], ['✅ 406 will be applied', false], ['✅ 완료\n- 묶음 406번이 서버에 들어갔습니다. 다음은 407', true]]) assert.equal(A.saysIn(t, 406), want, t);
  setProj({ bundle: true }); wipe(); rooms([['bf000406', '세부 정리']]);
  const ago = (m) => new Date(Date.now() - m * 6e4).toISOString();
  say('bf000406', [['u', 'x', 0], ['a', '✅ 완료 — 406 묶음이 시험 서버에 반영됐습니다', 1]]);
  edit((s) => { s.askLines = { 'demo|b': { seq: 406, room: 'bf000406', rooms: ['bf000406'], rejected: {}, state: 'open', aid: 'gone', at: ago(6e3), madeAt: ago(6e3) } };
    s.bundles = { demo: { seen: {}, waits: { r1: { name: '문서', items: ['a'], at: ago(7e3) }, r2: { name: '쪽 번호', items: ['b'], at: ago(7e3) } } } }; });
  await build(); await build(); const st = board.loadState();
  assert.equal(st.askLines['demo|b'].state, 'done'); assert.deepEqual(st.bundles.demo.waits, {}); assert.equal(st.bundles.demo.went.length, 2);
});

const line2 = async (id, o) => {   // 401(옛)·402(새) 두 방이 카드를 올린 채
  setProj({}); wipe({ lineSay: {} }); rooms([[id + '0401', '옛 판 방'], [id + '0402', '새 판 방']]);
  for (const n of [401, 402]) { say(id + '0' + n, [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]); await put2(id, n, (o || {})[n]); }
};
const put2 = (id, n, o) => req('/api/asks', Object.assign({ room: id + '0' + n, title: n + ' 넣기', question: '**«했어요» 라고 답해 주실래요?**', act: true, terminal: cmd(n) }, o));
const more = (id, w, t, s) => fs.appendFileSync(path.join(tdir, sid(id) + '.jsonl'), JSON.stringify({ type: w, timestamp: new Date(Date.now() + s * 1000).toISOString(), message: w === 'user' ? { role: 'user', content: t } : { role: 'assistant', content: [{ type: 'text', text: t }], stop_reason: 'end_turn' } }) + '\n');
const B = (n) => ({ line: 'bundle', seq: n });

test('새 번호 방이 ✅ 여도 «안 넣음» 이면 들어간 것이 아님 — 옛 카드가 남고 옛 방을 안 깨우며 다시 올릴 수 있음', async () => {
  for (const [id, ans, rep] of [['cb00', '안 넣기로 했어', '✅ 넣지 않고 닫음'], ['cb01', '402는 취소할게', '✅ 완료 — 확인했습니다'], ['cb02', '했어요', '✅ 완료 — 402번은 서버에 안 들어감']]) {
    await line2(id, { 401: B(401), 402: B(402) });
    more(id + '0402', 'user', ans, 1); await build(); more(id + '0402', 'assistant', rep, 3); await build(); await build();
    const st = board.loadState(); assert.equal(st.askLines['demo|bundle'].state, 'closed', rep); assert.equal(st.queue.length, 0, rep);
    assert.deepEqual(askOf(await build()).map((a) => a.seq), [401], rep); assert.equal((await put2(id, 401, B(401))).code, 200, rep);
  }
});

test('보통 ✅ 보고면 들어간 것 · 아리송하면 그 방에 한 번만 묻고 그 답으로 정함', async () => {
  for (const [id, ans, rep] of [['cc00', '했어요', '✅ 완료 — 402 확인'], ['cc01', '했어요', '✅ 완료 — 마무리'], ['cc02', '했어요', '✅ 완료 — 402 확인 · 운영에는 반영하지 않음']]) {
    await line2(id, { 401: B(401), 402: B(402) });
    more(id + '0402', 'user', ans, 1); await build(); more(id + '0402', 'assistant', rep, 3); await build();
    assert.equal(board.loadState().askLines['demo|bundle'].state, 'done', rep); assert.deepEqual(board.loadState().queue.map((q) => q.resumeSessionId), [sid(id + '0401')], rep);
  }
  for (const [id, back, want, left] of [['cd00', '✅ 402번이 서버에 들어갔습니다', 'done', []], ['cd01', '✅ 402번은 서버에 넣지 않았습니다', 'closed', [401]], ['cd02', '✅ 완료', 'closed', [401]]]) {
    await line2(id, { 401: B(401), 402: B(402) });
    more(id + '0402', 'user', '무엇이 바뀌는 거야?', 1); await build(); more(id + '0402', 'assistant', '✅ 완료 — 설명드렸습니다', 3); await build(); await build();
    let st = board.loadState(); assert.equal(st.askLines['demo|bundle'].state, 'pending'); assert.deepEqual(st.queue.map((q) => q.resumeSessionId), [sid(id + '0402')], '새 판 방에 한 번만 물음'); assert.match(st.queue[0].task, /402번/);
    const ask = st.queue[0].task; edit((s) => { s.queue = []; s.askLines['demo|bundle'].at = new Date(Date.now() + 4000).toISOString(); });
    more(id + '0402', 'user', ask, 5); more(id + '0402', 'assistant', back, 6); await build();
    st = board.loadState(); assert.equal(st.askLines['demo|bundle'].state, want, back); assert.deepEqual(st.queue.map((q) => q.resumeSessionId), want === 'done' ? [sid(id + '0401')] : [], back);
    assert.deepEqual(askOf(await build()).map((a) => a.seq), left, back);
  }
});

test('줄을 적은 카드와 안 적은 카드가 섞임 — «네» 면 하나만, «따로» 로 바꾸면 처음처럼', async () => {
  for (const [id, o] of [['ce00', { 401: B(401) }], ['ce01', { 402: B(402) }], ['ce02', { 401: { line: 'deploy', seq: 401 } }], ['ce03', { 402: { line: 'deploy', seq: 402 } }]]) {
    await line2(id, o); const shape = A.guessLine(cmd(402)).line, was = JSON.stringify(board.loadState().askLines);
    await req('/api/line-say', { project: 'demo', shape, yes: true }, 'terminal');
    assert.equal(askOf(await build()).length, 1, id + ' 하나만'); assert.notEqual(board.bundleNote({ key: 'demo' }, board.loadState()), '');
    await req('/api/line-say', { project: 'demo', shape, yes: false }, 'terminal');
    assert.equal(askOf(await build()).length, 2, id + ' 다시 따로'); assert.equal(JSON.stringify(board.loadState().askLines), was, id + ' 기록도 처음처럼');
    assert.equal(board.bundleNote({ key: 'demo' }, board.loadState()), '', id + ' 새 방 «커밋까지만» 안내 없음');
    assert.equal((await put2(id, 401, o[401])).code, 200, id + ' 옛 번호 다시 올리기');
  }
});

test('«네» 뒤에 줄 이름을 적은 카드가 와도 같은 줄 — 이름은 아무거나', async () => {
  for (const [id, line] of [['cf00', 'deploy'], ['cf01', 'bundle']]) {
    await line2(id); const shape = A.guessLine(cmd(402)).line; await req('/api/line-say', { project: 'demo', shape, yes: true }, 'terminal');
    rooms([[id + '0401', 'a'], [id + '0402', 'b'], [id + '0403', 'c'], [id + '0400', 'd']]); for (const n of [403, 400]) say(id + '0' + n, [['u', 'x', 0], ['a', '⏸ 답 필요', 1]]);
    assert.equal((await put2(id, 400, { line, seq: 400 })).code, 409, '더 새 번호가 있음');
    assert.equal((await put2(id, 403, { line, seq: 403 })).code, 200);
    const q = askOf(await build()); assert.deepEqual(q.map((a) => a.seq), [403]); assert.deepEqual(q[0].older.map((x) => x.seq).sort(), [401, 402]);
    await req('/api/line-say', { project: 'demo', shape, yes: false }, 'terminal'); assert.equal(askOf(await build()).length, 3);
  }
});

test('«이미 적용됐어요» 는 거절이 아님 — 서버가 안 넣었다는 출력만 거절', () => {
  for (const t of ['이미 적용됐어요', '이미 들어갔어요', '402 는 이미 반영되었습니다', 'already applied', 'It is already deployed']) assert.ok(!A.rejected(t), t);
  for (const t of ['넣지 않았습니다: 398 은 이미 들어갔습니다', '398 already applied — skipping', 'already deployed, nothing to do', 'refused: old base', 'Refusing to apply 398']) assert.ok(A.rejected(t), t);
});

test('보고와 답으로 «들어갔나» 가르기 — 표', () => {
  for (const [rep, says, want] of [
    ['✅ 넣지 않고 닫음', [], 'out'], ['✅ 완료 — 402 확인', [], 'in'], ['✅ 완료 — 402 확인', ['했어요'], 'in'], ['✅ 완료', ['넣기로 했어'], 'ask'], ['✅ 완료', ['안 해도 돼'], 'out'], ['✅ 완료', ['했어요. 401 은 안 했어'], 'ask'],
    ['✅ 완료 — 401 은 넣지 않고 402 만 넣음', ['네'], 'in'], ['✅ 완료 — 402 확인', ['이게 뭐야?'], 'ask'], ['✅ 완료\n운영에는 아직 반영하지 않았습니다', ['했어요'], 'in'], ['✅ 완료\n- 402 묶음은 취소', ['알겠어'], 'out'], ['✅ 완료 — 402 를 다시 넣지 않아도 됩니다', ['했어요'], 'in'],
    ['✅ Done — 402 was not applied', ['ok'], 'out'], ['✅ Done — 402 verified', ['done'], 'in'], ['✅ Done', ["don't apply it"], 'out'], ['⏸ 답 필요', ['했어요'], 'out'], ['✅ 완료 — 402 가 들어간 것을 읽기로 확인', ['이게 뭐야?'], 'in'], ['✅ 402 가 들어간 것을 확인해 주세요', ['이게 뭐야?'], 'ask'],
  ]) assert.equal(A.wentIn(rep, 402, says), want, rep + ' / ' + says);
});

test('묶음을 만든 방이 «넣지 않고 닫음» — 기다리던 일은 다시 묶음 대기로', () => {
  const at = (m) => new Date(Date.now() - m * 6e4).toISOString(), P = { key: 'demo', bundle: true };
  const S = (state) => ({ queue: [], asks: {}, roomMeta: {}, askLines: state ? { 'demo|b': { state, seq: 402, room: 'm1', aid: 'gone', at: at(5), madeAt: at(20), rooms: ['m1'] } } : {}, bundles: { demo: { seen: {}, waits: {}, built: { a1: { room: 'm1', name: '가', items: ['가'], since: at(60), at: at(20) } } } } });
  const R = (t) => [{ id: 'm1', sessionId: 'm1', kind: 'background', project: 'demo', lastReport: t, lastReportAt: Date.now() - 6e4 }];
  for (const [state, t, where] of [['closed', '✅ 넣지 않고 닫음', 'waits'], [null, '✅ 넣지 않고 닫음', 'waits'], ['pending', '✅ 완료', 'built'], [null, '✅ 완료', 'went'], ['done', '✅ 완료', 'went']]) {
    const st = S(state); board.bundleTick(st, R(t), () => P, Date.now()); const b = st.bundles.demo;
    assert.equal(b.waits.a1 ? 'waits' : (b.built || {}).a1 ? 'built' : (b.went || []).some((w) => w.room === 'a1') ? 'went' : 'none', where, state + ' ' + t);
  }
});
