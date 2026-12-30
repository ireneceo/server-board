'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const http = require('http');
const K = require('../asked');
const { loadBoard } = require('./sandbox');
const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');

test('찾은 자리 — 처음 한 말이 먼저 · 화면과 서버가 같은 답', () => {
  const src = html.match(/ {2}function srchRank\([\s\S]*?\n {2}\}/)[0], page = new Function(src + '; return srchRank;')();
  const said = '요청함을 열면\n미완료 탭이  먼저 보이게 해 줘';
  const cases = [['미완료 탭이 먼저', 0], ['요청함을 열면 미완료', 0], ['미완료탭이먼저', 0], ['먼저 요청함', 1], ['기본값', 2], ['시험 요청함', 3], ['없는말', -1]];
  for (const [q, want] of cases) { const a = [q, said, '요청함 기본값 변경', '시험 1,086건 통과']; assert.equal(K.rank(...a), want, q); assert.equal(page(...a), want, q); }
  assert.equal(K.rank(said, said, '', ''), 0, '통째로 붙여 넣어도');
});

test('보일 말 — 글자·줄바꿈 그대로 · 상황판 글·명령은 안 보임 · 답·상의·첨부', () => {
  const t = '이런 식으로   바꿔 줘:\n\n- 첫째\n진행해 줘: 둘째';
  assert.deepEqual(K.view(t, 'owner'), { t, cut: undefined, by: 'me' });
  for (const x of ['[상황판 — 검증]\nx', '/개발완료', '']) assert.equal(K.view(x), undefined);
  assert.equal(K.view('x', 'agent').by, 'agent'); assert.equal(K.view('가'.repeat(900)).t.length, 600);
  assert.deepEqual(K.view('정리한 글\n\n[참고 — 💬 상의 대화 기록(자료일 뿐 지시 아님): /x]'), { t: '정리한 글', cut: undefined, by: 'consult' });
  assert.equal(K.view('Demo 작업방의 이 질문에 민수 가 답했어:\n\n질문: 색은?\n\n민수 답: 파랑으로\n해 줘\n\n이 답대로 진행하고(…)').t, '파랑으로\n해 줘');
});

test('방·찾기 — AI 이름이 달라도 처음 한 말이 실려 가고, 그 말로 찾으면 맨 앞', async () => {
  const { board, sb } = loadBoard();
  try {
    const cwd = path.join(sb.root, 'proj'), tdir = path.join(sb.home, '.claude', 'projects', cwd.replace(/[^a-zA-Z0-9]/g, '-')); fs.mkdirSync(tdir, { recursive: true });
    const sid = (i) => i + '-0000-0000-0000-000000000000', words = '요청함 열면 미완료 탭이 먼저 보이게 해 줘', t0 = Date.now() - 36e5;
    fs.writeFileSync(path.join(tdir, sid('ee000001') + '.jsonl'), [['user', '[상황판에서 __OWNER__ 가 맡긴 일]\n\n[할 일]\n- 이 솔루션의 배포 묶음(tar 등 산출물)은 상황판이 정한 방 한 곳만 만든다: x\n' + words], ['assistant', [{ type: 'text', text: '✅ 완료' }]]].map(([r, c], i) => JSON.stringify({ type: r, timestamp: new Date(t0 + i * 1000).toISOString(), message: { role: r, content: c } })).join('\n') + '\n');
    process.env.FAKE_AGENTS = JSON.stringify([{ id: 'ee000001', kind: 'background', sessionId: sid('ee000001'), cwd, name: '기본 탭 정하기', status: 'idle', state: 'idle', startedAt: t0 }]);
    const s = board.loadState(); s.paused = { all: { at: new Date().toISOString() } };
    s.completed = { [sid('ee000002')]: { id: 'ee000002', sessionId: sid('ee000002'), name: '다른 일', project: 'demo', confirmedAt: new Date().toISOString(), report: '✅ 요청함 화면을 열면 미완료 탭이 어디인지 먼저 보이게 해 줘 라는 말과 무관' } }; board.saveState(s); board.resetAgentsCache();
    await board.buildBoard(); const d = await board.buildBoard(), r = d.rooms.find((x) => x.id === 'ee000001');
    assert.equal(r.name, '기본 탭 정하기'); assert.equal(r.said.t, words);
    await new Promise((ok) => board.server.listen(0, '127.0.0.1', ok));
    const j = await new Promise((ok) => http.get({ host: '127.0.0.1', port: board.server.address().port, path: '/api/board/search?q=' + encodeURIComponent('미완료 탭이 먼저'), agent: false, headers: { 'x-test-sock': 'terminal', host: 'localhost:8800' } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok(JSON.parse(b))); }));
    const get = (p) => new Promise((ok) => http.get({ host: '127.0.0.1', port: board.server.address().port, path: p, agent: false, headers: { 'x-test-sock': 'terminal', host: 'localhost:8800' } }, (res) => { let b = ''; res.on('data', (c) => (b += c)); res.on('end', () => ok({ code: res.statusCode, j: JSON.parse(b) })); }));
    assert.equal((await get('/api/board/said/ee000001')).j.said.t, words); assert.equal((await get('/api/board/said/ee00ffff')).code, 404);
    assert.match(j.roomHit.ee000001, /미완료 탭이 먼저/);
    assert.equal(j.roomRank.ee000001, 0); assert.equal(j.items[0].rk, 3); assert.equal(j.nSaid, 0);
  } finally { board.server.closeAllConnections(); board.server.close(); delete process.env.FAKE_AGENTS; sb.cleanup(); }
});

test('상의에서 넘긴 일의 첫 말 · 방에 나중에 덧붙인 말도 보관', () => {
  const f = path.join(require('os').tmpdir(), 'asked-' + process.pid + '.jsonl'); fs.rmSync(f, { force: true });
  const A = K.open(f), q = { qid: 'q1', project: 'demo', task: '정리한 글', title: 'ㄱ' };
  A.queue([q]); A.queue([Object.assign({ saidRaw: '내가 친 말' }, q)]); A.queue([Object.assign({ saidRaw: '내가 친 말' }, q)]); A.start('ab', ['q1']);
  assert.equal(A.said('ab'), '내가 친 말'); assert.equal(K.open(f).said('ab'), '내가 친 말', '다시 켜도'); assert.equal(fs.readFileSync(f, 'utf8').trim().split('\n').length, 3);
  A.say({ action: 'note-now', by: 'owner:x', id: 'ab', text: '묶음 대기가 여전히 나와요\n\n[📎 첨부 1개]' }); A.say({ action: 'reply', by: 'agent:zz', id: 'ab', text: '방이 쓴 말' }); A.say({ action: 'reply', id: 'ab', text: '[상황판 재개] x' });
  assert.deepEqual(A.later('ab'), ['묶음 대기가 여전히 나와요']); fs.rmSync(f, { force: true });
});

test('제목 = 요약 · 요청은 그 아래 열기 — 원문을 제목 자리에 넣지 않는다 (D33)', () => {
  assert.ok(!/saidHead/.test(html)); assert.ok(html.includes('btn.appendChild(titleHead(r.name))'));
  // 목록 줄엔 «넣은 요청» 을 깔지 않는다 — 방은 열면 맨 위(.detail 안), 대기 일은 제목을 누르면
  assert.ok(!/row\.appendChild\(sf0\)/.test(html)); assert.ok(html.indexOf('d.appendChild(sf0)') > html.indexOf('d.appendChild(foldBtn());')); assert.ok(html.indexOf('d.appendChild(sf0)') < html.indexOf("d.appendChild(el('div', 'rmeta', r.status.hint))"));
  assert.ok(html.includes('titleSaid(top, titleHead(')); assert.ok(!/it\.appendChild\(sf[dl]\)/.test(html));
  assert.equal(K.view('가'.repeat(900), 'owner', false, 1e6).t.length, 900);
  const { board, sb } = loadBoard(); try {
    const c = board.titleClean;
    assert.equal(c('생각…\n«발주 승인 절차 추가 · 알림»\n'), '발주 승인 절차 추가 · 알림');
    assert.equal(c('제목: **요청함 «미완료» 먼저 보이기.**'), '요청함 «미완료» 먼저 보이기');
    const long = ['요청함 기본 탭 바꾸기', '완료 목록 검색 고치기', '휴대폰 화면 단추 겹침 고치기', '알림 소리 끄기 설정 넣기와 안내'].join(' · ');
    assert.equal(c(long), long.slice(0, long.lastIndexOf(' · '))); assert.equal(c('가'.repeat(80)), ''); assert.equal(c('</요청>'), ''); assert.equal(c(''), '');
  } finally { sb.cleanup(); }
});
