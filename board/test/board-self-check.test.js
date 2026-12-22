// ✍ 내 크롬 칸에 «상황판 주소 + 끝난 일 테스트·통과면 완료 처리» — 맥 크롬이 아니라 서버 AI 테스트로
//   브라우저 도구가 없는 서버는 맥 크롬이 대신 — 끝난 일 목록과 그 확인 주소(개발 사이트)를 열 사이트로 같이 넘김
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: undefined, mac: true });
test.after(() => sb.cleanup());
const BROWSE = path.join(sb.root, 'bin', 'browse');
fs.writeFileSync(BROWSE, '#!/bin/sh\n', { mode: 0o755 });
fs.mkdirSync(path.join(sb.dir, 'runner'), { recursive: true });
fs.writeFileSync(path.join(sb.dir, 'runner', 'dev-chrome.sh'), '#!/bin/bash\necho runner\n');
fs.writeFileSync(path.join(sb.dir, 'runner', 'dev-chrome.ps1'), '# ps1\n');
fs.writeFileSync(path.join(sb.home, 'dev-server', 'projects.json'), JSON.stringify([
  { key: 'demo', name: 'Demo', dir: path.join(sb.root, 'proj'), stateFile: 'session-state.md', devUrl: 'https://dev.demo.test', prodUrl: 'https://demo.test', devLogin: true },
]));
const sid = (n) => 'cccc' + String(n).padStart(4, '0') + '-0000-0000-0000-000000000000';
const rid = (n) => 'cafe' + String(n).padStart(4, '0');



test('✍ 상황판 주소 → 서버 AI 테스트(통과면 완료) · 브라우저 도구 없으면 맥 크롬에 대상·사이트', async () => {
  const cwd = path.join(sb.root, 'proj');
  const agents = [];
  for (let i = 1; i <= 3; i++) agents.push({ id: rid(i), kind: 'background', sessionId: sid(i), cwd, name: '일 ' + i, status: 'idle', startedAt: 1 });
  process.env.FAKE_AGENTS = JSON.stringify(agents);
  const d = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
  fs.mkdirSync(d, { recursive: true });
  for (const a of agents) {
    const rep = '✅ 완료 — ' + a.name + '\n\n확인할 곳\n- https://dev.demo.test/p' + a.id + ' — 화면 [as=owner]\n- https://demo.test/x — 운영 보기';
    fs.writeFileSync(path.join(d, a.sessionId + '.jsonl'), [
      JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - 60000).toISOString(), message: { role: 'user', content: '일' } }),
      JSON.stringify({ type: 'assistant', timestamp: new Date(Date.now() - 30000).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: rep }] } }),
    ].join('\n') + '\n');
  }
  // 하나는 이미 완료 처리 — 대상에서 빠짐
  const s0 = board.loadState(); s0.completed = { [sid(3)]: { confirmedAt: new Date().toISOString() } }; board.saveState(s0);
  board.resetAgentsCache();
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (body, sock) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: '/api/mac-jobs', method: 'POST', agent: false, headers: { 'x-test-sock': sock || 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
      (r) => { let t = ''; r.on('data', (c) => t += c); r.on('end', () => { let j = {}; try { j = JSON.parse(t || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
    pr.on('error', no); pr.end(JSON.stringify(body || {}));
  });
  const ask = 'http://localhost:8800/ 여기 업무완료된 거 보고 테스트 진행해. 그리고 통과면 완료처리 해줘';
  try {
    // 다른 포트(다른 서버 상황판)는 상황판 자신이 아님 → 예전처럼 맥 크롬 일
    let r = await req({ free: { text: '제목 읽기 http://localhost:8801/' } });
    assert.equal(r.code, 200, JSON.stringify(r.j)); assert.ok(!r.j.server);
    { const s = board.loadState(); for (const k of Object.keys(s.macJobs || {})) delete s.macJobs[k]; board.saveState(s); }
    // 테스트 요청이 아닌 상황판 일 → 받지 않음
    r = await req({ free: { text: 'http://localhost:8800/ 여기 카드 색 바꿔' } });
    assert.equal(r.code, 400); assert.match(r.j.message, /새 작업/);
    // 서버 AI 테스트로 — 맥 일 안 생김 · 완료 처리한 방은 뺌 · 통과면 완료 표시
    r = await req({ free: { text: ask } });
    assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.server, true); assert.match(r.j.message, /완료 처리/);
    let st = board.loadState();
    assert.equal(Object.keys(st.macJobs || {}).length, 0, '맥 크롬 일 안 만듦');
    assert.ok(st.browseJobs[sid(1)] && st.browseJobs[sid(2)], '끝난 일 2개');
    assert.ok(!st.browseJobs[sid(3)], '이미 완료 처리한 일은 뺌');
    assert.equal(st.browseJobs[sid(1)].doneOnPass, true);
    assert.equal(st.queue.filter((q) => /^browsecheck:all:demo:/.test(q.ref)).length, 1);
    // 같은 요청 또 → 이미 맡긴 것은 다시 안 들어감
    assert.equal((await req({ free: { text: ask } })).code, 400);
    // 통과로 셈 → 설정(browseAutoDone)이 꺼져 있어도 doneWant
    const q = st.queue.find((x) => /^browsecheck:all:demo:/.test(x.ref));
    st.qStarted = st.qStarted || {}; st.qStarted[q.qid] = { id: 'cafe0100', at: new Date(Date.now() - 20000).toISOString() };
    st.queue = st.queue.filter((x) => x.qid !== q.qid); board.saveState(st);
    const shots = path.join(sb.home, '.claude', 'jobs', 'cafe0100', 'shots'); fs.mkdirSync(shots, { recursive: true });
    for (let i = 0; i < 10; i++) fs.writeFileSync(path.join(shots, i + '.png'), 'x');
    const keys = [sid(1), sid(2)].sort((a, b) => st.browseJobs[a].b - st.browseJobs[b].b);
    const data = await board.buildBoard();
    const rep = '✅ 완료 — 묶음\n' + keys.map((k, i) => '## 항목 ' + (i + 1) + ' | 방 x\n' + [1, 2].map((n) => '- ' + n + ' | 통과 | u | s.png | 화면 보임').join('\n')).join('\n');
    const rooms = keys.map((k) => ({ sessionId: k, name: '일', lastReport: data.rooms.find((x) => x.sessionId === k).lastReport }))
      .concat([{ id: 'cafe0100', status: { code: 'done' }, lastReport: rep, lastReportAt: Date.now() }]);
    const s2 = board.browseSettle(rooms);
    assert.ok(s2 && s2.browseJobs[keys[0]].result.doneWant, '통과 → 완료 처리 대상(설정 꺼져 있어도 · 직접 요청) ' + JSON.stringify(s2 && s2.browseJobs[keys[0]].result));
    board.resetAgentsCache();
    assert.equal(await board.browseAutoDoneTick(), 2, '둘 다 완료 처리');
    assert.ok(board.loadState().completed[keys[0]].autoDone);

    // 브라우저 도구가 없는 서버 → 맥 크롬 일: 대상 목록·확인 주소 사이트·시험 계정 열기 주소 · 운영 주소는 열 사이트에 안 넣음
    const s3 = board.loadState(); delete s3.completed[sid(1)]; delete s3.browseJobs[sid(1)]; board.saveState(s3);
    board.resetAgentsCache();
    fs.unlinkSync(BROWSE);
    r = await req({ free: { text: ask } });
    assert.equal(r.code, 200, JSON.stringify(r.j)); assert.ok(!r.j.server);
    const mj = Object.values(board.loadState().macJobs)[0];
    assert.deepEqual(mj.sites.sort(), ['dev.demo.test', 'localhost:8800']);
    assert.match(mj.card, /일 1/); assert.doesNotMatch(mj.card, /일 3/);
    assert.match(mj.card, /localhost:8800\/api\/open-as\?project=demo&as=owner/);
    assert.match(mj.card, /완료 처리/); assert.match(mj.card, /운영 배포/);
    assert.match(board.macPrompt(mj), /dev\.demo\.test/);
  } finally { board.server.close(); }
});
