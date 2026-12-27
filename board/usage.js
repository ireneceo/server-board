'use strict';
/**
 * Claude Code 사용량 — 쓴 양(대화 기록) · 남은 양(공식 사용량, 주인이 켰을 때만)
 *
 * 쓴 양: ~/.claude/projects/<폴더>/*.jsonl (+ subagents/*.jsonl) 의 assistant 줄 message.usage 를 센다.
 *   - 파일마다 읽은 자리(off)를 기억해 새로 붙은 부분만 읽는다(처음 한 번은 8일 치 · 조금씩 쉬어 가며).
 *   - 같은 응답이 여러 줄(생각·도구 줄마다 같은 usage)로 적히므로 message.id + requestId 로 한 번만 센다.
 *   - 10분 칸 × 솔루션 × 모델로 모아 둔다(8일 지나면 버림). 대화 글 자체는 기억하지 않는다 — 숫자만.
 * 남은 양: Claude Code 가 /usage 화면에 쓰는 공식 사용량(5시간·주간 몇 % 썼는지 · 풀리는 시각).
 *   이 서버 로그인(.credentials.json)의 열쇠를 읽어 Anthropic 에 묻는 일이라 config.json usageOfficial:true 일 때만 한다.
 *   열쇠가 만료됐으면 묻지 않는다(새로 받기 = refresh 는 Claude Code 몫 — 상황판이 하면 로그인이 꼬일 수 있음).
 */
const fs = require('fs');
const path = require('path');
const https = require('https');

const SLOT_MS = 10 * 60e3;
const KEEP_MS = 8 * 24 * 3600e3;
const CHUNK = 4 * 1024 * 1024;
const MARK = Buffer.from('"output_tokens"'), NONE = Buffer.alloc(0);

function make(opts) {
  const root = opts.root;                         // ~/.claude/projects
  const projOf = opts.projOf || (() => 'other');  // 폴더 이름 → 솔루션 키
  const now = opts.now || (() => Date.now());
  const files = new Map();   // 파일 → { off, size, mtime, proj, tail }
  const seen = new Map();    // 응답 번호 → 시각
  const slots = new Map();   // 'slot|proj|model' → { n, inp, cc, cr, out }
  let busy = false, scannedAt = 0, firstDone = false;

  function add(ts, proj, model, u) {
    const slot = Math.floor(ts / SLOT_MS) * SLOT_MS;
    const k = slot + '|' + proj + '|' + model;
    let b = slots.get(k);
    if (!b) { b = { n: 0, inp: 0, cc: 0, cr: 0, out: 0 }; slots.set(k, b); }
    b.n++; b.inp += u.input_tokens || 0; b.cc += u.cache_creation_input_tokens || 0; b.cr += u.cache_read_input_tokens || 0; b.out += u.output_tokens || 0;
  }
  function line(l, proj, cut) {
    if (l.indexOf('"output_tokens"') < 0 || l.indexOf('"assistant"') < 0) return;
    let o; try { o = JSON.parse(l); } catch (_) { return; }
    const m = o && o.type === 'assistant' && o.message;
    if (!m || !m.usage || m.model === '<synthetic>') return;
    const ts = Date.parse(o.timestamp); if (!(ts > cut)) return;
    const id = (m.id || '') + ':' + (o.requestId || '');
    if (id !== ':') { if (seen.has(id)) return; seen.set(id, ts); }
    add(ts, proj, String(m.model || '?').replace(/^claude-/, '').replace(/-\d{8}$/, ''), m.usage);
  }
  function list() {
    const out = [];
    let dirs = []; try { dirs = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name); } catch (_) { return out; }
    for (const d of dirs) {
      const proj = projOf(d), dp = path.join(root, d);
      let ents = []; try { ents = fs.readdirSync(dp, { withFileTypes: true }); } catch (_) { continue; }
      for (const e of ents) {
        if (e.isFile() && e.name.endsWith('.jsonl')) out.push({ f: path.join(dp, e.name), proj });
        else if (e.isDirectory()) {
          const sd = path.join(dp, e.name, 'subagents');
          let se = []; try { se = fs.readdirSync(sd); } catch (_) { continue; }
          for (const n of se) if (n.endsWith('.jsonl')) out.push({ f: path.join(sd, n), proj });
        }
      }
    }
    return out;
  }
  const pause = () => new Promise((r) => setImmediate(r));
  async function readNew(f, st, info, cut) {
    if (st.size < info.off) { info.off = 0; info.tail = NONE; }   // 새로 써진 파일
    const fh = await fs.promises.open(f, 'r');
    try {
      while (info.off < st.size) {
        const len = Math.min(CHUNK, st.size - info.off);
        const buf = Buffer.allocUnsafe(len);
        const { bytesRead } = await fh.read(buf, 0, len, info.off);
        if (!bytesRead) break;
        info.off += bytesRead;
        const got = buf.subarray(0, bytesRead), all = info.tail.length ? Buffer.concat([info.tail, got]) : got;
        for (let pos = 0; ;) {
          const k = all.indexOf(MARK, pos); if (k < 0) break;
          const e = all.indexOf(10, k); if (e < 0) break;   // 아직 덜 쓴 줄 — 다음에
          line(all.toString('utf8', all.lastIndexOf(10, k) + 1, e), info.proj, cut);
          pos = e + 1;
        }
        info.tail = Buffer.from(all.subarray(all.lastIndexOf(10) + 1));   // 떼어 복사 — 4MB 를 붙들고 있지 않게
        if (info.tail.length > 64 * 1024 * 1024) info.tail = NONE;   // 끝없는 한 줄 — 버림
        await pause();
      }
    } finally { await fh.close(); }
  }
  /** 새로 붙은 부분 읽기 — 겹쳐 돌지 않음 */
  async function scan() {
    if (busy) return false;
    busy = true;
    try {
      const t = now(), cut = t - KEEP_MS, live = new Set();
      for (const { f, proj } of list()) {
        live.add(f);
        let st; try { st = fs.statSync(f); } catch (_) { continue; }
        let info = files.get(f);
        if (!info) {
          if (st.mtimeMs < cut) { files.set(f, { off: st.size, size: st.size, mtime: st.mtimeMs, proj, tail: NONE }); continue; }   // 8일 넘은 파일은 건너뜀(뒤에 붙으면 그 부분만)
          info = { off: 0, size: 0, mtime: 0, proj, tail: NONE }; files.set(f, info);
        }
        if (st.size === info.off && st.mtimeMs === info.mtime) continue;
        try { await readNew(f, st, info, cut); } catch (_) { /* 읽다 실패 — 다음 차례에 */ }
        info.size = st.size; info.mtime = st.mtimeMs;
      }
      for (const f of files.keys()) if (!live.has(f)) files.delete(f);
      for (const [k, ts] of seen) if (ts < cut) seen.delete(k);
      const cutSlot = Math.floor(cut / SLOT_MS) * SLOT_MS;
      for (const k of slots.keys()) if (Number(k.split('|')[0]) < cutSlot) slots.delete(k);
      scannedAt = t; firstDone = true;
      return true;
    } finally { busy = false; }
  }
  /** 창(시작 시각부터 지금까지) 하나의 합계 */
  function sum(from) {
    const tot = { n: 0, inp: 0, cc: 0, cr: 0, out: 0 }, byProj = {}, byModel = {};
    const fromSlot = Math.floor(from / SLOT_MS) * SLOT_MS;
    for (const [k, b] of slots) {
      const [s, proj, model] = k.split('|');
      if (Number(s) < fromSlot) continue;
      for (const x of [tot, byProj[proj] || (byProj[proj] = { n: 0, inp: 0, cc: 0, cr: 0, out: 0 }), byModel[model] || (byModel[model] = { n: 0, inp: 0, cc: 0, cr: 0, out: 0 })]) {
        x.n += b.n; x.inp += b.inp; x.cc += b.cc; x.cr += b.cr; x.out += b.out;
      }
    }
    const rows = (o) => Object.keys(o).map((k) => Object.assign({ key: k }, o[k])).sort((a, b) => (b.inp + b.cc + b.out) - (a.inp + a.cc + a.out));
    return Object.assign(tot, { byProj: rows(byProj), byModel: rows(byModel) });
  }
  /** 화면용 — dayStart: 오늘 0시(서버 시간대) */
  function view(dayStart) {
    const t = now();
    return { ready: firstDone, at: scannedAt || null, scanning: busy && !firstDone,
      win: { h5: sum(t - 5 * 3600e3), today: sum(dayStart), d7: sum(t - 7 * 24 * 3600e3) } };
  }
  return { scan, view, sum, line, _slots: slots, _files: files };
}

/** 폴더 이름 → 솔루션 키 — Claude Code 는 작업 폴더 경로의 / . 를 - 로 바꿔 폴더 이름을 만든다. 가장 긴 것이 맞음 */
function projMapper(projects) {
  const enc = (d) => String(d || '').replace(/[^A-Za-z0-9]/g, '-');
  const list = (projects || []).filter((p) => p && p.dir && p.key).map((p) => ({ key: p.key, e: enc(p.dir) })).sort((a, b) => b.e.length - a.e.length);
  return (name) => {
    for (const p of list) if (name === p.e || name.startsWith(p.e + '-')) return p.key;
    return 'other';
  };
}

/** 공식 사용량(남은 양) — 켰을 때만 · 5분에 한 번 · 열쇠는 이 함수 안에서만 쓰고 어디에도 남기지 않음 */
function officialReader(opts) {
  const credFile = opts.credFile;
  const EVERY = opts.every || 5 * 60e3;
  let last = { at: 0, v: null, err: null }, inflight = false;
  function token() {
    let c; try { c = JSON.parse(fs.readFileSync(credFile, 'utf8')).claudeAiOauth; } catch (_) { return { err: 'nocred' }; }
    if (!c || !c.accessToken) return { err: 'nocred' };
    if (c.expiresAt && c.expiresAt < Date.now() + 60e3) return { err: 'expired' };
    return { tok: c.accessToken };
  }
  function norm(j) {
    const one = (x) => (x && typeof x.utilization === 'number' ? { used: Math.round(x.utilization), resetsAt: x.resets_at ? Date.parse(x.resets_at) || null : null } : null);
    return { h5: one(j.five_hour), d7: one(j.seven_day), d7opus: one(j.seven_day_opus), d7sonnet: one(j.seven_day_sonnet),
      extra: j.extra_usage && j.extra_usage.is_enabled ? { used: j.extra_usage.used_credits, limit: j.extra_usage.monthly_limit } : null,
      fields: Object.keys(j || {}).map((k) => k + (j[k] == null ? ':null' : j[k] && typeof j[k] === 'object' ? ':' + Object.keys(j[k]).filter((x) => j[k][x] != null).join('+') : '')) };   // 모양만(값 없음) — 칸 이름이 바뀌면 알아보게
  }
  function tick() {
    if (inflight || Date.now() - last.at < EVERY) return;
    const t = token();
    if (t.err) { last = { at: Date.now(), v: last.v, err: t.err }; return; }
    inflight = true;
    const req = https.request({ host: 'api.anthropic.com', path: '/api/oauth/usage', method: 'GET', timeout: 10000,
      headers: { Authorization: 'Bearer ' + t.tok, 'anthropic-beta': 'oauth-2025-04-20', 'User-Agent': 'server-board' } }, (res) => {
      let b = ''; res.setEncoding('utf8'); res.on('data', (d) => { if (b.length < 65536) b += d; });
      res.on('end', () => {
        inflight = false;
        if (res.statusCode !== 200) { last = { at: Date.now(), v: last.v, err: 'http' + res.statusCode }; return; }
        try { last = { at: Date.now(), v: norm(JSON.parse(b)), err: null }; } catch (_) { last = { at: Date.now(), v: last.v, err: 'parse' }; }
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', () => { inflight = false; last = { at: Date.now(), v: last.v, err: 'net' }; });
    req.end();
  }
  return { tick, view: () => ({ at: last.at || null, err: last.err, ...(last.v || {}) }), _norm: norm };
}

module.exports = { make, projMapper, officialReader, SLOT_MS };
