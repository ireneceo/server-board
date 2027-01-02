'use strict';
const fs = require('fs');
const http = require('http');
const crypto = require('crypto');
const NGINX_CONF = '/etc/nginx/board-gate/gate.conf';
/** nginx 가 관문 프로그램에 묻게 되어 있나 */
function used(conf) { try { return fs.readFileSync(conf || NGINX_CONF, 'utf8').split('\n').some((l) => /^\s*proxy_pass\s+http:\/\/board_gate_check\b/.test(l)); } catch (_) { return false; } }
/** 물어봄 → { state: 'ok'|'down'|'fake', hash } — fake = 누가 답하긴 하는데 서명이 틀림 */
function probe(port, macOf) {
  try { macOf('', ''); } catch (_) { return Promise.resolve({ state: 'down' }); }   // 상황판이 열쇠를 못 읽음 — 남이 차지한 것으로 잘못 알리지 않게
  return new Promise((done) => {
    const n = crypto.randomBytes(16).toString('hex');
    const q = http.get({ host: '127.0.0.1', port, path: '/__gate/version?n=' + n, agent: false, timeout: 3000 }, (r) => {
      let b = ''; r.on('data', (d) => { b += d; if (b.length > 2000) { q.destroy(); done({ state: 'fake' }); } });
      r.on('end', () => {
        try { const j = JSON.parse(b), w = macOf(n, String(j.hash)); if (r.statusCode === 200 && String(j.mac).length === w.length && crypto.timingSafeEqual(Buffer.from(String(j.mac)), Buffer.from(w))) return done({ state: 'ok', hash: j.hash }); } catch (_) { /* 꼴이 다름 */ }
        done({ state: r.statusCode === 503 ? 'down' : 'fake' });   // 503 = 우리 관문인데 열쇠를 못 읽음
      });
      r.on('error', () => done({ state: 'down' }));
    });
    q.on('timeout', () => q.destroy(new Error('timeout'))); q.on('error', () => done({ state: 'down' }));
  });
}
/** 지켜보기 — d: { port, macOf, hash(지금 코드 지문), restart(cb), log, alert(state|null), conf, wait } · tick() 을 1분마다 */
function create(d) {
  let bad = 0, told = null, tries = 0, checked = false, busy = false;
  async function tick() {
    if (busy) return 'busy'; busy = true;
    try {
      let r = await probe(d.port, d.macOf);
      if (r.state === 'ok' && !checked) {   // 상황판이 켜진 뒤 처음 한 번만 — 도는 중에 누가 파일을 고치는 것은 세지 않음
        if (r.hash === d.hash) checked = true;
        else if (tries++ < 2) { d.log({ action: 'gate-restart', why: 'old-code', try: tries }); await d.restart(); await new Promise((ok) => setTimeout(ok, d.wait ?? 3000)); r = await probe(d.port, d.macOf); if (r.state === 'ok' && r.hash === d.hash) checked = true; }
        else { checked = true; d.log({ action: 'gate-restart-fail', why: 'old-code' }); }
      }
      if (!used(d.conf)) { told = null; d.alert(null); bad = 0; return 'unused:' + r.state; }
      if (r.state === 'ok') { bad = 0; if (told !== null) { told = null; d.log({ action: 'gate-ok' }); } d.alert(null); return 'ok'; }   // 상황판이 다시 켜져 told 를 잊었어도 남은 알림은 지움
      if (r.state === 'down' && ++bad < 2) return 'down?';   // 다시 켜는 순간일 수 있어 한 번 더 봄 · 남이 잡은 것은 바로
      if (told !== r.state) { told = r.state; d.log({ action: 'gate-bad', state: r.state }); d.alert(r.state); }
      return r.state;
    } finally { busy = false; }
  }
  return { tick };
}
module.exports = { used, probe, create, NGINX_CONF };
