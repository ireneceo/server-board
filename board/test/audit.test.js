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
