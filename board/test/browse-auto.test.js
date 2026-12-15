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
const sid = (n) => 'aaaa' + String(n).padStart(4, '0') + '-0000-0000-0000-000000000000';
const rid = (n) => 'abcd' + String(n).padStart(4, '0');
const say = (s, rep, ago) => fs.writeFileSync(path.join(tdir, s + '.jsonl'), [
  JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - ago - 10000).toISOString(), message: { role: 'user', content: '일' } }),
  JSON.stringify({ type: 'assistant', timestamp: new Date(Date.now() - ago).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: rep }] } }),
].join('\n') + '\n');

test('묻지 않음 규칙 · 사람이 볼 것 줄 읽기 · 빈 결과표', () => {
  const items = [{ r: { id: rid(1), name: '일 1', lastReport: '✅' }, links: [{ url: 'https://dev.demo.test/a' }, { url: 'https://dev.demo.test/b' }] }];
  const proj = { key: 'demo', name: 'Demo' };
  const auto = board.browseBulkTask(proj, items, { auto: true });
  assert.match(auto, /묻지 않음|No asking/);
  assert.doesNotMatch(auto, /\/api\/asks <<EOF/, '자동 글에는 묻는 주소가 없음');
  assert.match(auto, /사람이 볼 것|needs a person/);
  assert.match(auto, /- 2 \| (통과\/문제\/못 봄|pass\/problem\/not seen) \| https:\/\/dev\.demo\.test\/b/, '채워 쓸 빈 결과표');
  const man = board.browseBulkTask(proj, items);
  assert.match(man, /\/api\/asks/, '사람이 누른 테스트는 그대로 묻기');
  assert.deepEqual(board.browseHuman('✅\n## 항목 1\n- 1 | 못 봄 | u | - | 기기\n## 사람이 볼 것\n- 사람 | https://x | 프린터로 찍어 보기\n- 없음'), [{ url: 'https://x', what: '프린터로 찍어 보기' }]);
});

test('자동 시작 → 묻기 막힘 → ⏸ 로 끝나도 셈 · 완료 처리 안 함 · 결과표 다시 받기 한 번', async () => {
  const agents = [];
  for (let i = 1; i <= 4; i++) agents.push({ id: rid(i), kind: 'background', sessionId: sid(i), cwd, name: '일 ' + i, status: 'idle', startedAt: Date.now() - 3 * 3600e3 });
  say(sid(1), '✅ 완료 — 일 1\n\n확인할 곳\n- https://dev.demo.test/p1 — 화면', 2 * 3600e3);
  say(sid(2), '✅ 완료 — 일 2\n\n확인할 곳\n- https://dev.demo.test/p2 — 화면', 2 * 3600e3);
  say(sid(3), '⏸ 답 필요 — 일 3\n\n확인할 곳\n- https://dev.demo.test/p3', 2 * 3600e3);       // ✅ 아님 → 뺌
  say(sid(4), '✅ 완료 — 일 4\n\n확인할 곳\n- https://dev.demo.test/p4', 5 * 24 * 3600e3);    // 72시간 넘음 → 뺌
  process.env.FAKE_AGENTS = JSON.stringify(agents); board.resetAgentsCache();
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (p, body, sock, extra) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: Object.assign({ 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' }, extra || {}) },
      (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
    pr.on('error', no); pr.end(JSON.stringify(body || {}));
  });
  try {
    const projects = board.loadProjects();
    let data = await board.buildBoard();
    // 다른 대기 일이 있으면 안 넣음
    let st = board.loadState(); st.queue.push({ qid: 'human1', project: 'demo', task: '사람 일', createdAt: new Date().toISOString() }); board.saveState(st);
    await board.browseAutoTick(data, projects, Date.now());
    assert.ok(!board.loadState().queue.some((q) => q.autoTest), '사람 일이 줄 서 있으면 안 넣음');
    st = board.loadState(); st.queue = []; board.saveState(st);
    // 끔이면 안 넣음
    assert.equal((await req('/api/browse-auto-test', { project: 'demo', on: false }, 'terminal')).code, 200);
    await board.browseAutoTick(data, projects, Date.now());
    assert.ok(!board.loadState().queue.some((q) => q.autoTest), '끔');
    assert.equal((await req('/api/browse-auto-test', { project: 'demo', on: true }, 'agent')).code, 403, 'AI 방은 못 바꿈');
    assert.equal((await req('/api/browse-auto-test', { project: 'demo', on: true }, 'terminal')).code, 200);
    // 켬 → ✅·72시간 안 2개만 한 묶음
    await board.browseAutoTick(data, projects, Date.now());
    st = board.loadState();
    const q = st.queue.filter((x) => x.autoTest);
    assert.equal(q.length, 1, '묶음 하나');
    assert.match(q[0].ref, /^browsecheck:auto:demo:/);
    const jobs = Object.entries(st.browseJobs).filter(([, v]) => v.qid === q[0].qid);
    assert.deepEqual(jobs.map(([k]) => k).sort(), [sid(1), sid(2)], '✅ 아니거나 오래된 일은 뺌');
    assert.ok(jobs.every(([, v]) => v.autoRun));
    // 첫날은 하루 1묶음 — 또 돌려도 더 안 넣음
    st.queue = []; board.saveState(st);
    await board.browseAutoTick(data, projects, Date.now());
    assert.ok(!board.loadState().queue.some((x) => x.autoTest), '첫날 1묶음');
    // 자동 테스트 방이 시작됨(abcd0100) — 방 번호로든 project 로든 묻기·할 일·Fable 대기 막힘
    st = board.loadState(); st.qStarted = st.qStarted || {}; st.qStarted[q[0].qid] = { id: 'abcd0100', at: new Date(Date.now() - 60000).toISOString() }; board.saveState(st);
    agents.push({ id: 'abcd0100', kind: 'background', sessionId: sid(100), cwd, name: '🤖 AI 자동 테스트 2개', status: 'idle', startedAt: Date.now() - 60000 });
    process.env.FAKE_AGENTS = JSON.stringify(agents); board.resetAgentsCache();
    let r = await req('/api/asks', { room: 'abcd0100', title: 'x', question: 'y?' }, 'agent');
    assert.equal(r.code, 409, JSON.stringify(r.j));
    r = await req('/api/asks', { project: 'demo', title: 'x', question: 'y?' }, 'agent', { 'x-test-room': 'abcd0100' });
    assert.equal(r.code, 409, 'project 만 적어도 막힘');
    r = await req('/api/todos', { project: 'demo', title: 'x' }, 'agent', { 'x-test-room': 'abcd0100' });
    assert.equal(r.code, 409);
    r = await req('/api/asks', { room: rid(1), title: '보통 방', question: 'y?' }, 'agent');
    assert.equal(r.code, 200, '보통 방은 그대로 물음 ' + JSON.stringify(r.j));
    // 규칙을 어기고 ⏸ 로 끝나도 셈 · «통과» 줄 하나는 본 것 칸 없음 → 결과표 다시 받기 한 번
    const rep = '⏸ 답 필요 — 질문\n## 항목 1 | 방 abcd0001\n- 1 | 통과 | https://dev.demo.test/p1 | 1-1-d.png | 화면 보임\n## 항목 2 | 방 abcd0002\n- 1 | 통과 | https://dev.demo.test/p2 | 2-1-d.png\n## 사람이 볼 것\n- 사람 | https://dev.demo.test/p2 | 휴대폰에서 보기';
    const k1 = jobs.find(([, v]) => v.b === 1)[0], k2 = jobs.find(([, v]) => v.b === 2)[0];
    const shots = path.join(sb.home, '.claude', 'jobs', 'abcd0100', 'shots'); fs.mkdirSync(shots, { recursive: true });
    for (let i = 0; i < 6; i++) fs.writeFileSync(path.join(shots, i + '.png'), 'x');
    const rooms = [{ sessionId: sid(1), name: '일 1', lastReport: data.rooms.find((x) => x.sessionId === sid(1)).lastReport }, { sessionId: sid(2), name: '일 2', lastReport: data.rooms.find((x) => x.sessionId === sid(2)).lastReport },
      { id: 'abcd0100', sessionId: sid(100), cwd, name: '🤖 AI 자동 테스트 2개', status: { code: 'waiting' }, lastReport: rep, lastReportAt: Date.now() }];
    board.setTeamForTest({ browseAutoDone: true });   // 설정 «다 통과하면 완료 처리까지» 켬 — 자동 테스트도 완료 처리 대상
    const s2 = board.browseSettle(rooms);
    board.setTeamForTest({});
    assert.ok(s2, '⏸ 여도 셈');
    assert.equal(s2.browseJobs[k1].result.pass, 1);
    assert.ok(s2.reviewed[k1] && s2.reviewed[k1].ai, '다 통과 → 👀 AI 검수 표시');
    assert.ok(s2.browseJobs[k1].result.doneWant, '설정이 켜져 있으면 자동 테스트도 완료 처리 대상');
    assert.ok(!s2.browseJobs[k2].result.doneWant, '못 봄 줄이 있으면 완료 처리 안 함');
    assert.equal(s2.browseJobs[k2].result.unseen, 1, '본 것 칸 없는 통과 = 못 봄(A1 그대로)');
    assert.deepEqual(s2.browseJobs[k2].result.human, [{ url: 'https://dev.demo.test/p2', what: '휴대폰에서 보기' }]);
    const nq = s2.queue.filter((x) => x.resumeSessionId === sid(100));
    assert.equal(nq.length, 1, '결과표 다시 받기 한 번');
    assert.match(nq[0].task, /사진 파일을 다시 열어/);
    assert.match(nq[0].task, /항목 2/);
    assert.ok(nq[0].autoTest && !nq[0].priority, '자동 방 다시 받기는 사람 일 뒤로(autoTest)');
    // 다시 보고(항목 2 만 고쳐 씀 — 항목 1 머리줄 없음) → 항목 1 은 앞 결과 유지 · 항목 2 는 다시 셈하되 «nudged» 로 AI 검수 안 함
    const rep2 = '✅ 완료 — AI 자동 테스트\n## 항목 2 | 방 abcd0002\n- 1 | 통과 | https://dev.demo.test/p2 | 2-1-d.png | 목록 3줄 보임';
    const rooms2 = rooms.map((x) => x.id === 'abcd0100' ? Object.assign({}, x, { status: { code: 'done' }, lastReport: rep2, lastReportAt: Date.now() + 1000 }) : x);
    const s3 = board.browseSettle(rooms2);
    assert.equal(s3.browseJobs[k1].result.pass, 1, '항목 1 그대로');
    assert.equal(s3.browseJobs[k2].result.pass, 1);
    assert.ok(s3.browseJobs[k2].result.noAuto.includes('nudged'), '다시 받은 결과는 사람 확인');
    assert.equal(s3.queue.filter((x) => x.resumeSessionId === sid(100)).length, 1, '두 번 보내지 않음');
    // 화면 자료 — 아침 요약 줄
    const v = board.browseView(s3, rooms2);
    assert.ok(v[k1].autoRun && v[k1].settledAt);
    assert.equal((await req('/api/browse-summary-seen', {}, 'terminal')).code, 200);
    assert.equal((await req('/api/browse-summary-seen', {}, 'agent')).code, 403);
    assert.ok(board.loadState().browseSummarySeen['@owner']);
    // 아직 시작 안 한 자동 묶음 + 사람 일이 줄 서면 → 대기열에서 빼고 후보로 (Fable 완료 검증 ④)
    let s5 = board.loadState();
    s5.queue = [{ qid: 'autoq1', project: 'demo', task: 'x', ref: 'browsecheck:auto:demo:autoq1', autoTest: true, createdAt: new Date().toISOString() }, { qid: 'hum2', project: 'demo', task: '사람', createdAt: new Date().toISOString() }];
    s5.browseJobs.zzz = { qid: 'autoq1', project: 'demo', kind: 'check', autoRun: true, at: new Date().toISOString(), n: 1 };
    board.saveState(s5);
    await board.browseAutoTick(data, projects, Date.now());
    s5 = board.loadState();
    assert.ok(!s5.queue.some((q) => q.qid === 'autoq1') && !s5.browseJobs.zzz, '사람 일 오면 자동 묶음을 물림');
    assert.ok(s5.queue.some((q) => q.qid === 'hum2'));
    s5 = board.loadState();
    s5.queue = [{ qid: 'hum3', project: 'demo', task: '사람', createdAt: new Date().toISOString() }];
    s5.qStarted = s5.qStarted || {}; s5.qStarted.autoq2 = { id: 'abcd0200', at: new Date(Date.now() - 120000).toISOString() };
    s5.browseJobs.yy1 = { qid: 'autoq2', project: 'demo', kind: 'check', autoRun: true, at: new Date().toISOString(), n: 1, b: 1, result: { pass: 0, problem: 0, unseen: 1, of: 1, room: 'abcd0200', noAuto: ['not-all-pass'] } };
    s5.browseJobs.yy2 = { qid: 'autoq2', project: 'demo', kind: 'check', autoRun: true, at: new Date().toISOString(), n: 1, b: 2 };
    board.saveState(s5);
    const d6 = { rooms: [{ id: 'abcd0200', sessionId: sid(200), cwd, project: 'demo', name: '🤖 AI 자동 테스트 2개', status: { code: 'working' } }] };
    await board.browseAutoTick(d6, projects, Date.now());
    s5 = board.loadState();
    assert.ok(!s5.browseJobs.yy1 && !s5.browseJobs.yy2, '양보한 방의 중간 결과는 버리고 둘 다 후보로');
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); delete process.env.FAKE_AGENTS; board.resetAgentsCache(); }
});
