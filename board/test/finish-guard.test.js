// 완료 가드 — 🟠 요청과 다름·남은 일·다음 단계 없음은 «모두 완료 처리»·AI 자동 완료가 넘기지 않고, 낱개 ✓ 는 넘기되 완료 기록에 표지 남김
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => sb.cleanup());
const cwd = path.join(sb.root, 'proj');
const tdir = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'));
fs.mkdirSync(tdir, { recursive: true });
const sid = (n) => 'cafe' + String(n).padStart(4, '0') + '-0000-0000-0000-000000000000';
const rid = (n) => 'cafe' + String(n).padStart(4, '0');
const say = (s, rep, ago) => fs.writeFileSync(path.join(tdir, s + '.jsonl'), [
  JSON.stringify({ type: 'user', timestamp: new Date(Date.now() - ago - 10000).toISOString(), message: { role: 'user', content: '[상황판에서 __OWNER__ 가 맡긴 일]\n\n[할 일]\n\n처음 요청' } }),
  JSON.stringify({ type: 'assistant', timestamp: new Date(Date.now() - ago).toISOString(), message: { role: 'assistant', content: [{ type: 'text', text: rep }] } }),
].join('\n') + '\n');

test('«모두 완료 처리» — 표지 방은 남기고 나머지만 · AI 자동 완료도 건너뜀 · 낱개 완료는 표지를 완료 기록에', async () => {
  const reps = {
    1: '✅ 완료 — 그냥 끝',
    2: '✅ 완료 — 다르게 함\n[요청과 다름] A 대신 B 로 만듦',
    3: '✅ 완료 — 일부\n[남은 일] 휴대폰 확인',
    4: '✅ 완료 — 1단계\n[단계 1/2] 다음: 2단계',
  };
  const agents = [];
  for (const n of [1, 2, 3, 4]) { say(sid(n), reps[n], 3600e3); agents.push({ id: rid(n), kind: 'background', sessionId: sid(n), cwd, name: '일 ' + n, status: 'idle', state: 'idle', startedAt: Date.now() - 2 * 3600e3 }); }
  process.env.FAKE_AGENTS = JSON.stringify(agents); board.resetAgentsCache();
  // 다음 단계를 상황판이 대신 넣지 않게(방 4 를 «다음 단계 없음» 으로 두고 보기) — 팀원 방으로 표시
  const st0 = board.loadState(); st0.roomBy = { [rid(4)]: { user: 'm1', name: '팀원' } }; st0.paused = { all: { at: new Date().toISOString() } }; board.saveState(st0);
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const call = (p, body) => new Promise((ok) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method: 'POST', agent: false, headers: { 'x-test-sock': 'terminal', host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' } },
      (res) => { let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok([res.statusCode, j]); }); });
    r.end(JSON.stringify(body || {}));
  });
  try {
    const data = await board.buildBoard();
    const r2 = data.rooms.find((r) => r.id === rid(2));
    assert.equal(r2.fm.marks.diff, 'A 대신 B 로 만듦');
    assert.equal(r2.fm.hold, 'diff');
    const r4 = data.rooms.find((r) => r.id === rid(4));
    assert.equal(r4.fm.next.missing, true); assert.equal(r4.fm.next.member, true);
    const [c, j] = await call('/api/rooms/confirm-done', { project: 'demo' });
    assert.equal(c, 200, JSON.stringify(j));
    assert.deepEqual(j.done.map((d) => d.id), [rid(1)]);
    assert.deepEqual(j.held.map((h) => h.id + ':' + h.why).sort(), [rid(2) + ':diff', rid(3) + ':left', rid(4) + ':no-next']);
    assert.match(j.message, /결과 꼭 확인할 3개는 남김/);
    // AI 자동 완료 — 통과로 doneWant 가 붙어도 표지 방은 건너뜀
    const st = board.loadState();
    st.browseJobs = { [sid(2)]: { kind: 'check', doneOnPass: true, result: { doneWant: true, pass: 1, of: 1 } } };
    st.reviewed = { [sid(2)]: { by: 'AI 테스트', at: new Date().toISOString(), ai: true } };
    board.saveState(st);
    assert.equal(await board.browseAutoDoneTick(), 0);
    assert.equal(board.loadState().browseJobs[sid(2)].result.doneSkip, 'hold-diff');
    assert.equal(board.loadState().completed[sid(2)], undefined);
    // 낱개 완료(사람) — 넘어가고 완료 기록에 표지
    const a3 = agents.find((a) => a.id === rid(3));
    await board.confirmRoom(a3, { key: 'demo', name: 'Demo' });
    const c3 = board.loadState().completed[sid(3)];
    assert.equal(c3.marks.left, '휴대폰 확인'); assert.equal(c3.hold, 'left');
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); delete process.env.FAKE_AGENTS; board.resetAgentsCache(); }
});
