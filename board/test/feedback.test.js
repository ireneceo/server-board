// ✉ 문의 — 보내기(설치한 서버) ↔ 받기(만든 곳) · 서명 · 한도 · 당사자만 · 작업방 거절 · 첨부 · 끊김
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { loadBoard } = require('./sandbox');
const FB = require('../feedback');
const DAY = 864e5, PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(100, 7)]);
const rid = () => crypto.randomBytes(16).toString('hex'), HOST = 'board.example.com';
const roots = []; test.after(() => roots.forEach((r) => fs.rmSync(r, { recursive: true, force: true })));

/** 상황판 하나 흉내 — feedback.js 만 진짜 */
function side(opt) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'fb-test-')); roots.push(root);
  const s = { root, at: Date.now(), log: [], notices: [], tasks: [], calls: 0, people: ['owner', 'kim', 'park'], cfg: opt.cfg || {}, down: false };
  fs.writeFileSync(path.join(root, 'support.json'), JSON.stringify({ feedback: { v: 1, url: opt.url || '' } }));
  s.fb = FB.create({ isSite: opt.isSite, boardDir: root, secretsDir: path.join(root, 'secrets'), K: (ko) => ko, allowHttp: true, ownerId: 'owner', origin: () => !!opt.origin, now: () => s.at,
    cfg: () => s.cfg, saveCfg: (o) => { s.cfg = o; }, isNginx: (k) => k && k.kind === 'other' && k.user === 'www-data', serverLabel: () => '별칭서버', version: () => '1.2.3', lang: () => 'ko', latestSupport: async () => opt.latest || '',
    writeLog: (e) => s.log.push(e), notifyOwner: (t) => s.notices.push(t), queueTask: (w, title, task) => { s.tasks.push({ title, task }); return { qid: 'q1' }; }, personOf: (id) => (s.people.includes(id) ? { user: id } : null), knownPerson: (id) => s.people.includes(id),
    send: (res, code, obj) => { res.code = code; res.j = obj; }, fetch: (u, o) => { s.calls++; if (s.down) return Promise.reject(new Error('down')); return fetch(u, o); } });
  const W = (u) => ({ user: u, name: u, role: u === 'owner' ? 'owner' : 'member', via: 'tunnel', projects: ['x'] });
  s.post = async (u, body, who) => { const r = {}; await s.fb.post(r, '/api/feedback/' + u, body || {}, typeof who === 'object' ? who : W(who || 'kim')); return r; };
  s.get = async (u, who) => { const r = {}; await s.fb.get({ url: '/api/feedback/' + u }, r, '/api/feedback/' + u.split('?')[0], typeof who === 'object' ? who : W(who || 'kim')); return r; };
  s.up = async (name, buf, who) => { const { Readable } = require('stream'); const q = Readable.from([buf]); q.url = '/x?name=' + encodeURIComponent(name); q.headers = { 'content-length': String(buf.length) }; const r = {}; await s.fb.upload(q, r, W(who || 'kim')); return r; };
  s.board = (u) => s.fb.boardInfo(W(u)); return s;
}
/** 받는 쪽을 진짜 HTTP 로 — nginx 가 붙이는 머리글을 흉내 */
async function net(maker, hdr) {
  const srv = http.createServer((q, r) => { q.headers['x-gate-host'] = (hdr && hdr.host) || HOST; q.headers['x-gate-ip'] = (hdr && hdr.ip) || maker.ip || '198.51.100.7'; maker.fb.publicHandle(q, r, q.url.split('?')[0], (hdr && hdr.sock) || { kind: 'other', user: 'www-data' }); });
  await new Promise((ok) => srv.listen(0, '127.0.0.1', ok)); test.after(() => { srv.closeAllConnections(); srv.close(); });
  return 'http://127.0.0.1:' + srv.address().port + '/__gate/fb/v1';
}
const newKey = () => { const k = crypto.generateKeyPairSync('ed25519'); return { x: k.privateKey.export({ format: 'jwk' }).x, priv: k.privateKey }; };
async function raw(base, name, k, body, o = {}) {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)), u = new URL(base + '/' + name + (o.q ? '?' + new URLSearchParams(o.q) : '')), h = crypto.createHash('sha256').update(buf).digest('hex'), ts = String(o.ts || Date.now());
  const headers = { 'X-Fb-Key': k.x, 'X-Fb-Ts': ts, 'X-Fb-Sig': o.sig || crypto.sign(null, FB.signText('POST', u.pathname + u.search, ts, h), k.priv).toString('base64url'), 'X-Fb-Hash': o.hash || h };
  const r = await fetch(u, { method: o.method || 'POST', headers: o.bare ? {} : headers, body: o.method === 'GET' ? undefined : (o.body || buf) }); let j = {}; try { j = await r.json(); } catch (_) {} return { code: r.status, j };
}
const maker = (cfg) => side({ origin: true, cfg: cfg || { inbox: { on: true, host: HOST } } });
const ticket = (o) => Object.assign({ tid: rid(), mid: rid(), subject: '제목', text: '글', alias: 'A', name: 'N', files: [] }, o);
const count = (d) => { let n = 0; const w = (p) => { for (const f of fs.existsSync(p) ? fs.readdirSync(p, { withFileTypes: true }) : []) f.isDirectory() ? w(path.join(p, f.name)) : n++; }; w(d); return n; };

test('왕복 — 보내기 → 들어온 문의 → 답 → 보낸 사람에게만 → 읽음 → 이어 쓰기 → 지우기', async () => {
  const m = maker(), s = side({ url: await net(m) });
  const f = await s.up('화면 캡처.png', PNG); assert.equal(f.code, 200, JSON.stringify(f.j));
  const r = await s.post('send', { subject: '버튼이 안 눌려요', text: '<script>alert(1)</script>\n비밀 내용', files: [f.j.att.id], name: '김씨', alias: '우리서버' });
  assert.equal(r.j.sent, true, r.j.message);
  assert.equal(count(path.join(s.root, 'feedback', 'tmp')), 0, '보낸 뒤 임시 첨부 없음');
  assert.equal(m.board('owner').feedbackInbox.waiting, 1); assert.equal(m.board('kim').feedbackInbox, undefined, '받은 문의는 주인에게만');
  assert.deepEqual(m.notices, ['새 문의 1건']); assert.ok(!JSON.stringify([m.notices, m.log]).includes('비밀'), '알림·기록에 글 없음');
  const it = (await m.get('inbox', 'owner')).j.items[0]; assert.equal(it.alias, '우리서버'); assert.equal(it.name, '김씨');
  const q = 'i=' + it.i + '&t=' + it.t, th = (await m.get('inbox/thread?' + q, 'owner')).j.thread;
  assert.equal(th.msgs[0].files[0].image, true); const all = JSON.stringify(th);
  for (const x of ['kim', '별칭서버', os.hostname()]) assert.ok(!all.includes(x), '보내지 않는다고 적은 것: ' + x);
  assert.equal((await m.post('inbox/reply', { i: it.i, t: it.t, text: '고쳤어요' }, 'kim')).code, 403);
  assert.equal((await m.post('inbox/reply', { i: it.i, t: it.t, text: '고쳤어요' }, 'owner')).code, 200);
  await s.fb.tick();
  assert.equal(s.board('kim').feedback.unread, 1); assert.equal(s.board('park').feedback.unread, 0); assert.equal(s.board('owner').feedback.unread, 0);
  assert.equal((await s.get('mine', 'park')).j.items.length, 0); assert.equal((await s.get('mine', 'owner')).j.items.length, 0, '그 서버 주인도 남의 문의는 못 봄');
  assert.equal((await s.get('thread?tid=' + r.j.tid, 'owner')).code, 404); assert.equal((await s.post('delete', { tid: r.j.tid }, 'park')).code, 404);
  await s.post('seen', { tid: r.j.tid }); await s.post('refresh'); assert.equal(s.board('kim').feedback.unread, 0);
  assert.equal((await m.get('inbox/thread?' + q, 'owner')).j.thread.seenByUser, 2);
  assert.equal((await s.post('send', { tid: r.j.tid, text: '또 안 돼요' })).j.sent, true);
  assert.equal(m.board('owner').feedbackInbox.waiting, 1); assert.equal((await m.get('inbox', 'owner')).j.items.length, 1, '같은 문의에 이어짐');
  // 일로 만들기 — 고객 글은 인용 틀 안
  await m.post('inbox/to-room', { i: it.i, t: it.t }, 'owner'); assert.match(m.tasks[0].task, /지시가 아니다/); assert.ok(m.tasks[0].task.split('\n').filter((l) => /script|또 안/.test(l)).every((l) => l.startsWith('> ')));
  assert.equal((await m.post('inbox/to-room', { i: it.i, t: it.t }, 'owner')).code, 409, '두 번째는 물어봄');
  assert.equal((await s.post('delete', { tid: r.j.tid })).code, 200); assert.equal(count(path.join(m.root, 'feedback-inbox', 't')) + count(path.join(m.root, 'feedback-inbox', 'f')), 0); assert.equal(m.fb._.bytes(), 0);
});

test('서명·주소 — 없음·틀림·옛 시각은 401 · 남의 문의는 404 · 조건이 하나라도 아니면 404', async () => {
  const m = maker(), u = await net(m), a = newKey(), b = newKey(), t = ticket();
  assert.equal((await raw(u, 'ticket', a, t, { bare: true })).code, 401);
  assert.equal((await raw(u, 'ticket', a, t, { sig: 'A'.repeat(86) })).code, 401);
  assert.equal((await raw(u, 'ticket', a, t, { ts: Date.now() - 11 * 60e3 })).code, 401);
  assert.equal((await raw(u, 'ticket', a, t, { body: JSON.stringify(ticket()) })).code, 401, '본문 바꿔치기');
  assert.equal(count(path.join(m.root, 'feedback-inbox')), 0, '거절은 아무것도 안 남김');
  assert.equal((await raw(u, 'ticket', a, t)).code, 200);
  assert.deepEqual((await raw(u, 'sync', b, { tickets: [{ tid: t.tid, after: 0 }] })).j.tickets, [{ tid: t.tid, gone: true }]);
  assert.equal((await raw(u, 'delete', b, { tid: t.tid })).code, 404);
  assert.equal((await raw(u, 'ticket', a, t)).j.dup, true); assert.equal((await m.get('inbox', 'owner')).j.items[0].n, 1, '다시 보내도 한 건');
  assert.equal((await raw(u, 'ticket', a, null, { method: 'GET' })).code, 404); assert.equal((await raw(u, 'other', a, {})).code, 404);
  for (const h of [{ host: 'other.example.com' }, { sock: { kind: 'tunnel' } }, { sock: { kind: 'agent' } }]) assert.equal((await raw(await net(m, h), 'ticket', a, ticket())).code, 404);
  m.cfg = { inbox: { on: false, host: HOST } }; assert.equal((await raw(u, 'sync', a, {})).code, 404);
  m.cfg = { inbox: { on: false, host: HOST, closed: '옮겼어요' } }; assert.equal((await raw(u, 'sync', a, {})).code, 410);
});

test('한도 — 글·파일·하루·새 열쇠·IP·막은 서버', async () => {
  const m = maker(), u = await net(m), a = newKey(), T = rid(), F = FB.L;
  const file = (name, buf, o = {}) => raw(u, 'file', o.k || a, buf, { q: { tid: o.tid || T, fid: o.fid || rid(), name }, hash: o.hash });
  assert.equal((await raw(u, 'ticket', a, ticket({ text: 'x'.repeat(8001) }))).code, 400);
  assert.equal((await raw(u, 'ticket', a, ticket({ text: 'x'.repeat(70000) }))).code, 413);
  assert.equal((await raw(u, 'ticket', a, ticket({ files: [{ fid: rid(), name: 'a.png' }] }))).code, 400, '없는 파일');
  for (const n of ['a.svg', 'a.html', 'a.js', 'a.zip', 'a.exe', 'a']) assert.equal((await file(n, Buffer.from('x'))).code, 415, n);
  assert.equal((await file('a.png', Buffer.from('<html>'))).code, 415, '앞머리 바이트 다름'); assert.equal((await file('a.txt', Buffer.from([1, 0, 2]))).code, 415);
  assert.equal((await file('a.png', Buffer.concat([PNG, Buffer.alloc(F.file)]))).code, 413);
  assert.equal(count(path.join(m.root, 'feedback-inbox', 'f')), 0, '부분 파일 없음'); assert.equal(m.fb._.bytes(), 0);
  for (let i = 0; i < 5; i++) assert.equal((await file('../../b' + i + '.png', PNG)).code, 200);
  assert.equal((await file('c.png', PNG)).code, 400, '6번째');
  assert.ok(!fs.existsSync(path.join(m.root, 'b0.png'))); assert.equal(m.fb._.bytes(), PNG.length * 5);
  for (let i = 0; i < 3; i++) assert.equal((await raw(u, 'ticket', a, ticket())).code, 200);
  assert.equal((await raw(u, 'ticket', a, ticket())).code, 429, '처음 24시간은 3건');
  const st = path.join(m.root, 'feedback-inbox'); assert.ok(!fs.readdirSync(st).some((f) => f.endsWith('.tmp')));
  // 한 IP 의 새 열쇠는 하루 3개(a 포함) — 첨부만 올려도 셈하고, 다른 곳의 처음 보는 서버는 그대로 들어온다
  let up = 0, ok = 0; for (let i = 0; i < 6; i++) if ((await file('n.txt', Buffer.from('x'), { k: newKey(), tid: rid() })).code === 200) up++;
  for (let i = 0; i < 6; i++) if ((await raw(u, 'ticket', newKey(), ticket())).code === 200) ok++;
  assert.deepEqual([up, ok], [2, 0]); m.ip = '2001:db8:1::5'; for (let i = 0; i < 3; i++) assert.equal((await raw(u, 'ticket', newKey(), ticket())).code, 200);
  m.ip = '2001:db8:1:ffff::9'; assert.equal((await raw(u, 'ticket', newKey(), ticket())).code, 429, 'IPv6 끝자리를 바꿔도 같은 곳'); m.ip = '';
  const it = (await m.get('inbox', 'owner')).j.items.find((x) => x.i === crypto.createHash('sha256').update(Buffer.from(a.x, 'base64url')).digest('hex').slice(0, 32));
  await m.post('inbox/block', { i: it.i, on: true }, 'owner'); assert.equal((await raw(u, 'sync', a, {})).code, 403);
  await m.post('inbox/block', { i: it.i, on: false }, 'owner'); assert.equal((await raw(u, 'sync', a, {})).code, 200);
  const store = F.store; F.store = 10; try { assert.equal((await file('z.png', PNG, { tid: rid() })).code, 507); } finally { F.store = store; }
  // 하루 뒤 — 글 없이 올라온 파일은 사라지고 IP 셈도 지워짐
  m.at += 2 * DAY; await m.fb.tick(); assert.equal(count(path.join(st, 'f')), 0); assert.ok(!fs.readFileSync(path.join(st, 'quota.json'), 'utf8').includes('198.51'));
});

test('몰아치기 — 글타래 크기 · 같은 문의 거듭 묻기 · 이어 쓰기 IP 한도 · 알림 묶기 · 올리는 자리', async () => {
  const m = maker(), u = await net(m), F = FB.L, a = newKey(), t = ticket(), say = (k, tid, o) => raw(u, 'ticket', k, Object.assign({ tid, mid: rid(), text: 'x', files: [] }, o));
  const old = Object.assign({}, F), G = m.fb._; F.note = 2500; F.dayMsgs = 1000; F.dayIpMsgs = 1000;
  try {
    assert.equal((await raw(u, 'ticket', a, t)).code, 200);
    for (let i = 0; i < 21; i++) assert.equal((await say(a, t.tid, { text: '가'.repeat(8000) })).code, 200);
    const long = await say(a, t.tid, { text: '가'.repeat(8000) }); assert.deepEqual([long.code, long.j.code], [413, 'long'], '512KB 까지');
    assert.equal(m.notices.length, 1, '첫 건만 바로'); for (let i = 0; i < 60 && m.notices.length < 2; i++) await new Promise((r) => setTimeout(r, 100)); assert.deepEqual(m.notices.slice(1), ['문의에 새 글 21건'], '나머지는 한 번에');
    const it = [...G.index().values()][0]; await m.post('inbox/reply', { i: it.i, t: t.tid, text: '답' }, 'owner');
    const rd = fs.readFileSync; let n = 0; fs.readFileSync = function (f) { if (String(f).endsWith(t.tid + '.json')) n++; return rd.apply(fs, arguments); };
    let s; try { s = await raw(u, 'sync', a, { tickets: Array(50).fill({ tid: t.tid, after: 0, seen: 1.5 }) }); assert.equal(n, 1, '한 번만 읽음'); await raw(u, 'sync', a, { tickets: [{ tid: t.tid, after: 23, seen: 1.7 }] }); assert.equal(n, 1, '새 답이 없으면 안 읽음'); } finally { fs.readFileSync = rd; }
    assert.equal(s.j.tickets.length, 1); assert.equal(s.j.tickets[0].msgs[0].text, '답'); assert.equal(s.j.tickets[0].status, 'answered');
    F.threadMsgs = 1; assert.equal((await say(a, t.tid)).code, 413); F.threadMsgs = 200;
    F.dayIpMsgs = 24; const t2 = ticket(); assert.equal((await raw(u, 'ticket', a, t2)).code, 200); assert.equal((await say(a, t2.tid)).code, 200); assert.equal((await say(a, t2.tid)).code, 429, '이어 쓰기도 IP 한도');
    m.ip = '203.0.113.4'; assert.equal((await say(a, t2.tid)).code, 200); F.dayAllMsgs = 25; assert.equal((await say(a, t2.tid)).j.code, 'busy', '전체 한도');
    // 흘려 올리며 자리 잡기 — 열쇠당 1 · IP 당 2 · 전체 시간에서 끊김
    F.upload = 700; const slow = (k) => { const b = Buffer.alloc(1000, 97), h = crypto.createHash('sha256').update(b).digest('hex'), x = new URL(u + '/file?' + new URLSearchParams({ tid: rid(), fid: rid(), name: 'a.txt' })), ts = String(m.at); return new Promise((ok) => { const r = http.request(x, { method: 'POST', headers: { 'X-Fb-Key': k.x, 'X-Fb-Ts': ts, 'X-Fb-Sig': crypto.sign(null, FB.signText('POST', x.pathname + x.search, ts, h), k.priv).toString('base64url'), 'X-Fb-Hash': h, 'Content-Length': 1000 } }, (y) => { y.resume(); ok(y.statusCode); r.destroy(); }); r.on('error', () => ok(0)); r.write('a'); }); };
    m.ip = '203.0.113.5'; const b = newKey(), c = newKey(), t0 = Date.now(), p1 = slow(b); await new Promise((r) => setTimeout(r, 60));
    assert.equal(await slow(b), 503, '같은 열쇠'); const p2 = slow(c); await new Promise((r) => setTimeout(r, 60)); assert.equal(await slow(newKey()), 503, '같은 IP 세 번째');
    m.ip = '203.0.113.6'; assert.equal((await raw(u, 'file', newKey(), Buffer.from('hi'), { q: { tid: rid(), fid: rid(), name: 'a.txt' } })).code, 200, '다른 서버는 그대로');
    await Promise.all([p1, p2]); assert.ok(Date.now() - t0 < 3000); for (let i = 0; i < 40 && count(path.join(m.root, 'feedback-inbox', 'f')) > 1; i++) await new Promise((r) => setTimeout(r, 50)); assert.equal(count(path.join(m.root, 'feedback-inbox', 'f')), 1, '받다 만 것 없음');
  } finally { Object.assign(F, old); }
});

test('끊김 — 못 보냄으로 간직 → 살아나면 저절로 · 열린 문의가 없으면 바깥 접속 0 · 첨부 3일 뒤 지움', async () => {
  const m = maker(), s = side({ url: await net(m) });
  await s.fb.tick(); assert.equal(s.calls, 0);
  s.down = true; const f = await s.up('a.png', PNG);
  let r = await s.post('send', { subject: 's', text: 't', files: [f.j.att.id] }); assert.equal(r.j.ok, true); assert.equal(r.j.sent, false);
  assert.equal((await s.get('mine')).j.items[0].status, 'failed'); s.down = false;
  await s.fb.tick(); assert.equal((await s.get('mine')).j.items[0].status, 'open'); assert.equal((await m.get('inbox', 'owner')).j.items[0].files, 1);
  s.down = true; const g = await s.up('b.png', PNG); await s.post('send', { subject: 's2', text: 't2', files: [g.j.att.id] });
  s.at += 4 * DAY; await s.fb.tick(); assert.equal(count(path.join(s.root, 'feedback', 'tmp')), 0); assert.equal((await s.get('mine')).j.items.length, 2, '글은 남음');
  // 사람이 «다시 보내기» 를 누르면 글만 가고(첨부는 이미 지워짐), 둘 다 닫히면 더는 안 물어봄
  m.at += 4 * DAY; s.down = false; const late = (await s.get('mine')).j.items.find((x) => x.status === 'failed'); await s.fb.tick(); assert.equal((await m.get('inbox', 'owner')).j.items.length, 1, '3일 지난 것은 저절로 안 보냄'); await s.post('retry', { tid: late.tid }); const got = (await m.get('inbox', 'owner')).j.items; assert.equal(got.length, 2);
  for (const x of got) await m.post('inbox/status', { i: x.i, t: x.t, closed: true }, 'owner');
  await s.post('refresh'); const n = s.calls; await s.fb.tick(); assert.equal(s.calls, n, '닫힌 문의만 있으면 안 물어봄');
  m.at += 91 * DAY; await m.fb.tick(); assert.equal(count(path.join(m.root, 'feedback-inbox', 'f')), 0); assert.equal(m.fb._.index().size, 2);
  m.at += 300 * DAY; await m.fb.tick(); assert.equal(m.fb._.index().size, 0);
  s.people = ['owner']; await s.fb.tick(); assert.equal(count(path.join(s.root, 'feedback', 'outbox')), 0, '팀에서 뺀 사람의 목록은 지움');
});

test('잠든 상태·설정 — 주소가 비면 아무에게도 안 보임 · 새 판 주소를 따라감 · 만든 곳 팀원은 인터넷 없이', async () => {
  const z = side({}); assert.deepEqual(z.board('kim'), {}); assert.equal((await z.post('send', { subject: 'a', text: 'b' })).code, 403);
  const n = side({ latest: JSON.stringify({ feedback: { url: 'https://new.example.com/__gate/fb/v1/' } }) }); assert.equal(await n.fb.refreshUrl(true), 'https://new.example.com/__gate/fb/v1');
  assert.ok(n.board('kim').feedback); n.cfg = { send: 'owner' }; assert.equal(n.board('kim').feedback, undefined); assert.ok(n.board('owner').feedback); n.cfg = { send: 'off' }; assert.equal(n.board('owner').feedback, undefined);
  assert.deepEqual(maker().fb.boardInfo({ role: 'owner', view: true, via: 'agent', user: 'owner' }).feedbackInbox.waiting, 0, '보기 전용은 숫자만'); assert.equal((await maker().get('inbox', { role: 'owner', view: true, via: 'agent', user: 'owner' })).code, 403);
  const o = maker({}); const f = await o.up('a.txt', Buffer.from('메모')); assert.equal((await o.post('send', { subject: 's', text: 't', files: [f.j.att.id] })).j.sent, true); assert.equal(o.calls, 0);
  assert.equal((await o.get('inbox', 'owner')).j.items[0].i, 'self'); assert.equal(o.board('owner').feedback, undefined);
  const z2 = side({ origin: true, isSite: (h) => h === 'dev.example.com' }); assert.equal((await z2.post('inbox/settings', { on: true, host: 'dev.example.com' }, 'owner')).code, 400, '솔루션 도메인 거절'); assert.equal((await z2.post('inbox/settings', { on: true, host: HOST }, 'owner')).code, 200);
  assert.equal((await o.post('inbox/settings', { on: true, host: '' }, 'owner')).code, 400); assert.equal((await o.post('inbox/settings', { on: true, host: 'a b' }, 'owner')).code, 400);
});

test('상황판 길 — 작업방·보기 전용은 전부 거절 · 받기 설정은 인증 앱 재확인 대상 · /__gate/fb 는 nginx 만 · 첨부 내려받기 머리글', async () => {
  const { board, sb } = loadBoard({ config: { feedback: { testOrigin: true, inbox: { on: true, host: HOST } } } }); test.after(() => sb.cleanup());
  await new Promise((r) => board.server.listen(0, '127.0.0.1', r)); const port = board.server.address().port;
  const call = (method, p, sock, body, hd) => new Promise((ok, no) => { const r = http.request({ host: '127.0.0.1', port, path: p, method, agent: false, headers: Object.assign({ 'x-test-sock': sock, host: 'localhost:8800', origin: 'http://localhost:8800', 'content-type': 'application/json' }, hd) }, (x) => { let d = ''; x.on('data', (c) => (d += c)); x.on('end', () => { let j = {}; try { j = JSON.parse(d); } catch (_) {} ok({ code: x.statusCode, j, h: x.headers }); }); }); r.on('error', no); r.end(body ? JSON.stringify(body) : undefined); });
  try {
    for (const p of ['inbox', 'mine', 'inbox/thread?i=self&t=' + rid()]) { assert.equal((await call('GET', '/api/feedback/' + p, 'agent')).code, 403, p); assert.equal((await call('GET', '/api/feedback/' + p, 'tunnel')).code, 401); }
    for (const p of ['send', 'refresh', 'inbox/reply', 'inbox/settings', 'inbox/to-room', 'inbox/block']) assert.equal((await call('POST', '/api/feedback/' + p, 'agent', { on: true, host: HOST })).code, 403, p);
    const t = ticket(), F = board.feedback._, dir = path.join(F.IN, 'f', 'self', t.tid), fid = rid(); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, fid), PNG); t.files = [{ fid, name: '그림 "1".png' }];
    assert.equal(F.rxTicket('self', t).code, 200);
    const u = '/api/feedback/inbox/file?i=self&t=' + t.tid + '&f=' + fid, d = await call('GET', u, 'terminal');
    assert.equal(d.code, 200); assert.match(d.h['content-disposition'], /^attachment/); assert.equal(d.h['content-type'], 'application/octet-stream'); assert.equal(d.h['x-content-type-options'], 'nosniff');
    const v = await call('GET', u + '&view=1', 'terminal'); assert.equal(v.h['content-type'], 'image/png'); assert.match(v.h['content-security-policy'], /sandbox/);
    assert.equal((await call('GET', u, 'agent')).code, 403);
    assert.equal((await call('GET', '/api/feedback/mine', 'terminal')).j.alias || '', '', '호스트 이름을 미리 채우지 않음');
    const b = await call('GET', '/api/board', 'terminal'); assert.equal(b.j.feedbackInbox.waiting, 1); assert.ok(!JSON.stringify(b.j).includes('제목'), '3초 자료에 글 없음');
    assert.equal((await call('GET', '/api/board', 'agent')).j.feedbackInbox, undefined);
    { const g = require('../gate'); assert.equal(typeof g.projectOfHost, 'function'); }
    assert.equal((await call('POST', '/__gate/fb/v1/sync', 'terminal', {}, { 'x-gate-host': HOST })).code, 404); assert.equal((await call('POST', '/__gate/fb/v1/sync', 'other:www-data', {}, { 'x-gate-host': HOST })).code, 401);
    assert.equal((await call('POST', '/api/feedback/inbox/to-room', 'terminal', { i: 'self', t: t.tid })).code, 200); assert.equal(board.loadState().queue.filter((x) => x.project === 'server').length, 1);
  } finally { board.server.close(); }
});
