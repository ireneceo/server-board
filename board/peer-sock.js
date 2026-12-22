'use strict';
/**
 *
 * /proc/net/tcp 는 닫힌 접속 줄까지 수천 줄이라 한 번 읽는 데 5~20ms 다. 개발 사이트 관문(gate.js)은 화면의 파일 하나마다 새 접속으로 물어
 * 상황판 본체가 50초 중 20초를 이것만 읽고 있었다 → 읽기를 작은 일꾼(worker thread)으로 옮겨 본체를 붙잡지 않는다.
 * 규칙은 전과 같다: «물은 뒤에» 읽은 목록으로만 판정(앞서 읽어 둔 목록을 다시 쓰지 않음 — 번호를 물려받은 다른 접속과 섞이지 않게).
 *   한꺼번에 온 물음은 읽기 한 번으로 같이 답한다. 일꾼이 없거나 죽거나 못 찾으면 본체가 전처럼 직접 읽는다.
 */
const fs = require('fs');
const FILES = ['/proc/net/tcp', '/proc/net/tcp6'];
const hex = (n) => Number(n).toString(16).toUpperCase().padStart(4, '0');

/** 목록 글에서 «상대 쪽 줄»(그쪽 포트 = rport · 이쪽 포트 = lport · 연결됨) — 없으면 null */
function findIn(txt, rport, lport) {
  // 줄: «  12: 0100007F:D3A4 0100007F:2260 01 …» — 연결된(01) 것만. 닫히는 줄(uid 0)을 root 로 잘못 읽지 않게
  const re = new RegExp('^ *\\d+: [0-9A-F]+:' + hex(rport) + ' [0-9A-F]+:' + hex(lport) + ' 01 .*$', 'm');
  const m = re.exec(txt); if (!m) return null;
  const c = m[0].trim().split(/\s+/);
  return c.length < 10 ? null : { uid: Number(c[7]), inode: c[9] };
}
/** 여러 물음을 읽기 한 번으로 — [[rport, lport], …] → 같은 순서의 답 */
function peersNow(asks) {
  const out = asks.map(() => null); let any = false;
  for (const f of FILES) {
    if (out.every(Boolean)) break;
    let txt; try { txt = fs.readFileSync(f, 'utf8'); any = true; } catch (_) { continue; }
    asks.forEach((a, i) => { if (!out[i]) out[i] = findIn(txt, a[0], a[1]); });
  }
  return out.map((x) => x || (any ? { uid: null } : null));
}
const peerSock = (rport, lport) => peersNow([[rport, lport]])[0];

let W = null, seq = 0, diedAt = 0, late = 0;
const waits = new Map();   // 번호 → { rport, lport, done, t }
const WAIT_MS = 1500, REST_MS = 30e3;
function settle(id, v) { const w = waits.get(id); if (!w) return; waits.delete(id); clearTimeout(w.t); w.done(v && v.uid !== null ? v : peerSock(w.rport, w.lport)); }   // 못 찾음·일꾼 탈 → 본체가 한 번 더 직접
function drop(w) { if (W !== w) return; W = null; late = 0; diedAt = Date.now(); for (const id of Array.from(waits.keys())) settle(id, null); }
function worker() {
  if (W || Date.now() - diedAt < REST_MS) return W;   // 죽었으면 30초 쉬고 다시 — 그동안은 직접 읽기
  try {
    const { Worker } = require('worker_threads');
    const w = W = new Worker(__filename, { workerData: { peerSock: true }, execArgv: [], resourceLimits: { maxOldGenerationSizeMb: 48 } });
    w.on('message', (list) => { late = 0; for (const [id, v] of list) settle(id, v); });
    w.on('error', () => drop(w)); w.on('exit', () => drop(w));
    w.unref();
  } catch (_) { W = null; diedAt = Date.now(); }
  return W;
}
/** 본체를 붙잡지 않고 찾기 — 결과는 peerSock 과 같음 */
function peerSockAsync(rport, lport) {
  const w = worker(); if (!w) return Promise.resolve(peerSock(rport, lport));
  return new Promise((done) => {
    const id = ++seq;
    waits.set(id, { rport, lport, done, t: setTimeout(() => { settle(id, null); if (++late >= 5) { drop(w); w.terminate(); } }, WAIT_MS) });   // 대답 없이 5번 이어지면 멈춘 일꾼 — 버리고 직접 읽기
    try { w.postMessage([id, rport, lport]); } catch (_) { settle(id, null); }
  });
}
module.exports = { peerSock, peerSockAsync, peersNow, findIn, _worker: () => W };

{ // 일꾼 쪽 — 와 있는 물음을 모두 꺼낸 «뒤에» 한 번 읽고 답한다
  const wt = require('worker_threads');
  if (!wt.isMainThread && wt.workerData && wt.workerData.peerSock) wt.parentPort.on('message', (first) => {
    const q = [first]; for (let m; (m = wt.receiveMessageOnPort(wt.parentPort)); ) q.push(m.message);
    const r = peersNow(q.map((x) => [x[1], x[2]]));
    wt.parentPort.postMessage(q.map((x, i) => [x[0], r[i]]));
  });
}
