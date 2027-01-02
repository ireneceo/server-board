'use strict';
/**
 *
 * 왜: 개발 사이트는 요청마다 nginx 가 관문에 묻는다. 상황판 본체가 저장·방 시작·화면 만들기로 바쁘면 물음이 줄 서서 개발 사이트가 1~3초씩 멈췄고,
 *   상황판을 다시 켜는 동안은 500 이 났다. 물음만 여기서 답하면 상황판이 바쁘거나 꺼져 있어도 개발 사이트는 그대로다.
 * 규칙: 판정은 상황판과 같은 코드(gate.js·team-who.js·peer-sock.js)로. 여기서는 읽기만 — 파일을 만들거나 고치지 않는다(로그인·로그아웃·끊기는 상황판이 함).
 *   설정이 깨져 읽을 수 없으면 마지막으로 읽은 것으로, 한 번도 못 읽었으면 503(막힘). 이 프로그램이 꺼지면 nginx 가 상황판에 대신 묻는다. 둘 다 꺼지면 막힘.
 */
const http = require('http');
const path = require('path');
const crypto = require('crypto');
const fs = require('fs');
const FILES = ['gate-check.js', 'gate.js', 'peer-sock.js', 'team-who.js', 'account.js'];
/** 이 프로그램이 쓰는 코드의 지문 — 상황판이 켜질 때 견줘, 옛 코드로 돌고 있으면 다시 켠다 */
function codeHash(dir) { const h = crypto.createHash('sha256'); for (const f of FILES) h.update(f + '\0').update(fs.readFileSync(path.join(dir || __dirname, f))).update('\0'); return h.digest('hex').slice(0, 32); }
const portOf = (cfg) => Number(cfg && cfg.gatePort) || (Number(cfg && cfg.port) || 8800) + 1;

/** opt.sockOf — 시험이 이 파일을 불러 쓸 때만(접속한 쪽 흉내) · 프로그램으로 켜면 늘 진짜 확인 */
function create(opt) {
  const o = opt || {}, HASH = codeHash();   // 코드를 부르기 전에 — 그 사이 바뀌면 «옛 코드» 쪽으로 틀리게(다시 켜기가 한 번 더 될 뿐)
  const gate = require('./gate'), PEER = require('./peer-sock'), TW = require('./team-who'), acct = require('./account');
  const ME = typeof process.getuid === 'function' ? process.getuid() : -1;
  const OWNER_UID = acct.SPLIT ? ((acct.passwdOf(acct.OWNER_ACCOUNT) || {}).uid ?? -2) : ME;
  const OWNER_ID = TW.ownerIdOf(acct, ME);
  let teamOf = null, members = [];
  const team = () => { const c = gate.config(); if (c !== teamOf) { const t = c.team && typeof c.team === 'object' ? c.team : {}; members = (Array.isArray(t.members) ? t.members : []).map(TW.person).filter(TW.valid); teamOf = c; } return members; };
  gate.init({
    readOnly: true, boardDir: __dirname, secretsDir: process.env.BOARD_AUTH_DIR || path.join(__dirname, 'secrets'), projectsFile: path.join(acct.BOARD_DIR, 'projects.json'),
    personOf: (id) => TW.personIn(team(), id, OWNER_ID, ''), canSee: TW.canSee, writeLog: () => {}, K: (ko) => ko,
    get nginxUser() { return String(gate.config().nginxUser || 'www-data'); },
  });
  const names = new Map();
  /** 접속한 쪽 — 상황판의 sockOf 와 같은 가름: root·주인 계정·상황판 계정은 nginx 가 아니고, 못 찾으면 모름 */
  async function realSock(req) {
    const ps = await PEER.peerSockAsync(req.socket.remotePort, req.socket.localPort);
    if (!ps) return { kind: 'noproc' };
    if (ps.uid === null) return { kind: 'unknown' };
    if (ps.uid === 0) return { kind: 'root' };
    if (ps.uid === OWNER_UID || ps.uid === ME) return { kind: 'owner' };
    if (!names.has(ps.uid)) names.set(ps.uid, TW.userName(ps.uid).toLowerCase());
    return { kind: 'other', user: names.get(ps.uid) };
  }
  const sockOf = o.sockOf && require.main !== module ? o.sockOf : realSock;
  const plain = (res, code, head) => { if (res.headersSent) return res.destroy(); res.writeHead(code, Object.assign({ 'Cache-Control': 'no-store' }, head)); res.end(); };
  const server = http.createServer(async (req, res) => {
    try {
      const ra = req.socket.remoteAddress || '';
      if (!(ra === '127.0.0.1' || ra === '::1' || ra === '::ffff:127.0.0.1')) return plain(res, 403);
      req.resume();
      const url = String(req.url || '/').split('?')[0];
      if (url === '/__gate/version') {   // 상황판이 묻는 «너 정말 우리 관문이니» — 관문 열쇠를 읽을 수 있는 쪽만 맞게 답함(포트를 남이 잡은 것과 가림)
        const n = (String(req.url).match(/[?&]n=([0-9a-f]{16,64})$/) || [])[1]; if (!n) return plain(res, 400);
        const body = JSON.stringify({ hash: HASH, mac: gate.versionMac(n, HASH) });
        res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); return res.end(body);
      }
      if (url !== '/__gate/check') return plain(res, 404);
      if (req.method === 'GET' && req.url === url && gate.isOff(req.headers['x-gate-host'])) return plain(res, 204);   // 꺼진 사이트 — 접속한 쪽을 찾지 않고 바로(상황판과 같음)
      const sk = req.socket; if (!sk._gateSock || o.sockOf) sk._gateSock = sockOf(req);   // 접속마다 한 번
      const who = await sk._gateSock;
      if (who.kind === 'unknown' || who.kind === 'noproc') sk._gateSock = null;   // 못 찾음은 기억하지 않음 — 다음 물음에 다시
      if (sk.destroyed) return;
      return await gate.handle(req, res, url, who, {});
    } catch (e) { console.error('gate-check:', String((e && e.message) || e).slice(0, 200)); return plain(res, 503); }
  });
  server.keepAliveTimeout = 10e3;   // nginx(3초)보다 길게 — 이어 쓰는 접속을 이쪽이 먼저 닫지 않게
  return { server, hash: HASH, gate };
}
module.exports = { create, codeHash, portOf, FILES };

if (require.main === module) {
  const { server, gate } = create();
  let port; try { port = portOf(gate.config()); } catch (_) { port = portOf({}); }   // 설정이 깨진 채 켜짐 — 기본 포트에서 503(막힘)
  server.on('error', (e) => { console.error('gate-check: ' + e.message); setTimeout(() => process.exit(1), 1000); });
  server.listen(port, '127.0.0.1', () => console.log('dev-gate on http://127.0.0.1:' + port));
  const bye = () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 1500).unref(); };   // 받은 물음은 답하고 끝냄
  process.on('SIGINT', bye); process.on('SIGTERM', bye);
}
