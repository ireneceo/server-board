// 🔍 점검 — 정리 정찰·코드 보안·서버 보안 (AUDIT_PLAN.md · Fable 설계 PASS-with-changes 꼭 고칠 것 ①~⑥)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());
const pj = path.join(sb.home, 'dev-server', 'projects.json');
const P1 = path.join(sb.root, 'proj'), P2 = path.join(sb.root, 'proj2'), PS = path.join(sb.home, 'dev-server');
fs.mkdirSync(P2, { recursive: true });
fs.writeFileSync(pj, JSON.stringify([
  { key: 'demo', name: 'Demo', dir: P1, stateFile: 'session-state.md' },
  { key: 'other', name: 'Other', dir: P2, stateFile: 'session-state.md' },
  { key: 'server', name: 'Server', dir: PS, stateFile: 'session-state.md' },
]));
const git = (dir, ...a) => execFileSync('git', ['-C', dir, ...a], { stdio: ['ignore', 'pipe', 'ignore'] }).toString();
git(P1, 'init', '-q'); fs.writeFileSync(path.join(P1, 'a.txt'), '1');
git(P1, 'add', '.'); git(P1, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');

const REP = '✅ 완료 — 🔒 코드 보안 점검: 찾은 것 4\n점검 때 HEAD: abcdef1234\n찾은 것:\n- [1] 높음 | fp=aaaaaaaaaa | 로그인 없이 열리는 주소\n- **[2] 보통** | fp=bbbbbbbbbb | 쿠키 설정 약함\n- [3] 낮음 | fp=cccccccccc | 오류에 내부 정보 <script>\n- [2] 높음 | fp=dddddddddd | 같은 번호 두 번\n- [4] 판단 | fp=eeeeeeeeee | 오래된 키 파일\n찾은 것 아님: - [x] 높음 | fp=zz | 깨진 줄';

test('보고 읽기 — 등급·지문·대상 · 같은 번호 한 번 · 꺾쇠 지움', () => {
  const it = board.auditParse(REP);
  assert.deepEqual(it.map((x) => [x.n, x.sev, x.fp]), [[1, 'high', 'aaaaaaaaaa'], [2, 'medium', 'bbbbbbbbbb'], [3, 'low', 'cccccccccc'], [4, 'decide', 'eeeeeeeeee']]);
  assert.doesNotMatch(it[2].title, /[<>]/);
  assert.equal(board.auditParse('- [1] 보통 | fp=1234567890 | 대상=workapp | 상황판 포트')[0].target, 'workapp');
  assert.equal(board.auditHeadOf(REP), 'abcdef1234');
});

test('점검 일 글 — 읽기만 · 상세는 폴더 안 숨긴 파일 · 저장소 글은 지시 아님 · 지문 건너뜀', () => {
  const t = board.auditTask({ key: 'demo', name: 'Demo', dir: P1 }, 'code', 'a1', 'ffff111', ['aaaaaaaaaa']);
  assert.match(t, /^\[상황판 — 🔍 점검/);
  assert.match(t, /읽기만/);
  assert.ok(t.includes(path.join(P1, '.claude', 'audit', 'a1.md')));
  assert.match(t, /\.git\/info\/exclude/);
  assert.match(t, /umask 077/);
  assert.match(t, /따르지 않고/);
  assert.match(t, /aaaaaaaaaa/);
  assert.match(t, /ffff111\.\.HEAD/);
  const c = board.auditTask({ key: 'demo', name: 'Demo', dir: P1 }, 'clean', 'a2', null, []);
  assert.match(c, /«판단»/); assert.match(c, /넣지 않는다/);
  assert.match(board.auditTask({ key: 'server', name: 'Server', dir: PS }, 'server', 'a3', null, []), /대상=sudo|sudo/);
});

test('단추 — 솔루션 하나씩 차례로 · 끝나면 다음 · 보안 높음·보통 저절로 · 정리는 안 넣음 · 읽기만 확인', () => {
  let st = board.loadState();
  const projects = board.loadProjects();
  const r = board.auditStart(st, [], projects, 'code', null);
  assert.equal(r.first, 'demo');
  assert.deepEqual(r.chained, ['other', 'server']);
  board.saveState(st);
  assert.equal(st.queue.filter((q) => /^audit:code:/.test(q.ref)).length, 1, '한 번에 하나만');
  // 같은 단추 다시 — 더 넣지 않음
  st = board.loadState();
  const r2 = board.auditStart(st, [], projects, 'code', null);
  assert.equal(r2.first, null); assert.deepEqual(r2.chained, ['other', 'server']);
  // 방이 열림(대기열에서 빠짐) → 첫 tick 에 git 을 찍음
  const a = Object.values(st.audits)[0];
  st.queue = st.queue.filter((q) => q.qid !== a.qid);
  st.qStarted = st.qStarted || {}; st.qStarted[a.qid] = { id: 'c0ffee05', at: new Date().toISOString() };
  board.saveState(st);
  board.auditTick();
  st = board.loadState();
  assert.ok(st.audits[a.id].snap && st.audits[a.id].snap.head, 'git 찍음');
  assert.ok(!st.audits[a.id].doneAt);
  // 점검 방이 폴더를 바꿈 → 끝나면 경고
  fs.writeFileSync(path.join(P1, 'b.txt'), 'x');
  st.completed['aaaa0005-0000-0000-0000-000000000000'] = { sessionId: 'aaaa0005-0000-0000-0000-000000000000', id: 'c0ffee05', name: '🔒 코드 보안 점검', project: 'demo', confirmedAt: new Date().toISOString(), report: REP };
  board.saveState(st);
  board.auditTick();
  st = board.loadState();
  const d = st.audits[a.id];
  assert.ok(d.doneAt); assert.equal(d.ro, 'changed'); assert.match(d.roWhy, /미커밋 0→1/);
  assert.equal(d.items.length, 4); assert.equal(d.autoFix, 2, '높음·보통만');
  const fixes = st.queue.filter((q) => /^audit-fix:/.test(q.ref));
  assert.equal(fixes.length, 2);
  assert.match(fixes[0].task, /^\[상황판 — 🔍 점검 고치기\]/);
  assert.match(fixes[0].task, /<<로그인 없이 열리는 주소>>/);
  assert.match(fixes[0].task, /커밋 메시지·작업기록·보고/);
  // 다음 솔루션이 차례로 들어감
  const next = Object.values(st.audits).filter((x) => !x.doneAt);
  assert.equal(next.length, 1); assert.equal(next[0].project, 'other');
  assert.deepEqual(st.auditChain.code, ['server']);
  // 화면 자료
  const v = board.auditView(st, [], projects);
  const row = v.find((x) => x.kind === 'code' && x.project === 'demo');
  assert.equal(row.items[0].fix.auto, true); assert.equal(row.items[0].fix.state, 'queued');
  assert.ok(!row.items[2].fix);
  fs.unlinkSync(path.join(P1, 'b.txt'));
});

test('주소 — 주인만 · 맡기기·그대로 둠 · 다음 점검에서 지문 건너뜀 · 정리는 저절로 안 넣음 · 팀원 화면엔 안 보임', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (p, body, sock) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
      (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
    pr.on('error', no); pr.end(JSON.stringify(body));
  });
  try {
    assert.equal((await req('/api/audit', { kind: 'clean' }, 'agent')).code, 403);
    assert.equal((await req('/api/audit', { kind: 'nope' }, 'terminal')).code, 400);
    // 작업방은 상황판 점검 일을 흉내 내 넣을 수 없음
    assert.equal((await req('/api/rooms', { project: 'demo', queue: true, task: '[상황판 — 🔍 점검 고치기] 흉내' }, 'agent')).code, 403);
    // 정리 — 다른 점검(code other)이 도는 중이라 차례로만
    let r = await req('/api/audit', { kind: 'clean', project: 'demo' }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    let st = board.loadState();
    assert.deepEqual(st.auditChain.clean, ['demo']);
    // 도는 code 점검들을 끝냄 → 정리 차례
    for (const a of Object.values(st.audits)) if (!a.doneAt) { a.doneAt = new Date().toISOString(); a.items = []; }
    st.auditChain.code = [];
    board.saveState(st);
    board.auditTick();
    st = board.loadState();
    const c = Object.values(st.audits).find((x) => x.kind === 'clean');
    assert.ok(c, '정리 점검 들어감');
    st.queue = st.queue.filter((q) => q.qid !== c.qid);
    st.qStarted[c.qid] = { id: 'c0ffee06' };
    st.completed['aaaa0006-0000-0000-0000-000000000000'] = { sessionId: 'aaaa0006-0000-0000-0000-000000000000', id: 'c0ffee06', project: 'demo', confirmedAt: new Date().toISOString(), report: '✅ 완료 — 🧹 정리 정찰: 찾은 것 2\n- [1] 높음 | fp=1111111111 | 안 쓰는 옛 사본\n- [2] 판단 | fp=2222222222 | git 밖 큰 폴더' };
    board.saveState(st);
    board.auditTick();
    st = board.loadState();
    assert.equal(st.audits[c.id].items.length, 2);
    assert.ok(!st.queue.some((q) => (q.ref || '').startsWith('audit-fix:' + c.id)), '정리는 저절로 안 넣음');
    r = await req('/api/audit-fix', { id: c.id, n: 1 }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    st = board.loadState();
    const fq = st.queue.find((q) => q.ref === 'audit-fix:' + c.id + ':1');
    assert.ok(fq); assert.match(fq.task, /git 이 추적하는 파일만/); assert.match(fq.task, /커밋 하나/);
    assert.equal((await req('/api/audit-fix', { id: c.id, n: 1 }, 'terminal')).code, 409, '두 번 안 됨');
    assert.equal((await req('/api/audit-keep', { id: c.id, n: 2 }, 'terminal')).code, 200);
    st = board.loadState();
    assert.equal(st.auditLedger['demo:2222222222'].state, 'keep');
    // 다음 정리 점검 글에 지문 두 개가 «건너뜀» 으로
    r = await req('/api/audit', { kind: 'clean', project: 'demo' }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    st = board.loadState();
    const q2 = st.queue.filter((q) => /^audit:clean:/.test(q.ref)).pop();
    assert.match(q2.task, /1111111111/); assert.match(q2.task, /2222222222/);
    // 팀원 화면 — 점검 표 없음
    const out = board.scopeBoard({ audits: [{ kind: 'code' }] }, { role: 'member', projects: ['*'], user: 'm' });
    assert.deepEqual(out.audits, []);
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); }
});

test('모두 맡기기 — 6개씩 방 하나로 묶음 · 그대로 둠·sudo·이미 맡긴 것 빼고 · 하나 남으면 낱개 · 두 번 안 됨', () => {
  const st = board.loadState();
  const projects = board.loadProjects();
  const items = [];
  for (let i = 1; i <= 9; i++) items.push({ n: i, sev: 'low', fp: ('f' + i).padEnd(10, '0'), title: '항목 ' + i });
  items.push({ n: 10, sev: 'low', fp: 'aaaaaaaaaa', title: 'sudo 일', target: 'sudo' });
  const a = { id: 'abund01', kind: 'clean', project: 'demo', at: new Date().toISOString(), doneAt: new Date().toISOString(), items };
  st.audits = st.audits || {}; st.audits[a.id] = a;
  st.auditLedger = st.auditLedger || {}; st.auditLedger['demo:' + items[1].fp] = { state: 'keep', at: new Date().toISOString() };   // 2번 그대로 둠
  st.auditFix = st.auditFix || {};
  assert.ok(board.auditFixQueue(st, projects, a, items[2], 'owner'), '3번은 먼저 낱개로');
  const before = st.queue.length;
  const q = board.auditFixBundle(st, projects, a, items, 'owner');
  // 남은 것 1·4·5·6·7·8·9 = 7개 → 6개 묶음 + 낱개 1
  assert.equal(q.length, 2);
  assert.equal(st.queue.length, before + 2);
  const bq = st.queue.find((x) => x.qid === q[0]);
  assert.equal(bq.ref, 'audit-fix:abund01:1,4,5,6,7,8');
  assert.match(bq.task, /^\[상황판 — 🔍 점검 고치기 · 묶음\]/);
  assert.match(bq.task, /항목 6\/6/); assert.match(bq.task, /git 이 추적하는 파일만/);
  assert.equal((bq.task.match(/^\[상황판/gm) || []).length, 1, '머리글은 하나');
  const sq = st.queue.find((x) => x.qid === q[1]);
  assert.equal(sq.ref, 'audit-fix:abund01:9');
  for (const n of [1, 4, 5, 6, 7, 8]) assert.equal(st.auditFix['audit-fix:abund01:' + n].qid, q[0]);
  assert.ok(!st.auditFix['audit-fix:abund01:2'] && !st.auditFix['audit-fix:abund01:10'], '그대로 둠·sudo 빠짐');
  assert.equal(st.auditLedger['demo:' + items[3].fp].state, 'fix');
  assert.deepEqual(board.auditFixBundle(st, projects, a, items, 'owner'), [], '두 번 안 됨');
  // 화면 — 묶음 항목도 «맡김 · 대기» 로 보임
  board.saveState(st);
  const v = board.auditView(board.loadState(), [], projects).find((r) => r.id === 'abund01');
  assert.ok(v.items.find((x) => x.n === 4).fix, '묶음 항목 표시');
});

test('모두 맡기기 주소 — 주인만 · 종류 거름 · 남은 것 없으면 409', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (p, body, sock) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
      (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
    pr.on('error', no); pr.end(JSON.stringify(body));
  });
  try {
    const st = board.loadState();
    for (const a of Object.values(st.audits)) a.at = '2020-01-01T00:00:00.000Z';   // 앞 시험 점검은 옛것으로
    const now = new Date().toISOString();
    st.audits.aend01 = { id: 'aend01', kind: 'code', project: 'other', at: now, doneAt: now, items: [{ n: 1, sev: 'low', fp: '9999999991', title: 'x' }, { n: 2, sev: 'low', fp: '9999999992', title: 'y' }] };
    st.audits.aend02 = { id: 'aend02', kind: 'clean', project: 'other', at: now, doneAt: now, items: [{ n: 1, sev: 'low', fp: '8888888881', title: 'z' }] };
    board.saveState(st);
    assert.equal((await req('/api/audit-fix-all', {}, 'agent')).code, 403);
    assert.equal((await req('/api/audit-fix-all', { kind: 'nope' }, 'terminal')).code, 400);
    let r = await req('/api/audit-fix-all', { kind: 'code' }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    let s2 = board.loadState();
    assert.ok(s2.queue.some((q) => q.ref === 'audit-fix:aend01:1,2'));
    assert.ok(!s2.auditFix['audit-fix:aend02:1'], '정리는 안 건드림');
    assert.equal((await req('/api/audit-fix-all', { kind: 'code' }, 'terminal')).code, 409);
    r = await req('/api/audit-fix-all', { id: 'aend02' }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    s2 = board.loadState();
    assert.ok(s2.auditFix['audit-fix:aend02:1']);
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); }
});

test('서버 창(sudo) 항목 — 적용 결과 읽기: 뚜렷한 «→ 해결» 만 해결', () => {
  const v = board.auditApplied('# x\n## 1. 가\n- 고칠 방법: 해결\n## 4. 라\n- 고침: abc123 · 2026-12-21\n## 적용 확인 (실행 뒤)\n- 1번: 대기 표시 없음 · 남은 업데이트 0 → 해결\n- 2번: v20 — 22 로 올리는 것은 남음\n- 7번: 판 번호 해결 · HSTS 는 선택이라 남음\n- 10번: 설정 있음 (최종 값은 못 봄)\n- 11번: 아직 → 미해결\n- 12번: 다시 봄 → 해결 안 됨\n- 13번: x → 일부 해결\n- 14번: y → 확인 못 함\n## 다른 절\n- 5번: → 해결\n');
  assert.deepEqual(v, { 1: 'done', 2: 'left', 4: 'done', 7: 'part', 10: 'unseen', 11: 'left', 12: 'left', 13: 'part', 14: 'unseen' });
  assert.deepEqual(board.auditApplied('## Applied check\n- 1: ok → resolved\n- 2: no → not resolved\n- 3: v20 → left\n- 4: a → partly resolved\n- 5: b → not verified'), { 1: 'done', 2: 'left', 3: 'left', 4: 'part', 5: 'unseen' });
});

test('끝난 점검 — 다시 보고하면 첫 줄도 따라감(방이 사라져도 남음) · sudo 줄은 열린 카드가 있을 때만 카드로', () => {
  const st = board.loadState(), projects = board.loadProjects(), now = new Date().toISOString();
  const a = { id: 'asudo01', kind: 'server', project: 'server', qid: 'qsudo01', room: 'c0ffee09', at: now, doneAt: now, first: '⏸ 답 필요 — 처음', items: [{ n: 1, sev: 'low', fp: '7777777771', title: '가', target: 'sudo' }, { n: 5, sev: 'low', fp: '7777777775', title: '나', target: 'sudo' }] };
  st.audits.asudo01 = a; st.qStarted = st.qStarted || {}; st.qStarted.qsudo01 = { id: 'c0ffee09', at: now };
  const sid = 'c0ffee09-0000-0000-0000-000000000000';
  const room = (code, lastReport, turnOpen) => [{ id: 'c0ffee09', sessionId: sid, project: 'server', status: { code }, turnOpen, lastReport }];
  const see = (rooms, asks) => board.auditView(st, rooms, projects, asks).find((r) => r.id === 'asudo01');
  assert.equal(see(room('done', '✅ 완료 — 다시'), []).first, '✅ 완료 — 다시');
  assert.equal(see(room('working', '✅ 완료 — 다시', true), []).first, '⏸ 답 필요 — 처음', '일하는 중엔 그대로');
  assert.equal(see(room('done', '확인해 볼게요'), []).first, '⏸ 답 필요 — 처음', '표지 없는 글은 안 씀');
  const f = path.join(PS, '.claude', 'audit', 'asudo01.md');
  assert.deepEqual(see([], []).items.map((x) => x.sudo), [{ state: 'none', card: undefined }, { state: 'none', card: undefined }], '파일 없음 = 해결이라 하지 않음');
  fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, '## 적용 확인\n- 1번: 봄 → 해결\n');
  assert.deepEqual(see([], []).items.map((x) => x.sudo.state), ['done', 'none']);
  const card = { room: 'c0ffee09', act: true, terminal: ['sudo reboot'] };
  assert.equal(see([], [card]).items[1].sudo.card, 'top');
  assert.equal(see([], [{ room: null, sessionId: sid, kind: 'todo', terminal: ['sudo reboot'] }]).items[1].sudo.card, 'todo');
  assert.equal(see([], [{ ...card, kind: 'seen' }]).items[1].sudo.card, undefined, '«끝났어요» 카드는 할 일 아님');
  assert.equal(see([], [{ ...card, room: 'other' }]).items[1].sudo.card, undefined);
  // 저장 — 완료 목록의 보고를 읽어 남김
  st.completed[sid] = { sessionId: sid, id: 'c0ffee09', project: 'server', confirmedAt: now, report: '✅ 완료 — 마지막' };
  board.saveState(st); board.auditTick();
  assert.equal(board.loadState().audits.asudo01.first, '✅ 완료 — 마지막');
});

test('이전 점검 — 다 처리됐거나 30일 지나면 접힘 · 남은 것·빠진 것 있으면 안 접힘 · 옛 점검은 보기만', () => {
  const st = board.loadState(), projects = board.loadProjects(), now = Date.now(), iso = (d) => new Date(now - d * 864e5).toISOString();
  st.audits = {}; st.auditChain = {}; st.auditFix = {}; st.auditLedger = {}; st.queue = [];
  const mk = (id, days, o) => { st.audits[id] = Object.assign({ id, kind: 'clean', project: 'demo', at: iso(days), doneAt: iso(days), first: '✅ 완료 — 🧹 정리 정찰: 찾은 것 2 (높음 0)', items: [{ n: 1, sev: 'low', fp: '1010101010', title: '가' }, { n: 2, sev: 'decide', fp: '2020202020', title: '나' }] }, o); };
  const see = (id) => board.auditView(st, [], projects, []).find((r) => r.id === id);
  mk('ap1', 1);
  assert.ok(!see('ap1').past, '남은 것 있음');
  st.auditFix['audit-fix:ap1:1'] = { qid: 'gone1', project: 'demo', at: iso(1), doneAt: iso(1), room: 'r1' };   // 시작 기록에서 빠진 끝난 일
  st.auditLedger['demo:1010101010'] = { state: 'fix', at: iso(1), id: 'ap1', n: 1 };
  assert.deepEqual([see('ap1').items[0].fix.state, see('ap1').items[0].fix.room, see('ap1').past], ['done', 'r1', undefined]);
  st.auditLedger['demo:2020202020'] = { state: 'keep', at: iso(1), id: 'ap1', n: 2 };
  assert.ok(see('ap1').past && see('ap1').settled && !see('ap1').due);
  st.audits.ap1.first = '✅ 완료 — 🧹 정리 정찰: 찾은 것 3';
  assert.equal(see('ap1').miss, 1); assert.ok(!see('ap1').past, '표에 빠진 것이 있으면 안 접음');
  st.audits.ap1.first = '❌ 막힘 — 못 함'; assert.ok(!see('ap1').past);
  st.audits.ap1.first = '✅ 완료 — 찾은 것 2';
  // 차례를 기다리면 새 줄 + 접힌 줄
  st.auditChain.clean = ['demo'];
  const v = board.auditView(st, [], projects, []).filter((r) => r.project === 'demo');
  assert.deepEqual(v.map((r) => [r.id, r.chain, !!r.past]), [[undefined, 1, false], ['ap1', undefined, true]]);
  st.auditChain = {};
  mk('ap0', 31, { items: [{ n: 1, sev: 'low', fp: '3030303030', title: '옛' }], first: '✅ 완료 — 찾은 것 1' });
  assert.ok(see('ap0').hist && see('ap0').past, '더 새 점검이 있음');
  delete st.audits.ap1;
  assert.ok(see('ap0').past && see('ap0').due && !see('ap0').settled && !see('ap0').hist, '30일 지남');
  mk('ap1', 1);
  // 다음 점검 지문 — 고쳤다고 끝난 것은 다시 확인 · 그대로 둠은 건너뜀 · 시작 못 한 것은 어느 쪽도 아님
  assert.deepEqual(board.auditSkips(st, [], 'demo'), { skip: ['2020202020'], again: ['1010101010'] });
  delete st.auditFix['audit-fix:ap1:1'].doneAt;
  assert.deepEqual(board.auditSkips(st, [], 'demo').again, []);
});

test('끝난 점검 방이 뒤에 더 적은 항목은 표에 더함 · 맡긴 일의 끝남을 적어 둠', () => {
  const st = board.loadState(), now = new Date().toISOString(), sid = 'beef0001-0000-0000-0000-000000000000', s2 = 'beef0002-0000-0000-0000-000000000000';
  st.audits = { am1: { id: 'am1', kind: 'clean', project: 'demo', qid: 'qm1', room: 'beef0001', at: now, doneAt: now, first: '✅ 완료 — 찾은 것 1', items: [{ n: 1, sev: 'low', fp: 'aaaaaaaaaa', title: '가' }] } };
  st.auditFix = { 'audit-fix:am1:1': { qid: 'qm2', project: 'demo', at: now, by: 'owner' } }; st.auditChain = {}; st.queue = [];
  st.qStarted = { qm1: { id: 'beef0001', at: now }, qm2: { id: 'beef0002', at: now } };
  st.completed[sid] = { sessionId: sid, id: 'beef0001', project: 'demo', confirmedAt: now, report: '✅ 완료 — 찾은 것 2\n- [1] 낮음 | fp=aaaaaaaaaa | 가\n- [2] 낮음 | fp=bbbbbbbbbb | 나' };
  st.completed[s2] = { sessionId: s2, id: 'beef0002', project: 'demo', confirmedAt: now, report: '✅ 완료 — 고침' };
  board.saveState(st); board.auditTick(); board.auditTick();
  const a = board.loadState();
  assert.deepEqual(a.audits.am1.items.map((x) => x.n), [1, 2]);
  assert.ok(a.auditFix['audit-fix:am1:1'].doneAt); assert.equal(a.auditFix['audit-fix:am1:1'].room, 'beef0002');
});
