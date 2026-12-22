'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: undefined });
test.after(() => sb.cleanup());

const now = Date.now();
const done = (i, o) => Object.assign({ sessionId: '00000000-0000-4000-8000-' + String(i).padStart(12, '0'), id: String(i).padStart(8, '0'), name: '일 ' + i, project: i % 2 ? 'demo' : 'other',
  confirmedAt: new Date(now - i * 60000).toISOString(), report: '✅ 완료 ' + i + '\n' + 'ㄱ'.repeat(1000) + (i === 77 ? ' 바나나찾기' : ''), links: [] }, o || {});

test('끝난 일 — 최근 30건 요약 + 6시간 안 묶음 · 개수는 거른 뒤에', () => {
  const completed = [];
  for (let i = 0; i < 100; i++) completed.push(done(i, i === 90 ? { bulk: { bid: 'b1', at: new Date(now - 3600e3).toISOString() } } : i === 95 ? { bulk: { bid: 'b0', at: new Date(now - 7 * 3600e3).toISOString() } } : null));
  const o = board.liteBoard({ rooms: [], completed });
  assert.equal(o.doneCount, 100);
  assert.equal(o.doneLite, true);
  assert.deepEqual(o.doneByProj, { demo: 50, other: 50 });
  assert.deepEqual(board.liteBoard({ rooms: [], completed: [done(1, { project: undefined })] }).doneByProj, { '-': 1 }, '솔루션 칸 빈 것은 찾기와 같은 «-»');
  assert.equal(o.completed.length, 31, '30건 + 6시간 안 묶음 1건(7시간 지난 묶음은 빠짐)');
  assert.ok(o.completed.some((c) => c.bulk && c.bulk.bid === 'b1'));
  assert.ok(o.completed[0].report.length <= 401 && o.completed[0].cut, '보고는 앞 400자');
  // 팀원 — 맡은 솔루션만 · 개수도 그 안에서만 (Fable ⑤)
  const who = { role: 'member', user: 'm1', name: 'M', projects: ['demo'] };
  const lo = board.liteBoard(board.scopeBoard({ rooms: [], completed, projects: [{ key: 'demo' }, { key: 'other' }] }, who));
  assert.equal(lo.doneCount, 50);
  assert.deepEqual(lo.doneByProj, { demo: 50 });
});

test('맡긴 일 줄 — 규칙 글 속 «[할 일]»·«([Task])» 이 아니라 홀로 있는 표시 줄에서 가름(한·영 · 화면 함수도)', () => {
  const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
  const src = html.match(/var NOTE_RE = \/.*\/;/)[0] + html.match(/function askedOf\(fp\) \{.*\}/)[0];
  const askedOf = new Function(src + '; return askedOf;')();
  for (const [rule, mark] of [['- 처음 맡긴 일(아래 [할 일])과 견준다(2026-12-20)', '[할 일]'], ['- compare with the original request below ([Task]) (2026-12-20)', '[Task]']]) {
    const full = '[머리]\n' + rule + '\n\n' + mark + '\n사과 고치기\n[할 일] 글자가 든 줄';
    const lite = board.liteRoom({ id: 'dddddddd', status: { code: 'done' }, firstPrompt: full, lastReport: '' }).firstPrompt;
    assert.ok(lite.startsWith(mark + '\n사과 고치기'), lite);
    for (const fp of [full, lite]) assert.equal(askedOf(fp), '사과 고치기\n[할 일] 글자가 든 줄');
  }
  assert.equal(askedOf('그냥 연 방 [할 일] 얘기'), '');
  assert.equal(askedOf(null), '');
});

test('방 미리보기 — [할 일] 표시 남김 · 기록 없음(null) 그대로 · 진행 중 방은 보고 전체', () => {
  const head = '[상황판에서 __OWNER__ 가 맡긴 일]\n' + '- 규칙\n'.repeat(400);
  const fin = board.liteRoom({ id: 'aaaaaaaa', status: { code: 'done' }, firstPrompt: head + '[할 일]\n사과 고치기 ' + 'ㄴ'.repeat(900), lastReport: '✅ 완료\n' + 'ㄷ'.repeat(500), links: [{ url: 'https://x' }] });
  assert.match(fin.firstPrompt, /^\[할 일\]\n사과 고치기/);
  assert.ok(fin.firstPrompt.length <= 401);
  assert.ok(fin.lastReport.length <= 201);
  assert.deepEqual(fin.cut, { fp: true, lr: true });
  assert.equal(fin.links.length, 1, '링크는 자르지 않음');
  assert.ok(fin.th);
  const gone = board.liteRoom({ id: 'bbbbbbbb', status: { code: 'off' }, firstPrompt: 'x', lastReport: null });
  assert.equal(gone.lastReport, null);
  assert.equal(gone.cut, undefined);
  const wait = board.liteRoom({ id: 'cccccccc', status: { code: 'waiting' }, firstPrompt: '짧은 일', lastReport: '⏸ 답 필요\n' + 'ㄹ'.repeat(3000) + '\n**이렇게 할까요?**' });
  assert.match(wait.lastReport, /이렇게 할까요\?\*\*$/, '맨 끝 질문이 남음');
  assert.equal(wait.cut, undefined);
  const huge = board.liteRoom({ id: 'dddddddd', status: { code: 'working' }, firstPrompt: '', lastReport: 'ㅁ'.repeat(20000) + '끝' });
  assert.ok(huge.lastReport.length < 8400 && huge.lastReport.endsWith('끝'));
});

test('큰 글 묶음 번호 — 같으면 큰 글 빼고 · 방 하나만 바뀌면 그 방만', () => {
  const rooms = [{ id: 'aaaaaaaa', status: { code: 'working' }, firstPrompt: 'a', lastReport: 'A', links: [] }, { id: 'bbbbbbbb', status: { code: 'working' }, firstPrompt: 'b', lastReport: 'B', links: [] }];
  const first = board.liteHeavy(board.liteBoard({ rooms, completed: [done(1)] }), { headers: {} });
  assert.ok(first.heavy && first.completed.length === 1);
  const same = board.liteHeavy(board.liteBoard({ rooms, completed: [done(1)] }), { headers: { 'x-board-heavy': first.heavy } });
  assert.equal(same.heavySame, true); assert.equal(same.completed, undefined); assert.equal(same.rooms[0].lastReport, undefined);
  assert.equal(same.doneCount, 1, '개수는 늘 옴');
  const r2 = [rooms[0], Object.assign({}, rooms[1], { lastReport: 'B2' })];
  const delta = board.liteHeavy(board.liteBoard({ rooms: r2, completed: [done(1)] }), { headers: { 'x-board-heavy': first.heavy } });
  assert.equal(delta.heavyBase, first.heavy);
  assert.equal(delta.rooms[0].heavyKept, true); assert.equal(delta.rooms[1].lastReport, 'B2'); assert.equal(delta.doneKept, true);
});

test('찾기·한 건·방 전문·기록 — 주소로', async () => {
  const st = path.join(sb.dir, 'state.json');
  let cur = {}; try { cur = JSON.parse(fs.readFileSync(st, 'utf8')); } catch (_) {}
  cur.completed = {}; for (let i = 0; i < 100; i++) { const c = done(i); c.project = 'demo'; cur.completed[c.sessionId] = c; }
  fs.writeFileSync(st, JSON.stringify(cur));
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const req = (p, { method = 'GET', body, headers = {} } = {}) => new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, headers: Object.assign({ 'x-test-sock': 'terminal', host: 'localhost:8800' }, body ? { 'content-type': 'application/json', origin: 'http://localhost:8800' } : {}, headers) }, (res) => { let b = ''; res.on('data', (d) => { b += d; }); res.on('end', () => ok({ code: res.statusCode, body: b, headers: res.headers })); });
    r.on('error', no); if (body) r.write(JSON.stringify(body)); r.end();
  });
  try {
    board.resetAgentsCache();
    const lite = JSON.parse((await req('/api/board', { headers: { 'x-board-lite': '1' } })).body);
    assert.equal(lite.doneCount, 100); assert.equal(lite.completed.length, 30);
    const full = JSON.parse((await req('/api/board')).body);
    assert.equal(full.completed.length, 100, '표시 없는 요청(dev 메뉴·정기 점검)은 예전 그대로 전부');
    assert.ok(full.completed[0].report.length > 1000);
    const s = JSON.parse((await req('/api/board/search?q=' + encodeURIComponent('바나나찾기') + '&p=all&n=40')).body);
    assert.equal(s.total, 1); assert.equal(s.items[0].id, '00000077', '보고 전문(400자 넘는 곳)까지 찾음');
    const pg = JSON.parse((await req('/api/board/search?q=&p=demo&n=40&off=40')).body);
    assert.equal(pg.total, 100); assert.equal(pg.items.length, 40); assert.equal(pg.off, 40);
    const one = JSON.parse((await req('/api/board/done-item/' + s.items[0].sessionId)).body);
    assert.ok(one.ok && one.item.report.length > 1000);
    assert.equal((await req('/api/board/done-item/00000000-0000-4000-8000-999999999999')).code, 404);
    assert.equal((await req('/api/board/room-text/zzzzzzzz')).code, 404);
    const cm = await req('/api/client-mark', { method: 'POST', body: { marks: [{ ev: 'painted', pid: 'abc123def', t: 2100, at: Date.now() - 5000 }, { ev: 'nope', pid: 'abc123def' }, { ev: 'start', pid: 'x' }] } });
    assert.equal(JSON.parse(cm.body).n, 1, '모르는 종류·잘못된 pid 는 버림');
    const cm2 = await req('/api/client-mark', { method: 'POST', body: { marks: [{ ev: 'painted', pid: 'abc123def', t: 2100, at: JSON.parse(cm.body) && 0 }, { ev: 'start', pid: ['abcdef'] }, { ev: 'start', pid: 123456 }] } });
    assert.equal(JSON.parse(cm2.body).n, 1, '문자열 아닌 pid 는 버림');
    const logf = fs.readdirSync(path.join(sb.dir, 'log')).map((f) => path.join(sb.dir, 'log', f)).filter((f) => fs.statSync(f).isFile());
    assert.ok(logf.some((f) => /"client-mark".*"painted"/.test(fs.readFileSync(f, 'utf8'))), '기록에 남음');
    // 화면 파일 — 같으면 304 (느린 폰 길에서 360KB 를 열 때마다 받지 않게)
    const h1 = await req('/', { headers: { 'accept-encoding': 'gzip' } });
    assert.equal(h1.code, 200); assert.ok(h1.headers.etag);
    assert.equal((await req('/', { headers: { 'accept-encoding': 'gzip', 'if-none-match': h1.headers.etag } })).code, 304);
  } finally { board.server.closeAllConnections(); await new Promise((r) => board.server.close(r)); }
});
