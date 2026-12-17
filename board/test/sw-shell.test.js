'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const { loadBoard } = require('./sandbox');

const { board, sb } = loadBoard({ projects: undefined });
test.after(() => { sb.cleanup(); try { board.server.close(); } catch (_) {} });

function get(port, path, headers) {
  return new Promise((ok, no) => {
    const r = http.request({ host: '127.0.0.1', port, path, agent: false, headers: Object.assign({ 'x-test-sock': 'terminal', host: 'localhost:8800' }, headers || {}) }, (res) => {
      let d = ''; res.setEncoding('utf8'); res.on('data', (c) => d += c); res.on('end', () => ok({ code: res.statusCode, h: res.headers, body: d }));
    });
    r.on('error', no); r.end();
  });
}

// 아주 작은 Response·caches·fetch 흉내
class Resp {
  constructor(body, init) { this.body = body; this.status = (init && init.status) || 200; this.ok = this.status >= 200 && this.status < 300; const h = new Map(Object.entries((init && init.headers) || {}).map(([k, v]) => [k.toLowerCase(), v])); this.headers = { get: (k) => (h.has(k.toLowerCase()) ? h.get(k.toLowerCase()) : null) }; }
  clone() { return new Resp(this.body, { status: this.status, headers: Object.fromEntries([...['x-board-shell', 'content-type', 'x-board-ver']].map((k) => [k, this.headers.get(k)]).filter((x) => x[1] !== null)) }); }
  text() { return Promise.resolve(this.body); }
}
function makeSw(src, net) {
  const store = new Map(), handlers = {};
  const caches = {
    open: (n) => Promise.resolve({ match: (k) => Promise.resolve((store.get(n) || new Map()).get(k)), put: (k, v) => { if (!store.has(n)) store.set(n, new Map()); store.get(n).set(k, v); return Promise.resolve(); } }),
    delete: (n) => Promise.resolve(store.delete(n)), keys: () => Promise.resolve([...store.keys()]),
  };
  const self = { addEventListener: (t, f) => { handlers[t] = f; }, skipWaiting() {}, clients: { claim() {} }, registration: {}, caches };
  new Function('self', 'caches', 'fetch', 'Response', 'URL', 'clients', src)(self, caches, (req) => net(req), Resp, URL, self.clients);
  const nav = (url) => new Promise((ok) => {
    const waits = [];
    handlers.fetch({ request: { mode: 'navigate', url }, respondWith: (p) => Promise.resolve(p).then((r) => ok({ r, waits })), waitUntil: (p) => waits.push(p) });
  });
  return { store, nav };
}

test('sw — 화면은 저장 후 다음부터 저장본 먼저 · 로그인 화면이 오면 저장본 지움 · 물음표 주소는 저장 안 함', async () => {
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r));
  const port = board.server.address().port;
  const sw = await get(port, '/sw.js');
  assert.equal(sw.code, 200);
  const idx = await get(port, '/', {});
  assert.equal(idx.h['x-board-shell'], '1', '상황판 화면에는 저장 표시');
  assert.match(String(idx.h['x-board-ver']), /^[0-9a-f]{12}$/, '화면 버전도 같이');
  const anon = await get(port, '/', { 'x-test-sock': 'tailscale' });   // 로그인 안 한 사람 = 로그인 화면
  assert.equal(anon.h['x-board-shell'], undefined, '로그인 화면에는 표시 없음');

  let mode = 'shell', calls = 0;
  const net = () => { calls++; return Promise.resolve(mode === 'shell' ? new Resp('<html><head><title>v' + calls + '</title></head></html>', { headers: { 'Content-Type': 'text/html', 'X-Board-Shell': '1', 'X-Board-Ver': 'abc' + calls } }) : new Resp('<html>login</html>', { headers: { 'Content-Type': 'text/html' } })); };
  const { store, nav } = makeSw(sw.body, net);
  const a = await nav('https://h:8443/');
  assert.match(a.r.body, /v1/, '처음엔 그물에서'); await Promise.all(a.waits);
  assert.ok(store.get('board-shell-v1').get('/'), '저장 약속이 waitUntil 안에 있음(waits 만 기다려도 저장돼 있음)');
  const b = await nav('https://h:8443/');
  assert.match(b.r.body, /window.__shellCached=1/, '두 번째는 저장본(표시 붙음)');
  assert.match(b.r.body, /window.__shellVer="abc1"/, '저장본에 그 화면 버전');
  assert.match(b.r.body, /v1/); await Promise.all(b.waits);
  assert.match(store.get('board-shell-v1').get('/').body, /v2/, '뒤에서 새로 받아 바꿔 둠(waitUntil 안)');
  const q = await nav('https://h:8443/?nocustom');
  assert.doesNotMatch(q.r.body, /__shellCached/, '물음표 주소는 저장본을 안 씀');
  mode = 'login';
  const c = await nav('https://h:8443/');
  await Promise.all(c.waits);
  assert.equal(store.has('board-shell-v1'), false, '표시 없는 답(로그인 화면)이 오면 저장본 지움');
  const d = await nav('https://h:8443/');
  assert.match(d.r.body, /login/, '저장본이 없으니 로그인 화면');
});
