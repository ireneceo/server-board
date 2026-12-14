'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard();
test.after(() => { try { board.server.close(); } catch (_) {} sb.cleanup(); });
const auth = board.auth;
let cookie = '';
function call(method, p, sock, body, raw) {
  return new Promise((ok, no) => {
    const port = board.server.address().port;
    const headers = { 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' };
    if (cookie && sock !== 'terminal' && sock !== 'agent') headers.cookie = 'sb_sess_' + (process.env.BOARD_PORT || 8800) + '=' + cookie;
    const pr = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, headers },
      (r) => { const bufs = []; r.on('data', (c) => bufs.push(c)); r.on('end', () => { const d = Buffer.concat(bufs); let j = {}; if (!raw) { try { j = JSON.parse(d.toString() || '{}'); } catch (_) {} } ok({ code: r.statusCode, j, body: d, h: r.headers }); }); });
    pr.on('error', no); pr.end(body ? JSON.stringify(body) : undefined);
  });
}
const W = (p, t) => { fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, t); return p; };

test('서버 파일 — 찾기 범위·막기·권한·하나 받기·여러 개 zip', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const proj = path.join(sb.root, 'proj'), home = sb.home;
  const a = W(path.join(proj, 'docs', '계약서 2026.pdf'), '%PDF-1.4 a');
  const b = W(path.join(proj, 'uploads', 'b', '계약서 사본.pdf'), '%PDF-1.4 bb');
  const c = W(path.join(home, 'notes', '계약서-메모.txt'), 'memo '.repeat(50));
  W(path.join(proj, '.env'), 'DB_PASS=x');
  W(path.join(proj, '.hidden', '계약서.pdf'), 'h');
  W(path.join(home, '.ssh', 'id_ed25519'), 'k');
  W(path.join(home, '.config', 'gh', '계약서.yml'), 'token');
  W(path.join(proj, 'node_modules', 'x', '계약서.js'), 'n');
  W(path.join(proj, 'backups', '계약서.tar.gz'), 'b');
  W(path.join(proj, 'dump', '계약서.sql'), 's');
  W(path.join(proj, 'secret-계약서.txt'), 's');
  const out = W(path.join(sb.root, 'outside', '계약서.pdf'), 'o');
  fs.symlinkSync(out, path.join(proj, '계약서-링크.pdf'));

  // 작업방(AI)·로그인 안 한 길은 못 씀
  assert.equal((await call('POST', '/api/server-files/search', 'agent', { q: '계약서' })).code, 403);
  assert.equal((await call('GET', '/api/server-files/roots', 'agent')).code, 403);

  // 주인(통로 로그인)
  const OID = board.decideWho({ kind: 'terminal' }, null).user;
  await auth.setPassword(OID, 'correct horse battery');
  cookie = auth.createSession(OID, 'tunnel', true, 'ua');
  let r = await call('GET', '/api/server-files/roots', 'tunnel');
  assert.equal(r.code, 200, JSON.stringify(r.j));
  assert.deepEqual(r.j.roots.sort(), [fs.realpathSync(home), fs.realpathSync(proj)].sort());
  assert.equal(r.j.canGet, false, '인증 앱 없으면 받기 못 함');

  assert.equal((await call('POST', '/api/server-files/search', 'tunnel', { q: 'a' })).code, 400, '한 글자');
  r = await call('POST', '/api/server-files/search', 'tunnel', { q: '계약서' });
  assert.equal(r.code, 200, JSON.stringify(r.j));
  const got = r.j.items.map((x) => x.path).sort();
  assert.deepEqual(got, [a, b, c].map((x) => fs.realpathSync(x)).sort(), '숨은·비밀·백업·node_modules·DB 덤프·링크는 안 보임: ' + got.join(', '));
  r = await call('POST', '/api/server-files/search', 'tunnel', { q: '계약서 pdf', root: proj });
  assert.equal(r.j.items.length, 2, '낱말 둘 다 · 찾는 곳 고르기');
  assert.equal((await call('POST', '/api/server-files/search', 'tunnel', { q: '계약서', root: '/etc' })).code, 400, '목록 밖 찾는 곳');
  r = await call('POST', '/api/server-files/search', 'tunnel', { q: path.basename(sb.root) });
  assert.equal(r.j.items.length, 0, '찾는 곳 앞부분(폴더 이름)은 낱말로 안 맞음');

  // 받기 — 인증 앱 없으면 거절
  assert.equal((await call('POST', '/api/server-files/ticket', 'tunnel', { paths: [a] })).code, 403);
  auth.setTotp(OID, auth.newTotpSecret(), 0);
  // 서버 터미널 길(화면 아님)은 거절
  assert.equal((await call('POST', '/api/server-files/ticket', 'terminal', { paths: [a] })).code, 403);
  // 막는 것
  for (const [p, code] of [[path.join(proj, '.env'), 403], [path.join(home, '.ssh', 'id_ed25519'), 403], [path.join(proj, 'backups', '계약서.tar.gz'), 403], [path.join(proj, 'dump', '계약서.sql'), 403],
    [path.join(proj, 'node_modules', 'x', '계약서.js'), 403], [out, 403], [path.join(proj, '계약서-링크.pdf'), 403], ['/etc/passwd', 403], [path.join(proj, 'docs'), 400], ['docs/a.pdf', 400], [path.join(proj, 'none.pdf'), 404], [path.join(proj, 'docs', '..', '.env'), 403]]) {
    const x = await call('POST', '/api/server-files/ticket', 'tunnel', { paths: [a, p] });
    assert.equal(x.code, code, p + ' → ' + JSON.stringify(x.j));
  }
  // 이름 앞뒤에 붙은 비밀 · 백업 이름 폴더 (Fable 완료 검증 ①②)
  for (const n of ['prod.env', 'env.production', 'server.key.bak', 'x.sql.bak', 'x.sqlite-wal', 'config.json.bak', 'key.properties', 'passwords.txt', 'token.json', 'my.cnf', 'db-backup-2026/a.txt', 'dumps/a.txt', 'cookies.txt', 'google-services.json', 'ecosystem.config.js', 'AuthKey_X.p8']) {
    const f = W(path.join(proj, 'v', n), 'x');
    assert.equal((await call('POST', '/api/server-files/ticket', 'tunnel', { paths: [f] })).code, 403, n);
  }
  r = await call('POST', '/api/server-files/search', 'tunnel', { q: path.join('proj', 'v').replace(/^proj/, '') });
  assert.equal(r.j.items.length, 0, '찾기에도 안 보임: ' + r.j.items.map((x) => x.path).join(', '));
  // 하나 — 그대로
  r = await call('POST', '/api/server-files/ticket', 'tunnel', { paths: [a] });
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.match(r.j.url, /^\/api\/server-files\/dl\/[0-9a-f]{32}$/);
  const saved = cookie; cookie = '';
  assert.ok([401, 403].includes((await call('GET', r.j.url, 'tunnel', null, true)).code), '로그인 없는 사람은 표가 있어도 못 받음');
  cookie = saved;
  let g = await call('GET', r.j.url, 'tunnel', null, true);
  assert.equal(g.code, 200); assert.equal(g.body.toString(), '%PDF-1.4 a');
  assert.equal((await call('GET', r.j.url, 'tunnel', null, true)).code, 404, '표는 한 번');
  assert.match(g.h['content-disposition'], /^attachment; .*filename\*=UTF-8''/); assert.equal(g.h['x-content-type-options'], 'nosniff'); assert.equal(g.h['content-type'], 'application/octet-stream');
  // 표를 받은 뒤 링크로 바꿔치기 → 받을 때 다시 막음
  r = await call('POST', '/api/server-files/ticket', 'tunnel', { paths: [b] });
  fs.unlinkSync(b); fs.symlinkSync(path.join(proj, '.env'), b);
  assert.equal((await call('GET', r.j.url, 'tunnel', null, true)).code, 403, '바꿔치기 막음');
  fs.unlinkSync(b); W(b, '%PDF-1.4 bb');
  // 여러 개 — zip 하나
  r = await call('POST', '/api/server-files/ticket', 'tunnel', { paths: [a, b, c] });
  assert.equal(r.code, 200, JSON.stringify(r.j)); assert.equal(r.j.n, 3); assert.match(r.j.name, /^server-files-\d{8}-\d{4}\.zip$/);
  g = await call('GET', r.j.url, 'tunnel', null, true);
  assert.equal(g.code, 200);
  const zf = path.join(sb.root, 'got.zip'); fs.writeFileSync(zf, g.body);
  const names = JSON.parse(execFileSync('python3', ['-I', '-c', 'import zipfile,sys,json; z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(json.dumps(sorted(z.namelist())))', zf]).toString());
  const rel = (p) => path.relative(fs.realpathSync(sb.root), fs.realpathSync(p));
  assert.deepEqual(names, [a, b, c].map(rel).sort(), 'zip 안 이름 = 함께 든 폴더 기준 경로');
  // 보기 전용 막기
  assert.ok(board.viewBlock({ method: 'GET', url: '/api/server-files/dl/' + 'a'.repeat(32) }));
  assert.ok(board.needsFresh({ role: 'owner', via: 'tunnel' }, '/api/server-files/ticket'), '인증 앱 30분 재확인');
  // 기록
  const log = fs.readFileSync(path.join(sb.dir, 'log', new Date().toISOString().slice(0, 10) + '.log'), 'utf8');
  assert.match(log, /"action":"srvfile-search"/); assert.match(log, /"action":"srvfile-download"/);
});
