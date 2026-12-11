// 💻 내 컴퓨터 크롬 — 사람마다 기기 열쇠 (BROWSE_PLAN.md 10절 · Fable 설계 PASS-with-changes ②⑤⑩)
//   열쇠는 한 번만 실행기로 넘어가고 여기엔 sha256 만 · 연결 코드는 10분·한 번 · 메모리에만
//   기록 파일·/api/board·state.json 에 열쇠·코드를 넣지 않는다
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = process.env.BOARD_AUTH_DIR || path.join(__dirname, 'secrets');
const FILE = path.join(DIR, 'runner-keys.json');
const PAIR_MS = 10 * 60 * 1000;
const IDLE_MS = 90 * 864e5;
const MAX_PER_USER = 3;
const pairs = new Map();      // sha(code) → { user, exp }

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
function read() {
  try { const j = JSON.parse(fs.readFileSync(FILE, 'utf8')); return j && Array.isArray(j.keys) ? j : { keys: [] }; } catch (_) { return { keys: [] }; }
}
function write(j) {
  try { fs.mkdirSync(DIR, { recursive: true, mode: 0o700 }); } catch (_) {}
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(j, null, 1) + '\n', { mode: 0o600 });
  fs.chmodSync(tmp, 0o600);
  fs.renameSync(tmp, FILE);
}
function live(j) {
  const now = Date.now();
  const before = j.keys.length;
  j.keys = j.keys.filter((k) => now - Date.parse(k.seenAt || k.at) < IDLE_MS);
  return before !== j.keys.length;
}
const pub = (k) => ({ id: k.id, user: k.user, name: k.name, at: k.at, seenAt: k.seenAt || null });

/** 연결 코드 — 사람에게 보여 줄 짧은 값(«ABCD-EFGH») · 10분 · 한 번 */
function makePair(user) {
  const now = Date.now();
  for (const [h, p] of pairs) if (p.exp < now) pairs.delete(h);
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const b = crypto.randomBytes(8);
  let c = ''; for (let i = 0; i < 8; i++) c += A[b[i] % A.length];
  const code = c.slice(0, 4) + '-' + c.slice(4);
  pairs.set(sha(code), { user, exp: now + PAIR_MS });
  return { code, until: new Date(now + PAIR_MS).toISOString() };
}
/** 코드를 열쇠로 바꿈 — 코드 주인(user)을 먼저 보고 싶을 때 peek */
function peekPair(code) {
  const p = pairs.get(sha(String(code || '').trim().toUpperCase()));
  return p && p.exp >= Date.now() ? { user: p.user } : null;
}
function usePair(code, name) {
  const h = sha(String(code || '').trim().toUpperCase());
  const p = pairs.get(h);
  pairs.delete(h);   // 틀리든 맞든 한 번
  if (!p || p.exp < Date.now()) return { error: 'code' };
  const j = read(); live(j);
  const nm = String(name || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 40) || 'computer';
  j.keys = j.keys.filter((k) => !(k.user === p.user && k.name === nm));
  if (j.keys.filter((k) => k.user === p.user).length >= MAX_PER_USER) return { error: 'max' };
  const key = 'rk_' + crypto.randomBytes(32).toString('base64url');
  const id = 'dev' + crypto.randomBytes(4).toString('hex');
  const now = new Date().toISOString();
  j.keys.push({ id, user: p.user, name: nm, hash: sha(key), at: now, seenAt: now });
  write(j);
  return { id, key, user: p.user };
}
/** 열쇠 → 기기 기록(해시 빼고) 또는 null */
function check(key) {
  const s = String(key || '');
  if (!/^rk_[A-Za-z0-9_-]{30,60}$/.test(s)) return null;
  const h = Buffer.from(sha(s), 'hex');
  const j = read();
  if (live(j)) write(j);
  let hit = null;
  for (const k of j.keys) { const kh = Buffer.from(k.hash, 'hex'); if (kh.length === h.length && crypto.timingSafeEqual(kh, h)) hit = k; }
  return hit ? pub(hit) : null;
}
function touch(id) {
  const j = read(); const k = j.keys.find((x) => x.id === id);
  if (!k) return;
  const now = Date.now();
  if (!k.seenAt || now - Date.parse(k.seenAt) > 60e3) { k.seenAt = new Date(now).toISOString(); write(j); }
}
function list(user) { const j = read(); if (live(j)) write(j); return j.keys.filter((k) => !user || k.user === user).map(pub); }
function revoke(id) { const j = read(); const n = j.keys.length; j.keys = j.keys.filter((k) => k.id !== id); if (j.keys.length !== n) { write(j); return true; } return false; }
function revokeUser(user) {
  for (const [h, p] of pairs) if (p.user === user) pairs.delete(h);
  const j = read(); const n = j.keys.length; j.keys = j.keys.filter((k) => k.user !== user);
  if (j.keys.length !== n) write(j);
  return n - j.keys.length;
}
module.exports = { sha, makePair, peekPair, usePair, check, touch, list, revoke, revokeUser, MAX_PER_USER, PAIR_MS, FILE };
