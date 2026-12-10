// 🤖 확인 방 소통 — 막히면 묻고(⏸ · /api/asks) → 주인 답 → 같은 방이 이어서 → 마지막 보고로 셈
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
const SO = 'cccc0001-0000-0000-0000-000000000000', SC = 'cccc0002-0000-0000-0000-000000000000';
const turn = (sid, lines) => fs.writeFileSync(path.join(tdir, sid + '.jsonl'), lines.map(([who, text, ago]) => JSON.stringify(who === 'u'
  ? { type: 'user', timestamp: new Date(Date.now() - ago).toISOString(), message: { role: 'user', content: text } }
  : { type: 'assistant', timestamp: new Date(Date.now() - ago).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text }] } })).join('\n') + '\n');

test('묻기 → 답 → 이어서 → 마지막 보고로 셈', async () => {
  turn(SO, [['u', '프린터 화면', 90000], ['a', '✅ 완료 — 프린터 상태 화면\n\n확인할 곳\n- https://dev.demo.test/print — 상태 표\n- https://dev.demo.test/print/log — 기록', 80000]]);
  const agents = [{ id: 'cafe0001', kind: 'background', sessionId: SO, cwd, name: '프린터 상태 화면', status: 'idle', startedAt: 1 }];
  process.env.FAKE_AGENTS = JSON.stringify(agents); board.resetAgentsCache();
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (p, body, sock) => new Promise((ok, no) => {
    const pr = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
      (r) => { let d = ''; r.on('data', (c) => d += c); r.on('end', () => { let j = {}; try { j = JSON.parse(d || '{}'); } catch (_) {} ok({ code: r.statusCode, j }); }); });
    pr.on('error', no); pr.end(JSON.stringify(body || {}));
  });
  try {
    await board.buildBoard();
    // ① 주인이 «AI 테스트» → 일 글에 소통 규칙(묻는 주소·⏸·답 오면 결과표 전체로 다시)
    let r = await req('/api/browse-check', { room: 'cafe0001', sessionId: SO }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    let st = board.loadState();
    const q = st.queue.find((x) => x.ref === 'browsecheck:' + SO);
    assert.match(q.task, /\/api\/asks <<EOF/); assert.match(q.task, /"room":"\$\(basename "\$CLAUDE_JOB_DIR"\)"/);
    assert.match(q.task, /⏸ 답 필요 — AI 테스트 중 질문/); assert.match(q.task, /결과표 전체로 다시 보고/);
    assert.doesNotMatch(q.task, /비밀번호·인증 코드를 묻/, '비밀번호는 묻지 않는다는 쪽만');
    // ② 확인 방 cafe0002 가 시작 → 한 줄은 보고 한 줄은 막혀 질문 올림(⏸)
    st.qStarted = st.qStarted || {}; st.qStarted[q.qid] = { id: 'cafe0002', at: new Date(Date.now() - 70000).toISOString() };
    st.queue = st.queue.filter((x) => x.qid !== q.qid); board.saveState(st);
    turn(SC, [['u', q.task, 70000], ['a', '⏸ 답 필요 — AI 테스트 중 질문\n결과표:\n- 1 | 통과 | https://dev.demo.test/print | a.png | 화면 보임\n- 2 | 못 봄 | https://dev.demo.test/print/log | - | 답 기다림\n\n**기록 화면은 어느 매장 데이터로 볼까요?**', 60000]]);
    agents.push({ id: 'cafe0002', kind: 'background', sessionId: SC, cwd, name: '🤖 AI 테스트: 프린터 상태 화면', status: 'idle', startedAt: 2 });
    process.env.FAKE_AGENTS = JSON.stringify(agents); board.resetAgentsCache();
    r = await req('/api/asks', { room: 'cafe0002', title: '기록 화면 매장', question: '시험 매장이 둘이에요. **기록 화면은 어느 매장 데이터로 볼까요?**', recommend: '매장 2' }, 'agent');
    assert.equal(r.code, 200, '확인 방이 질문을 올림 ' + JSON.stringify(r.j));
    let d = await board.buildBoard();
    const cr = d.rooms.find((x) => x.id === 'cafe0002');
    assert.equal(cr.status.code, 'waiting', '확인 방은 답 기다림');
    assert.ok(d.asks.some((a) => a.room === 'cafe0002' || (a.question || '').includes('어느 매장')), '맨 위 «답할 것» 에 보임');
    assert.ok(!board.loadState().browseJobs[SO].result, '답 기다리는 동안엔 셈하지 않음');
    assert.equal(d.browse[SO].state, 'waiting');
    // ③ 주인이 답하기 → 같은 방(같은 대화)으로 이어서
    r = await req('/api/rooms/cafe0002/reply', { text: '매장 2 로 봐 주세요' }, 'terminal');
    assert.equal(r.code, 200, JSON.stringify(r.j));
    st = board.loadState();
    const sent = st.queue.find((x) => x.resumeSessionId === SC) || Object.values(st.replies || {}).find((x) => x && x.sessionId === SC);
    const walk = (p) => { let o = ''; let es = []; try { es = fs.readdirSync(p, { withFileTypes: true }); } catch (_) { return o; } for (const e of es) { const f = path.join(p, e.name); if (e.isDirectory()) o += walk(f); else if (/\.jsonl$/.test(e.name) && !f.includes('.claude')) o += fs.readFileSync(f, 'utf8'); } return o; };
    const log = walk(sb.root).split('\n').filter((l) => l.includes('cafe0002') && /reply|resume|send/.test(l)).join('\n');
    assert.ok(sent || log || /이어서 일합니다/.test(r.j.message), '답이 그 방으로 감(대기열 이어하기 또는 바로 전달) ' + JSON.stringify(r.j));
    assert.ok(!(st.queue || []).some((x) => x.resumeSessionId === SC && board.needsCheck(x)), '이어하기는 «시작 전 선검사» 를 안 거침');
    // ④ 그 방이 답을 받아 남은 줄 확인 → 결과표 전체로 마지막 보고(✅)
    turn(SC, [['u', q.task, 70000], ['a', '⏸ 답 필요 — AI 테스트 중 질문\n- 1 | 통과 | u1 | a.png | 화면 보임\n- 2 | 못 봄 | u2 | - | 답 기다림', 60000], ['u', '매장 2 로 봐 주세요', 30000],
      ['a', '✅ 완료 — AI 테스트 통과 2/2\n결과표:\n- 1 | 통과 | https://dev.demo.test/print | a.png | 화면 보임\n- 2 | 통과 | https://dev.demo.test/print/log | b.png | 화면 보임', 10000]]);
    board.resetAgentsCache();
    d = await board.buildBoard();
    const res = board.loadState().browseJobs[SO].result;
    assert.ok(res, '마지막 보고에서 셈함');
    assert.deepEqual([res.pass, res.problem, res.unseen, res.of], [2, 0, 0, 2]);
    assert.ok(res.noAuto && res.noAuto.some((w) => /^shots/.test(w)), '사진이 없으면 AI 검수는 안 함');
    assert.match(d.browse[SO].state, /done|off/);
    // ⑤ 또 묻고 답받아 다시 보고하면 다시 셈(나중 보고가 이김)
    turn(SC, [['u', q.task, 70000], ['a', '✅ 완료 — 2/2', 10000], ['u', '로그 화면 한 번 더', 5000], ['a', '✅ 완료 — AI 테스트\n- 1 | 통과 | u1 | a.png | 화면 보임\n- 2 | 문제 | u2 | b.png | 날짜가 비어 있음', 1000]]);
    board.resetAgentsCache();
    await board.buildBoard();
    const res2 = board.loadState().browseJobs[SO].result;
    assert.deepEqual([res2.pass, res2.problem, res2.again], [1, 1, true]);
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); delete process.env.FAKE_AGENTS; board.resetAgentsCache(); }
});

test('보고 내용 대조 — 다름은 문제로 셈 · 최대 5개', () => {
  const rep = '✅ 완료\n결과표:\n- 1 | 통과 | https://dev.demo.test/a | a.png | 화면 보임\n- 2 | 통과 | https://dev.demo.test/b | b.png | 화면 보임\n- 대조 | 맞음 | 목록 3개 보임 | a.png\n- 대조 | 다름 | 저장 누르면 알림 | b.png | 알림 없음\n- claim | can\'t tell | 메일 발송 | - | 발송 안 누름';
  const t = board.browseTally(rep, 2);
  assert.deepEqual(t.fact, { ok: 1, diff: 1, na: 1 });
  assert.equal(t.pass, 2); assert.equal(t.problem, 1, '다름 1 → 문제 1');
  const many = Array.from({ length: 8 }, () => '- 대조 | 맞음 | x | -').join('\n');
  assert.equal(board.browseTally('- 1 | 통과 | u | x.png | 화면 보임\n' + many, 1).fact.ok, 5, '최대 5개');
  assert.equal(board.browseTally('- 1 | 통과 | u | x.png | 화면 보임', 1).fact, undefined, '대조 줄 없으면 예전 모양');
});
