// 🔧 AI 테스트 «고치기» → 고친 방 ✅ → AI 테스트 저절로 한 번 더 → 또 문제면 «사람 확인» · «지금 바로» (BROWSE_PLAN 9절 B3·B6)
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());
fs.writeFileSync(path.join(sb.root, 'bin', 'browse'), '#!/bin/sh\n', { mode: 0o755 });
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([
  { key: 'demo', name: 'Demo', dir: path.join(sb.root, 'proj'), stateFile: 'session-state.md', devUrl: 'https://dev.demo.test', devLogin: true },
]));
const cwd = path.join(sb.root, 'proj');
const tdir = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
fs.mkdirSync(tdir, { recursive: true });
const S = (n) => 'dddd000' + n + '-0000-0000-0000-000000000000';
const turn = (sid, lines) => fs.writeFileSync(path.join(tdir, sid + '.jsonl'), lines.map(([who, text, ago]) => JSON.stringify(who === 'u'
  ? { type: 'user', timestamp: new Date(Date.now() - ago).toISOString(), message: { role: 'user', content: text } }
  : { type: 'assistant', timestamp: new Date(Date.now() - ago).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text }] } })).join('\n') + '\n');

test('주요 화면은 지금 개발 주소만 · «다름» 은 5줄 넘어도 셈', () => {
  const rule = board.browseAroundRule ? board.browseAroundRule({ devUrl: 'https://dev.demo.test', mainScreens: ['https://dev.demo.test/a', 'https://evil.test/b', 'https://dev.demo.test/c d'] }) : null;
  if (rule !== null) { assert.match(rule, /dev\.demo\.test\/a/); assert.doesNotMatch(rule, /evil/); assert.doesNotMatch(rule, /c d/); }
  const rows = ['- 1 | 통과 | https://dev.demo.test/a | a.png | 보임'].concat([1, 2, 3, 4, 5].map((i) => '- 대조 | 맞음 | 주장' + i + ' | a.png'), ['- 대조 | 다름 | 주장6 | a.png | 실제 다름']);
  const t = board.browseTally(rows.join('\n'), 1);
  assert.equal(t.fact.diff, 1); assert.equal(t.problem, 1);
});

test('고치기 → 고친 뒤 AI 테스트 1번 → 또 문제면 사람 확인 · 지금 바로는 맨 앞', async () => {
  turn(S(1), [['u', '주문 필터', 900000], ['a', '✅ 완료 — 주문 필터\n\n확인할 곳\n- https://dev.demo.test/orders — 필터', 800000]]);
  turn(S(2), [['u', '결제 화면', 900000], ['a', '✅ 완료 — 결제 화면\n\n확인할 곳\n- https://dev.demo.test/pay — 결제', 800000]]);
  const agents = [
    { id: 'dada0001', kind: 'background', sessionId: S(1), cwd, name: '주문 필터', status: 'idle', startedAt: 1 },
    { id: 'dada0002', kind: 'background', sessionId: S(2), cwd, name: '결제 화면', status: 'idle', startedAt: 1 },
  ];
  const setAgents = () => { process.env.FAKE_AGENTS = JSON.stringify(agents); board.resetAgentsCache(); };
  setAgents();
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (p, body, sock) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
      (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
    pr.on('error', no); pr.end(JSON.stringify(body || {}));
  });
  try {
    await board.buildBoard();
    // ① 주인 «지금 바로» → 대기열 맨 앞 · 우선
    let st = board.loadState(); st.queue = [{ qid: 'other1', project: 'demo', task: '다른 일', title: '다른 일', createdAt: new Date().toISOString() }]; board.saveState(st);
    let r = await req('/api/browse-check', { sessionId: S(2), now: true }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    st = board.loadState(); assert.equal(st.queue[0].qid, r.j.qid, '맨 앞'); assert.equal(st.queue[0].priority, true);
    r = await req('/api/browse-check', { sessionId: S(1) }, 'terminal');
    assert.equal(r.code, 200, '두 번째도 받음 ' + JSON.stringify(r.j));
    st = board.loadState(); assert.equal(st.queue.filter((x) => /^browsecheck:/.test(x.ref || '')).length, 2);
    assert.equal((await req('/api/browse-check', { sessionId: S(1) }, 'terminal')).code, 409, '같은 일은 두 번 안 받음');
    st.queue = []; delete st.browseJobs[S(1)]; board.saveState(st);   // 비우고 다음
    // ② 원래 일 S1 의 AI 테스트가 문제로 끝남
    r = await req('/api/browse-check', { sessionId: S(1) }, 'terminal');
    st = board.loadState(); const q1 = st.queue.find((x) => x.qid === r.j.qid); assert.ok(q1 && !q1.priority, '고르지 않으면 뒤');
    st.queue = st.queue.filter((x) => x.qid !== q1.qid); st.qStarted = st.qStarted || {}; st.qStarted[q1.qid] = { id: 'dada0011', at: new Date(Date.now() - 600000).toISOString() }; board.saveState(st);
    turn(S(11), [['u', 'x', 600000], ['a', '⏸ 답 필요 — AI 테스트 문제 1개\n- 1 | 문제 | https://dev.demo.test/orders | o.png | 필터를 눌러도 목록 그대로', 500000]]);
    agents.push({ id: 'dada0011', kind: 'background', sessionId: S(11), cwd, name: '🤖 AI 테스트: 주문 필터', status: 'idle', startedAt: 2 }); setAgents();
    let d = await board.buildBoard();
    assert.equal(d.browse[S(1)].tally.problem, 1);
    assert.ok(!board.loadState().browseJobs[S(1)].result, '«⏸ 고칠까요?» 로 기다리는 동안은 셈 전');
    // ③ 권한 — 팀원·보기만은 못 누름 · 주인은 됨
    const W = (role, projects) => ({ role, user: role + '1', name: role, projects, via: 'tunnel' });
    assert.ok(await board.permit(W('member', ['demo']), '/api/browse-fix', { sessionId: S(1) }), '팀원은 못 누름');
    assert.ok(await board.permit(W('viewer', ['demo']), '/api/browse-fix', { sessionId: S(1) }), '보기만은 못 누름');
    assert.ok(await board.permit(W('reviewer', ['other']), '/api/browse-fix', { sessionId: S(1) }), '다른 솔루션 중간 컨펌자는 못 누름');
    assert.equal(await board.permit(W('reviewer', ['demo']), '/api/browse-fix', { sessionId: S(1) }), null, '맡은 솔루션 중간 컨펌자는 됨');
    // 맡은 솔루션 중간 컨펌자 — «승인 뒤 시작» 켜면 403, 끄면 넣을 수 있음(아래는 주인으로 진행) (Fable 완료 검증 ①)
    board.setTeamForTest({ approval: true, members: [{ user: 'rv2', name: '검토', role: 'reviewer', projects: ['demo'] }] });
    const tok = board.auth.createSession('rv2', 'tunnel', true);
    const asRv = (body) => new Promise((ok, no) => { const pr = http.request({ host: '127.0.0.1', port, path: '/api/browse-fix', method: 'POST', agent: false, headers: { 'x-test-sock': 'tunnel', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json', cookie: 'sb_sess_8800=' + encodeURIComponent(tok) } }, (rs) => { let d = ''; rs.on('data', (c) => d += c); rs.on('end', () => ok({ code: rs.statusCode, j: JSON.parse(d || '{}') })); }); pr.on('error', no); pr.end(JSON.stringify(body)); });
    r = await asRv({ sessionId: S(1) }); assert.equal(r.code, 403, '승인 뒤 시작 켬 ' + JSON.stringify(r.j)); assert.match(r.j.message, /승인 뒤 시작/);
        r = await req('/api/browse-fix', { sessionId: S(1) }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    st = board.loadState(); const fq = st.queue.find((x) => x.qid === r.j.qid);
    assert.ok(fq && /^browsefix:/.test(fq.ref)); assert.match(fq.task, /필터를 눌러도/); assert.match(fq.task, /<board-data>/);
    assert.equal((await req('/api/browse-fix', { sessionId: S(1) }, 'terminal')).code, 409, '이미 고치는 중');
    // ④ 고치는 방이 시작 → ✅ 로 끝남 → AI 테스트 저절로 한 번 더
    st.queue = st.queue.filter((x) => x.qid !== fq.qid); st.qStarted[fq.qid] = { id: 'dada0021', at: new Date(Date.now() - 300000).toISOString() }; board.saveState(st);
    await board.buildBoard();
    assert.equal(board.loadState().browseJobs[S(1)].fix.state, 'working');
    turn(S(21), [['u', 'fix', 300000], ['a', '✅ 완료 — 필터 고침\n\n확인할 곳\n- https://dev.demo.test/orders — 필터', 200000]]);
    agents.push({ id: 'dada0021', kind: 'background', sessionId: S(21), cwd, name: '🔧 AI 테스트 문제 고치기', status: 'idle', startedAt: 3 }); setAgents();
    await board.buildBoard();
    st = board.loadState();
    assert.equal(st.browseJobs[S(1)].fix.state, 'rerun');
    const rq = st.queue.find((x) => x.ref === 'browsecheck:' + S(1)); assert.ok(rq, '재시험 대기열에');
    // ⑤ 재시험도 문제 → 사람 확인 · 더 안 돌림
    st.queue = st.queue.filter((x) => x !== rq); st.qStarted[rq.qid] = { id: 'dada0031', at: new Date(Date.now() - 100000).toISOString() }; board.saveState(st);
    turn(S(31), [['u', 'x', 100000], ['a', '⏸ 답 필요 — AI 테스트 문제 1개\n- 1 | 문제 | https://dev.demo.test/orders | o2.png | 아직 그대로', 50000]]);
    agents.push({ id: 'dada0031', kind: 'background', sessionId: S(31), cwd, name: '🤖 AI 테스트(고친 뒤): 주문 필터', status: 'idle', startedAt: 4 }); setAgents();
    await board.buildBoard(); d = await board.buildBoard();
    st = board.loadState();
    assert.equal(st.browseJobs[S(1)].fix.state, 'done'); assert.equal(st.browseJobs[S(1)].fix.again, true);
    assert.equal(st.queue.filter((x) => x.ref === 'browsecheck:' + S(1)).length, 0, '재시험은 1번만');
    assert.deepEqual(d.browse[S(1)].fix, { state: 'done', room: 'dada0021', rerun: true, again: true });
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); delete process.env.FAKE_AGENTS; board.resetAgentsCache(); }
});
