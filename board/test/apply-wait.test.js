'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const A = require('../apply');
const { loadBoard } = require('./sandbox');

// 앞 시험의 버튼이 0.3초 뒤로 예약한 대기열 처리가 다음 시험 도중에 돌면, 옛 방 목록을 든 채 새 상태에 되묻기를 넣음(40번에 1번 «2건») — 여기선 대기열 처리를 안 쓰므로 예약하지 않는다
const { board, sb } = loadBoard({ config: { team: { memberAnswers: 'project', members: [{ user: 'mem', name: '팀원', role: 'member', projects: ['demo'] }, { user: 'rev', name: '검토', role: 'reviewer', projects: ['demo'] }] } } });
const later = global.setTimeout; global.setTimeout = (fn, ...a) => (fn === board.queueTick ? { unref() {} } : later(fn, ...a));
test.beforeEach(() => board.buildBoard());   // 만드는 중이던 화면이 끝난 뒤에 상태를 바꿈
test.after(() => { delete process.env.FAKE_AGENTS; sb.cleanup(); });
const cwd = path.join(sb.root, 'proj'), PJ = path.join(sb.home, 'dev-server', 'projects.json');
const setProj = (x) => fs.writeFileSync(PJ, JSON.stringify([Object.assign({ key: 'demo', name: 'Demo', dir: cwd, stateFile: 'session-state.md' }, x)]));
const tdir = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-')); fs.mkdirSync(tdir, { recursive: true });
const sid = (id) => id + '-0000-0000-0000-000000000000', T0 = Date.now() - 3600e3, iso = (m) => new Date(T0 + m * 60e3).toISOString();
const say = (id, lines) => fs.writeFileSync(path.join(tdir, sid(id) + '.jsonl'), [JSON.stringify({ type: 'user', timestamp: iso(0), message: { role: 'user', content: '색을 바꿔 줘' } }),
  JSON.stringify({ type: 'assistant', timestamp: iso(0.1), message: { role: 'assistant', content: [{ type: 'tool_use', id: 't1', name: 'Edit', input: { file_path: cwd + '/a.js' } }] } }), JSON.stringify({ type: 'user', timestamp: iso(0.2), message: { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'ok' }] } })]
  .concat(lines.map(([w, t, m]) => JSON.stringify({ type: w === 'u' ? 'user' : 'assistant', timestamp: iso(m), message: { role: w === 'u' ? 'user' : 'assistant', content: w === 'u' ? t : [{ type: 'text', text: t }], stop_reason: 'end_turn' } }))).join('\n') + '\n');
const rooms = (...l) => { process.env.FAKE_AGENTS = JSON.stringify(l.map(([id, name], i) => ({ id, kind: 'background', sessionId: sid(id), cwd, name, status: 'idle', startedAt: T0 - 1000 + i }))); };
const edit = (f) => { const s = board.loadState(); f(s); board.saveState(s); };
const wipe = (x) => edit((s) => Object.assign(s, { asks: {}, queue: [], askLines: {}, askTerm: {}, roomMeta: {}, bundles: {}, pairs: {}, qStarted: {}, completed: {}, paused: { all: { at: iso(0) } }, applySince: iso(-9), applyLive: iso(-9), leftLive: iso(-9), waitLive: iso(-9) }, x));
const build = async () => { for (let i = 0; i < 2; i++) { board.resetAgentsCache(); edit(() => {}); await board.buildBoard(); } board.resetAgentsCache(); return board.buildBoard(); };
const room = (d, id) => d.rooms.find((r) => r.id === id);
let port;
const req = (p, body, sock) => new Promise((ok, no) => {
  const as = /^as:/.test(sock || '') ? { 'x-test-sock': 'tunnel', cookie: 'sb_sess_8800=' + encodeURIComponent(board.auth.createSession(sock.slice(3), 'tunnel', true)) } : { 'x-test-sock': sock || 'terminal' };
  const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { ...as, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
    (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
  pr.on('error', no); pr.end(JSON.stringify(body));
});
test.before(() => new Promise((r) => board.server.listen(0, '127.0.0.1', () => { port = board.server.address().port; r(); })));
test.after(() => { board.server.closeAllConnections(); board.server.close(); });
const REP = '✅ 완료 — 대시보드의 «처리 중인 요청이 없습니다» · «지금 바로 할 일이 없습니다» 안내에서 초록색을 뺐습니다. 시험 서버에는 아직 안 올라갔습니다.\n\n확인할 곳\n- https://dev.example.com/ops/ — 반영 뒤 «처리 중» 카드의 안내가 회색 글자인지';

test('판정 — 걸려야 할 것과 걸리면 안 되는 것', () => {
  const why = (t, o) => (A.check('✅ 완료\n가\n나\n' + t, Object.assign({ task: '바꿔 줘' }, o)) || {}).why;
  for (const t of ['시험 서버에는 아직 안 올라갔습니다.', '커밋했고 아직 개발서버에 반영되지 않았습니다.', '테스트 서버는 아직 반영 전입니다.', '- https://dev.example.com/a — 반영 뒤 회색인지', 'It is not deployed to the test server yet.', "It isn't live on the dev server yet."]) assert.equal(why(t), 'wait', t);
  for (const t of ['운영 서버에는 아직 안 올라갔습니다.', '운영 반영: 다음 배포 때', '공개판에는 아직 안 올라갔습니다.', '«시험 서버에는 아직 안 올라갔습니다» 줄을 읽습니다.', '첨부 칸에 넣었지만 서버에 아직 올라가지 않은 파일은 남지 않습니다.', '시험 서버에 올렸습니다.', '서버에서 아직 확인하지 못했습니다.', '```\n시험 서버에는 아직 안 올라갔습니다\n```', '- https://dev.example.com/a — 운영 반영 뒤 확인']) assert.equal(why(t), undefined, t);
  assert.equal(A.check('✅ 고쳤습니다. 아직 반영 전입니다.', { task: '바꿔 줘' }).why, 'wait', '첫 줄은 서버 이름이 없어도');
  assert.equal(why('운영 반영: 다음 배포 때.\n\n**확인할 곳**\n- https://dev.example.com/dashboard — 적용한 뒤 «준비 끝» 띠, «나중에»를 누른 뒤 체크리스트의 «세팅 초안 만들기» 줄을 보시면 됩니다. [as=owner ws=1]'), undefined);
  assert.equal(A.check('✅ 완료 — 이 경우엔 안 멈추고 있어서 고쳤습니다.\n\n**⚠ WorkApp는 아직 배포되지 않았습니다. «운영 배포»를 한 번 더 눌러야 나갑니다.** 검증하던 방이 코드를 고쳤기 때문입니다.', { task: '바꿔 줘' }), null);
  assert.equal(A.check('✅ 완료 — 1장 그대로 둠\n- 오늘 서버를 다시 봤는데 아직 올라가지 않았습니다. 메모리 8GB 입니다.', { task: '점검' }), null, '요금제 얘기 (방 9b0696a0)');
  assert.equal(why('이 일은 개발서버에서는 끝났지만 아직 커밋되지 않아 이번 배포에 들어가지 않습니다.'), undefined, '운영 배포에서 빠진 것 (방 115c37a4)');
  assert.equal(A.check('✅ 색을 고쳤지만 아직 안 올라갔습니다.', { task: '바꿔 줘' }).why, 'wait');
  for (const t of ['- https://dev.example.com/a — 적용 뒤 회색인지', '- https://dev.example.com/a — 적용된 뒤 회색인지', '- https://dev.example.com/a — 반영한 뒤 회색인지']) assert.equal(why(t), 'wait', t);
  assert.equal(A.check('✅ «운영 현황» 칸을 고쳤습니다. 시험 서버에는 아직 안 올라갔습니다.', { task: '바꿔 줘' }).why, 'wait', '서버 이름이 있으면 같은 줄의 운영 말과 무관');
  assert.equal(why('시험 서버에는 아직 안 올라갔습니다.\n[반영] 끝남 — 시험 서버'), undefined, '[반영] 줄이 이김');
  assert.equal(why('[반영] 나중에 — 담당자 · 403 묶음', { bundle: true }), 'wait'); assert.equal(why('[반영] 나중에 — 다음 배포 때'), undefined);
  assert.equal(why('고쳤습니다.', { bundle: true, edited: true }), 'wait', '반영 단계가 있는데 카드·묶음·[반영] 이 없음'); assert.equal(why('고쳤습니다.', { bundle: true, edited: true, cards: ['sudo x'] }), undefined); assert.equal(why('고쳤습니다.', { edited: true }), undefined);
});

test('판정 — 서버 이름 없는 한마디 · 운영 말이 섞인 문장 · 긴 줄에서 멈추지 않음 (0.7.10 뒤)', () => {
  const why = (t) => (A.check(t, { task: '바꿔 줘' }) || {}).why;
  for (const t of ['✅ Done — updated the colour. It is not live yet.', "✅ Done — new header.\nIt isn't live yet.", '✅ 완료 — 버튼 색\n아직 안 올라갔습니다.', '✅ 버튼 색을 고쳤습니다.\n화면에는 아직 안 올라갔습니다.', '✅ 완료\n가\n나\n시험 서버에는 아직 반영되지 않았고 운영은 다음 배포 때', '✅ 완료\n가\n나\n운영은 다음 배포 때고, 시험 서버에는 아직 안 올라갔습니다.']) assert.equal(why(t), 'wait', t);
  for (const t of ['✅ 운영 배포 준비\n아직 안 올라갔습니다.', '✅ 완료 — 1장 그대로 둠\n요금제가 아직 올라가지 않았습니다.', '✅ 완료\n가\n나\n아직 안 올라갔습니다.', '✅ 완료\n가\n나\n시험 서버에는 올렸고 운영 서버에는 아직 안 올라갔습니다.', '✅ 완료\n가\n나\n시험 서버에 반영했지만, 운영은 아직 반영되지 않았습니다.']) assert.equal(why(t), undefined, t);
  for (const u of ['http://a-', 'http://a- ', '아직 안 ', '고, ']) { const t0 = process.hrtime.bigint(); A.read('✅ 완료\n' + u.repeat(Math.floor(2000 / u.length))); assert.ok(Number(process.hrtime.bigint() - t0) / 1e6 < 300, '느림: ' + u); }
});

test('방 목록을 셈하는 사이 사람이 이어서 시킨 방에는 되묻지 않음', async () => {
  setProj({}); wipe({ waitLive: new Date().toISOString() }); rooms(['ab000009', '색 바꾸기']); say('ab000009', [['a', REP, 1]]); await build(); assert.equal(board.loadState().queue.length, 0);
  // 방 목록을 만든 뒤 상황판이 처음 쉬는 틈(setImmediate)에 끼어듦
  const gap = async (fn) => { const si = global.setImmediate; let n = 0; global.setImmediate = (f, ...a) => { if (!n++) { global.setImmediate = si; fn(); } return si(f, ...a); }; try { board.resetAgentsCache(); await board.buildBoard(); } finally { global.setImmediate = si; } assert.equal(n, 1); };
  await gap(() => { edit((s) => { s.waitLive = iso(-9); }); say('ab000009', [['a', REP, 1], ['u', '이어서 해 줘', 2]]); });
  assert.deepEqual(board.loadState().queue.map((q) => q.title), []);
  say('ab000009', [['a', REP, 1], ['u', '이어서 해 줘', 2], ['a', REP, 3]]); await build(); assert.equal(board.loadState().queue.length, 1, '다시 멈추면 그때 되물음');
});

test('실사례 — «반영 대기» · 완료로 안 넘어감 · 방에 한 번 되묻기 · 다시 반영 끝남이면 풀림', async () => {
  setProj({}); wipe(); rooms(['ab000001', '첨부 화면 색상 지적']); say('ab000001', [['a', REP, 1]]);
  await build(); const q = board.loadState().queue; assert.equal(q.length, 1); assert.match(q[0].task, /서버의 현재 판을 읽기로 확인/);
  edit((s) => { s.queue = []; });
  const r = room(await build(), 'ab000001');
  assert.equal(r.status.label, '반영 대기'); assert.equal(r.status.apply, true); assert.equal(r.fm.hold, 'wait'); assert.match(r.fm.apply.line, /시험 서버에는 아직/);
  const c = await req('/api/rooms/confirm-done', { ids: ['ab000001'] }); assert.equal(c.code, 409); assert.equal(c.j.held[0].why, 'wait'); assert.equal(Object.keys(board.loadState().completed).length, 0);
  await build(); assert.equal(board.loadState().queue.length, 0, '되묻기는 한 번');
  say('ab000001', [['a', REP, 1], ['u', '이어서', 2], ['a', '✅ 완료 — 올렸습니다.\n[반영] 끝남 — 시험 서버', 3]]);
  const e = room(await build(), 'ab000001'); assert.equal(e.status.label, '끝남'); assert.ok(!(e.fm || {}).hold);
});

test('«시험 서버에 반영하기» — 묶음 없는 솔루션은 그 방에, 카드가 이미 있거나 이어서 하는 중이면 안 보냄', async () => {
  setProj({}); wipe({ waitLive: new Date().toISOString() }); rooms(['ac000001', '색 바꾸기']); say('ac000001', [['a', REP, 1]]);
  assert.equal(room(await build(), 'ac000001').status.label, '반영 대기', '업데이트 전 보고도 표시는 함'); assert.equal(board.loadState().queue.length, 0, '옛 방을 한꺼번에 깨우지 않음');
  assert.equal((await req('/api/rooms/ac000001/apply', {}, 'agent')).code, 403, '작업방 AI 는 못 누름');
  const a = await req('/api/rooms/ac000001/apply', {}); assert.equal(a.code, 200, a.j.message); assert.equal(board.loadState().queue[0].resumeSessionId, sid('ac000001'));
  assert.equal((await req('/api/rooms/ac000001/apply', {})).code, 409);
  edit((s) => { s.queue = []; s.asks = { askx1: { aid: 'askx1', project: 'demo', room: 'ac000001', act: true, terminal: ['sudo put 7'], title: '넣기', createdAt: iso(2) } }; });
  assert.equal((await req('/api/rooms/ac000001/apply', {})).code, 409);
  say('ac000001', [['a', '✅ 완료\n[반영] 끝남 — 시험 서버', 4]]); edit((s) => { s.asks = {}; }); assert.equal((await req('/api/rooms/ac000001/apply', {})).code, 409);
});

test('묶음 솔루션 — 기다리는 두 방 → 묶음은 한 방만 → 카드가 올라와도 반영 대기 → 그 방이 ✅ 하면 둘 다 끝남', async () => {
  setProj({ bundle: true }); wipe(); rooms(['ad000001', '색 바꾸기'], ['ad000002', '글자 키우기'], ['ad000009', '배포 묶음 만들기']);
  say('ad000001', [['a', '✅ 완료\n[묶음 대기] 색', 1]]); say('ad000002', [['a', REP, 1]]); say('ad000009', [['a', '⏸ 답 필요', 0.5]]);
  let d = await build(); assert.equal(room(d, 'ad000001').status.label, '반영 대기'); assert.equal(room(d, 'ad000001').fm.apply.waits, true);
  assert.deepEqual(board.loadState().queue.map((q) => q.resumeSessionId), [sid('ad000002')], '묶음 대기인 방은 되묻지 않음'); edit((s) => { s.queue = []; });
  assert.equal((await req('/api/rooms/ad000002/apply', {})).code, 200);
  let st = board.loadState(); assert.equal(st.queue.length, 1); assert.match(st.queue[0].qid, /^bdl/); assert.match(st.queue[0].task, /ad000001[\s\S]*ad000002|ad000002[\s\S]*ad000001/);
  await req('/api/rooms/ad000001/apply', {}); assert.equal(board.loadState().queue.length, 1, '묶음 만드는 방은 하나');
  const qid = st.queue[0].qid; edit((s) => { s.queue = []; s.qStarted = { [qid]: { id: 'ad000009', at: iso(5) } }; s.roomMeta.ad000009 = { at: iso(5), tasks: [{ qid, title: '묶음' }] }; });
  say('ad000009', [['a', '⏸ 답 필요\n**넣고 «했어요» 라고 답해 주실래요?**', 6]]); d = await build();
  for (const id of ['ad000001', 'ad000002']) { assert.equal(room(d, id).status.label, '반영 대기', id); assert.equal(room(d, id).fm.apply.making, true); }
  say('ad000009', [['a', '⏸ 답 필요', 6], ['u', '했어요', 7], ['a', '✅ 완료 — 403 묶음이 들어간 것을 확인했습니다.\n[반영] 끝남 — 시험 서버', 8]]); d = await build();
  for (const id of ['ad000001', 'ad000002']) assert.equal(room(d, id).status.label, '끝남', id);
  assert.equal(board.loadState().bundles.demo.went.length, 2);
});

test('만든 방이 막히면 다시 묶음 대기로 · 팀원이 누르면 대기에만 담김', async () => {
  setProj({ bundle: true }); wipe(); rooms(['ae000001', '색 바꾸기'], ['ae000009', '묶음']);
  say('ae000001', [['a', REP, 1]]); say('ae000009', [['a', '❌ 막힘', 6]]);
  edit((s) => { s.bundles = { demo: { seen: { ae000001: Date.now() }, waits: {}, built: { ae000001: { room: 'ae000009', name: '색', items: ['색'], since: iso(1), at: iso(5) } } } }; });
  const d = await build(), b = board.loadState().bundles.demo; assert.ok(b.waits.ae000001); assert.deepEqual(b.built, {}); assert.equal(room(d, 'ae000001').status.label, '반영 대기');
});

test('들어간 일은 3일 뒤에도 끝남 · 옛 «[묶음 대기]» 는 안 갇힘 · ⏸ 인 채 닫힌 묶음 방 (Fable 완료 검증)', async () => {
  const ago = (d) => new Date(Date.now() - d * 864e5).toISOString(), at = (d) => Date.now() - d * 864e5, old = ago(9);
  const S = (x) => Object.assign({ asks: {}, queue: [], askLines: {}, applySince: old, applyLive: old, waitLive: old, roomMeta: { r1: { at: old, applyProj: { key: 'demo', bundle: true } } }, bundles: { demo: { waits: {}, seen: {}, went: [] } } }, x);
  const P = { key: 'demo', bundle: true }, no = '✅ 완료 — 시험 서버에는 아직 안 올라갔습니다.', mk = '✅ 완료\n[묶음 대기] 색';
  // went 가 지워지기 전에 방 기록으로 옮겨짐
  const s = S(); s.bundles.demo.went = [{ room: 'r1', name: '색', items: ['색'], since: ago(5), at: ago(4) }];
  board.bundleTick(s, [], () => P, Date.now()); assert.equal(s.bundles.demo.went.length, 0); assert.equal(board.applyOf(s, 'r1', no, at(5)), null); assert.equal(board.applyOf(s, 'r1', no, at(3)).why, 'wait', '그 뒤 새 보고는 다시 봄');
  assert.equal(board.applyOf(S(), 'r1', mk, at(5)), null, '3일 넘은 묶음 대기'); assert.equal(board.applyOf(S({ waitLive: undefined }), 'r1', mk, at(0.1)), null, '업데이트 직후 옛 보고'); assert.equal(board.applyOf(S(), 'r1', mk, at(0.1)).why, 'wait');
  // 묶음 방이 ⏸ 인 채 완료 목록으로 — 번호가 들어갔으면 들어감, 아니면 다시 대기
  const B = () => ({ demo: { waits: {}, seen: {}, built: { r1: { room: 'zz', name: '색', items: ['색'], since: ago(1), at: ago(0.5) } } } }), C = { q: { id: 'zz', report: '⏸ 답 필요' } };
  const s1 = S({ bundles: B(), completed: C }); board.bundleTick(s1, [], () => P, Date.now()); assert.ok(s1.bundles.demo.waits.r1);
  const s2 = S({ bundles: B(), completed: C, askLines: { 'demo|b': { state: 'done', seq: 9, at: ago(0.1), madeAt: ago(0.4), rooms: [] } } }); board.bundleTick(s2, [], () => P, Date.now()); assert.equal(s2.bundles.demo.went.length, 1); assert.deepEqual(s2.bundles.demo.built, {});
  assert.equal(A.check('✅ 완료\n가\n나\n느린 까닭입니다.', { task: '왜 느린지 조사해 줘', bundle: true, edited: true }), null, '조사한 방');
});

test('묶음 솔루션에서 두 방이 같이 «아직 안 올라감» — 되묻기는 한 방만, 나머지는 묶음 대기로 (D28)', async () => {
  setProj({ bundle: true }); wipe(); rooms(['ba000001', '색 바꾸기'], ['ba000002', '글자 키우기']); say('ba000001', [['a', REP, 1]]); say('ba000002', [['a', REP, 1]]);
  const d = await build(), s = board.loadState(); assert.equal(s.queue.length, 1); assert.equal(Object.keys(s.bundles.demo.waits).length, 1);
  assert.notEqual(s.queue[0].resumeSessionId, sid(Object.keys(s.bundles.demo.waits)[0])); assert.equal(room(d, Object.keys(s.bundles.demo.waits)[0]).status.label, '반영 대기');
});

test('팀원·중간 컨펌자가 누르면 묶음 대기에만 — 묶음 만드는 방은 최종 컨펌자만 시작 (Fable 공개 판정)', async () => {
  for (const u of ['mem', 'rev']) {
    setProj({ bundle: true }); wipe({ waitLive: new Date().toISOString() }); rooms(['bb000001', '색 바꾸기']); say('bb000001', [['a', REP, 1]]); await build();
    const a = await req('/api/rooms/bb000001/apply', {}, 'as:' + u); assert.equal(a.code, 200, u + ' ' + a.j.message); assert.equal(board.loadState().queue.length, 0, u); assert.ok(board.loadState().bundles.demo.waits.bb000001);
  }
});

test('다른 일로 넘긴 «나중에» 는 끝남 · 번호 없는 «나중에» 는 반영 대기 · 그 번호가 들어가면 풀림', async () => {
  setProj({}); wipe({ queue: [{ qid: 'my9aaaa1', project: 'demo', task: 'x', title: 'x', createdAt: iso(1) }] }); rooms(['af000001', '가'], ['af000002', '나']);
  say('af000001', [['a', '✅ 완료\n[반영] 나중에 — 다음 방 · 대기열 my9aaaa1', 1]]); say('af000002', [['a', '✅ 완료\n[반영] 나중에 — 담당자 · 403 묶음', 1]]);
  let d = await build(); assert.equal(room(d, 'af000001').status.label, '끝남'); assert.equal(room(d, 'af000002').status.label, '반영 대기'); assert.deepEqual(board.loadState().queue.map((q) => q.qid + ' ' + q.title + ' ' + (q.resumeSessionId || '')), ['my9aaaa1 x '], '되묻지 않음');
  edit((s) => { s.queue = []; }); assert.equal(room(await build(), 'af000001').status.label, '끝남', '넘긴 일이 시작돼 빠져도');
  edit((s) => { s.askLines = { 'demo|b': { state: 'done', seq: 404, at: iso(9), rooms: [] } }; }); d = await build(); assert.equal(room(d, 'af000002').status.label, '끝남');
});

test('«동시 작업» 기본이 바뀐 것 — 전에 «알아서» 를 고른 곳에 한 번만 · 고르면 사라지고 다시 안 물음', async () => {
  const lane = () => Object.values(board.loadState().asks).filter((a) => a.kind === 'lane');
  setProj({}); wipe({ parallel: { demo: 'auto' }, laneSaid: {} }); rooms();
  const d = await build(); assert.equal(lane().length, 1); assert.ok(d.asks.some((a) => a.kind === 'lane')); await build(); assert.equal(lane().length, 1);
  assert.equal((await req('/api/parallel', { project: 'demo', mode: 'one' })).code, 200); assert.equal(lane().length, 0); assert.equal(board.loadState().parallel.demo, 'one');
  await req('/api/parallel', { project: 'demo', mode: 'auto' }); await build(); assert.equal(lane().length, 0, '스스로 다시 고른 것은 안 물음');
  setProj({ parallel: 'auto' }); wipe({ parallel: { demo: 'auto' }, laneSaid: {} }); await build(); assert.equal(lane().length, 0, 'projects.json 에 적은 곳은 안 물음');
  setProj({}); wipe({ parallel: {}, laneSaid: {} }); await build(); assert.equal(lane().length, 0, '안 고른 곳은 이미 하나씩');
});
