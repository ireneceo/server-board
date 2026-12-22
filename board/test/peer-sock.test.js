'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const net = require('net');
const P = require('../peer-sock');
const noProc = !fs.existsSync('/proc/net/tcp') && 'no /proc';

/** 옮기기 전 server.js 의 판정 그대로 — 견줄 정답 */
function oldFind(txt, rport, lport) {
  for (const l of txt.split('\n')) {
    const c = l.trim().split(/\s+/);
    if (c.length < 10 || !c[1].includes(':') || c[3] !== '01') continue;
    if (parseInt(c[1].split(':').pop(), 16) === rport && parseInt(c[2].split(':').pop(), 16) === lport) return { uid: Number(c[7]), inode: c[9] };
  }
  return null;
}
const HEAD = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n';
const row = (n, l, r, st, uid, ino) => String(n).padStart(4) + ': ' + l + ' ' + r + ' ' + st + ' 00000000:00000000 00:00000000 00000000 ' + String(uid).padStart(5) + '        0 ' + ino + ' 1 0000 20 4 30 10 -1\n';

test('목록에서 찾기 — 연결된 줄만 · 방향·포트가 정확히 맞는 것만', () => {
  const t = HEAD + row(0, '0100007F:2260', '0100007F:D3A4', '01', 1000, 11)   // 상황판 쪽 줄(방향 반대)
    + row(1, '0100007F:D3A4', '0100007F:2260', '06', 0, 0)                    // 닫히는 줄(uid 0) — root 로 읽으면 안 됨
    + row(2, '0100007F:D3A5', '0100007F:2260', '08', 0, 5) + row(3, '0100007F:0050', '0100007F:2260', '01', 7, 9)
    + row(1234, '0100007F:D3A4', '0100007F:2260', '01', 33, 77) + row(12345, '0000000000000000FFFF00000100007F:D3A6', '0000000000000000FFFF00000100007F:2260', '01', 33, 78);
  assert.deepEqual(P.findIn(t, 0xD3A4, 8800), { uid: 33, inode: '77' });
  assert.deepEqual(P.findIn(t, 0xD3A6, 8800), { uid: 33, inode: '78' });
  assert.deepEqual(P.findIn(t, 80, 8800), { uid: 7, inode: '9' });
  assert.equal(P.findIn(t, 0xD3A5, 8800), null);
  assert.equal(P.findIn(t, 0xD3A4, 8801), null);
  for (const r of [0xD3A4, 0xD3A5, 0xD3A6, 80, 0x2260]) for (const l of [8800, 0xD3A4, 80]) assert.deepEqual(P.findIn(t, r, l), oldFind(t, r, l), r + '→' + l);
});

test('이 서버의 진짜 목록 — 연결된 줄마다 옛 판정과 같음', { skip: noProc }, () => {
  const t = fs.readFileSync('/proc/net/tcp', 'utf8'); let n = 0;
  for (const l of t.split('\n').slice(1)) { const c = l.trim().split(/\s+/); if (c.length < 10) continue; const a = parseInt(c[1].split(':')[1], 16), b = parseInt(c[2].split(':')[1], 16); if (n++ < 400) assert.deepEqual(P.findIn(t, a, b), oldFind(t, a, b)); }
});

test('한꺼번에 온 접속 60개 — 저마다 제 소켓 · 끊긴 접속은 못 찾음 · 일꾼이 죽어도 답함', { skip: noProc }, async () => {
  const socks = []; const srv = net.createServer((s) => socks.push(s)); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const port = srv.address().port;
  const open = () => new Promise((r) => { const c = net.connect(port, '127.0.0.1', () => r(c)); c.on('error', () => {}); });
  try {
    const cs = await Promise.all(Array.from({ length: 60 }, open));
    const mine = new Set(fs.readdirSync('/proc/self/fd').map((f) => { try { return fs.readlinkSync('/proc/self/fd/' + f); } catch (_) { return ''; } }));
    const got = await Promise.all(cs.map((c) => P.peerSockAsync(c.localPort, port)));
    assert.equal(new Set(got.map((g) => g.inode)).size, 60);
    got.forEach((g, i) => { assert.equal(g.uid, process.getuid()); assert.ok(mine.has('socket:[' + g.inode + ']')); assert.deepEqual(g, P.peerSock(cs[i].localPort, port)); });
    const gone = cs[0].localPort; const ss = socks.find((s) => s.remotePort === gone);
    cs[0].destroy(); await new Promise((r) => ss.once('close', r).resume());
    assert.deepEqual(await P.peerSockAsync(gone, port), { uid: null });
    assert.ok(P._worker());
    const pend = P.peerSockAsync(cs[1].localPort, port); await P._worker().terminate();
    assert.equal((await pend).inode, got[1].inode);
    assert.equal(P._worker(), null);
    assert.equal((await P.peerSockAsync(cs[2].localPort, port)).inode, got[2].inode);   // 쉬는 동안 — 본체가 직접
    cs.forEach((c) => c.destroy());
  } finally { socks.forEach((s) => s.destroy()); srv.close(); }
});
