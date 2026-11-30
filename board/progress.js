// 솔루션 개발 진행 안내 — PROGRESS_VIEW_PLAN.md
//   «전체 %» 는 만들지 않는다(분모 없음 → 거짓 정밀). 진행 중인 설계 묶음별 «몇 중 몇» + 지금 위치 한 줄 + 핵심 이슈 3개.
//   진실은 두 곳: ① «설계 문서로 개발» 계획(plan 단계 · 상황판이 git 으로 판정 = «기계 확인»)
//                ② 솔루션 방이 /개발완료 때 고치는 `<솔루션>/.claude/progress.json`(= 표시 없음 · 기계 확인만 «✓ 상황판 확인» 표시)
//   상황판은 읽기만 한다(솔루션 폴더를 고치지 않음) · AI 재평가 없음(비용 0).
//   방이 적은 «다 함» 은 커밋 번호가 있고 그 커밋이 git 에 있을 때만 센다.
'use strict';
const fs = require('fs');
const path = require('path');
const acct = require('./account');

const FILE = path.join('.claude', 'progress.json');
const MAX_BYTES = 64 * 1024;
const MAX_TRACKS = 3, MAX_ISSUES = 3, MAX_STEPS = 40;
const STALE_DAYS = 14;
const RECHECK_MS = 10 * 60 * 1000;   // 파일이 그대로여도 이만큼마다 커밋 확인을 다시(되돌린 커밋 등)
const HEX_RE = /^[0-9a-f]{7,40}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}/;

const cache = new Map();   // key → { sig, at, v }

function clip(s, n) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function cleanRel(raw) {
  const rel = String(raw || '').trim().replace(/^\.\//, '');
  if (!rel || rel.length > 300 || path.isAbsolute(rel) || rel.split(/[\\/]/).includes('..')) return null;
  return rel;
}
function commitsExist(dir, list) {
  const ok = new Set();
  if (!list.length) return ok;
  try {
    // cat-file --batch-check: 한 번 불러 여러 개 — 없는 것은 «missing»
    const out = String(acct.execFileSync('git', 'git', ['-C', dir, 'cat-file', '--batch-check'], { input: list.map((c) => c + '^{commit}').join('\n') + '\n', timeout: 10000, maxBuffer: 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'] }));
    out.split('\n').forEach((l, i) => { if (list[i] && / commit \d+$/.test(l)) ok.add(list[i]); });
  } catch (_) {}
  return ok;
}

/** progress.json 을 읽어 정리 — 파일 없음이면 null · 깨졌으면 { err } */
function readSelf(proj) {
  const f = path.join(proj.dir, FILE);
  let stt; try { stt = fs.statSync(f); } catch (_) { return null; }
  if (!stt.isFile()) return null;
  if (stt.size > MAX_BYTES) return { err: '파일이 너무 큼(64KB 넘음)' };
  let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return { err: 'JSON 이 깨짐' }; }
  if (!j || typeof j !== 'object') return { err: 'JSON 이 깨짐' };
  const updated = DATE_RE.test(String(j.updatedAt || '')) ? String(j.updatedAt).slice(0, 10) : new Date(stt.mtimeMs).toISOString().slice(0, 10);
  const tracks = (Array.isArray(j.tracks) ? j.tracks : []).slice(0, MAX_TRACKS).map((t) => {
    const steps = Array.isArray(t && t.steps) ? t.steps.slice(0, MAX_STEPS) : null;
    return { name: clip(t && t.name, 80) || '(이름 없음)', doc: cleanRel(t && t.doc), steps: steps && steps.length ? steps.map((s) => ({ title: clip(s && s.title, 120), done: !!(s && s.done), commit: s && HEX_RE.test(String(s.commit || '')) ? String(s.commit).toLowerCase() : null })) : null };
  });
  const want = [];
  for (const t of tracks) for (const s of t.steps || []) if (s.done && s.commit) want.push(s.commit);
  const have = commitsExist(proj.dir, [...new Set(want)]);
  return {
    updatedAt: updated,
    now: clip(j.now, 200),
    issues: (Array.isArray(j.issues) ? j.issues : []).slice(0, MAX_ISSUES).map((x) => clip(x, 160)).filter(Boolean),
    tracks: tracks.map((t) => {
      if (!t.steps) return { kind: 'self', name: t.name, doc: t.doc, done: null, total: null };   // 범위 미정 — 막대 없음
      const done = t.steps.filter((s) => s.done && s.commit && have.has(s.commit)).length;
      const claimed = t.steps.filter((s) => s.done).length;
      const next = t.steps.find((s) => !(s.done && s.commit && have.has(s.commit)));
      return { kind: 'self', name: t.name, doc: t.doc, done, total: t.steps.length, uncounted: claimed - done, next: next ? next.title : null };
    }),
  };
}

/** 솔루션 카드용 — programs = 이 솔루션의 진행 중(멈춤 포함) 개발 계획들 */
function view(proj, programs, nowMs) {
  nowMs = nowMs || Date.now();
  const f = path.join(proj.dir, FILE);
  let mt = 0; try { mt = fs.statSync(f).mtimeMs; } catch (_) {}
  const key = proj.key + '|' + proj.dir, sig = String(mt);
  let c = cache.get(key);
  if (!c || c.sig !== sig || nowMs - c.at > RECHECK_MS) { c = { sig, at: nowMs, v: readSelf(proj) }; cache.set(key, c); }
  const self = c.v;
  const machine = (programs || []).map((g) => {
    const steps = g.steps || [];
    const next = steps.find((s) => s.state !== 'passed');
    return { kind: 'machine', name: clip(g.title || g.doc || '개발 계획', 80), doc: g.doc || null, done: steps.filter((s) => s.state === 'passed').length, total: steps.length || null, next: next ? clip(next.title, 120) : null, status: g.status };
  });
  if (!self && !machine.length) return { none: true };
  const out = { tracks: machine.concat(self && self.tracks ? self.tracks : []).slice(0, MAX_TRACKS) };
  if (self && self.err) out.err = self.err;
  if (self && !self.err) {
    out.now = self.now; out.issues = self.issues; out.updatedAt = self.updatedAt;
    const age = Math.floor((nowMs - Date.parse(self.updatedAt + 'T00:00:00Z')) / 864e5);
    out.ageDays = age >= 0 ? age : 0; out.stale = age > STALE_DAYS;
  }
  return out;
}

module.exports = { view, readSelf, FILE, STALE_DAYS, _cache: cache };
