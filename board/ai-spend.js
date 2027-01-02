// 솔루션이 쓰는 AI API(OpenAI 등) 사용액 — 이 서버(개발)에서 쓴 것만
'use strict';
const fs = require('fs');
const path = require('path');

const REL_RE = /^[\w./-]{1,200}$/, COL_RE = /^\w{1,64}$/, VAL_RE = /^[\w .:-]{1,60}$/, DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const KEEP_DAYS = 100;   // 지난달 전체 + 여유
const CHUNK = 1024 * 1024;
const rel = (s) => { s = String(s || ''); return REL_RE.test(s) && !s.startsWith('/') && !s.split('/').includes('..') ? s : ''; };
const col = (v, d) => { const s = v === undefined ? d : String(v || ''); return COL_RE.test(s) ? s : ''; };
const text = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n);
const dayOf = (ms) => new Date(ms).toISOString().slice(0, 10);

function source(s) {
  if (!s || typeof s !== 'object') return null;
  if (s.kind === 'jsonl') {
    const file = rel(s.file); if (!file) return null;
    const c = { kind: 'jsonl', file, provider: text(s.provider, 24) || 'openai' };
    for (const k of ['at', 'usd', 'model', 'purpose']) { c[k] = col(s[k], k); if (!c[k]) return null; }
    return c;
  }
  if (s.kind === 'mysql') {
    const env = rel(s.env), table = col(s.table, ''); if (!env || !table) return null;
    const c = { kind: 'mysql', env, table, match: {} };
    for (const [k, d] of [['date', 'usage_date'], ['usd', 'cost_usd'], ['model', 'model']]) { c[k] = col(s[k], d); if (!c[k]) return null; }
    for (const k of ['calls', 'provider', 'purpose']) c[k] = s[k] ? col(s[k], '') : '';
    c.providerName = text(s.providerName, 24);
    for (const [k, v] of Object.entries(s.match || {})) { if (!COL_RE.test(k) || !VAL_RE.test(String(v))) return null; c.match[k] = String(v); }
    return c;
  }
  if (s.kind === 'script') { const script = rel(s.script); return script ? { kind: 'script', script } : null; }
  return null;
}
/** 설정 — 없으면 null · 잘못 적힌 읽을 곳은 bad 로 세어 화면에 알림 */
function conf(p) {
  const a = p && p.aiUsage;
  if (!a || typeof a !== 'object' || !p.dir) return null;
  const all = Array.isArray(a.sources) ? a.sources.slice(0, 6) : [], sources = all.map(source);
  const labels = {}; for (const [k, v] of Object.entries(a.labels || {})) labels[text(k, 80)] = text(v, 40);
  const list = (x, n) => (Array.isArray(x) ? x : []).slice(0, 8).map((v) => text(v, n)).filter(Boolean);
  return { providers: list(a.providers, 24), missing: list(a.missing, 160), labels, sources: sources.filter(Boolean), bad: sources.filter((x) => !x).length };
}

/** .env 에서 DB 접속 칸만 */
function dbEnv(txt) {
  const o = {};
  for (const l of String(txt).split('\n')) {
    const m = l.match(/^\s*(?:export\s+)?DB_(HOST|USER|PASSWORD|PASS|NAME|PORT|SOCKET)\s*=\s*(.*?)\s*$/); if (!m) continue;
    const q = m[2].match(/^(["'`])([\s\S]*?)\1/);
    o[m[1]] = q ? q[2] : m[2].replace(/\s+#.*$/, '');
  }
  return o;
}
function sqlOf(c, since) {
  const day = 'DATE_FORMAT(`' + c.date + "`, '%Y-%m-%d')";
  const name = (k, d) => c[k] ? '`' + c[k] + '`' : "'" + d + "'";
  const where = ['`' + c.date + "` >= '" + since + "'"].concat(Object.entries(c.match).map(([k, v]) => '`' + k + "` = '" + v + "'"));
  return "SET time_zone='+00:00'; SET SESSION TRANSACTION READ ONLY; SELECT " + day + ' d, ' + name('provider', (c.providerName || 'openai').replace(/[^\w .-]/g, '')) + ' p, `' + c.model + '` m, ' + name('purpose', '') + ' u, '
    + (c.calls ? 'SUM(`' + c.calls + '`)' : 'COUNT(*)') + ' n, SUM(`' + c.usd + '`) c FROM `' + c.table + '` WHERE ' + where.join(' AND ') + ' GROUP BY d, p, m, u';
}

function make(opts) {
  const now = opts.now || (() => Date.now()), K = opts.K || ((ko) => ko);
  const run = opts.run;   // (file, args, {cwd, env}) → Promise<{ code, out, err }>
  const logs = new Map(), proj = new Map();   // 파일 → 읽은 자리·모은 것 · 솔루션 → 마지막 결과
  let busy = false;
  const key = (d, p, m, u) => [d, p, m, u].join('\t');
  function put(map, d, p, m, u, n, usd, noPrice) {
    if (!DAY_RE.test(d) || !Number.isFinite(usd) || usd < 0 || !Number.isFinite(n) || n < 0) return;
    const k = key(d, text(p, 24).toLowerCase(), text(m, 60), text(u, 80).split('@')[0]);   // «용도@시험이름» 은 용도로 모음
    const b = map.get(k) || { n: 0, usd: 0, un: 0 }; b.n += n; b.usd += usd; if (noPrice === true) b.un += n; map.set(k, b);
  }
  /** 줄마다 한 번 부른 기록 — 새로 붙은 부분만, 조각마다 쉬어 가며(관문이 안 멈추게) */
  async function jsonl(file, c) {
    const st = await fs.promises.stat(file);
    const id = JSON.stringify([file, c]); let L = logs.get(id);
    if (!L || st.size < L.off || st.ino !== L.ino) { L = { off: 0, ino: st.ino, map: new Map() }; logs.set(id, L); }
    if (st.size === L.off) return L.map;
    const fh = await fs.promises.open(file, 'r');
    try {
      let need = CHUNK;
      while (L.off < st.size) {
        const buf = Buffer.alloc(Math.min(need, st.size - L.off));
        const { bytesRead } = await fh.read(buf, 0, buf.length, L.off); if (!bytesRead) break;
        const end = buf.lastIndexOf(10, bytesRead - 1);
        if (end < 0) { if (L.off + bytesRead >= st.size || need >= 16 * CHUNK) break; need *= 2; continue; }   // 반쯤 쓰인 줄은 다음 차례에
        let i = 0;
        for (const l of buf.toString('utf8', 0, end).split('\n')) {
          if (++i % 1000 === 0) await new Promise(setImmediate);
          let o; try { o = JSON.parse(l); } catch (_) { continue; }
          const t = Date.parse(o && o[c.at]); if (!Number.isFinite(t)) continue;
          put(L.map, dayOf(t), c.provider, o[c.model], o[c.purpose], o.calls > 0 ? Number(o.calls) : 1, Number(o[c.usd]), o.priceUnknown);
        }
        L.off += end + 1; need = CHUNK;
        await new Promise(setImmediate);
      }
    } finally { await fh.close(); }
    return L.map;
  }
  async function mysql(dir, c, since) {
    const e = dbEnv(await fs.promises.readFile(path.join(dir, c.env), 'utf8')), pw = e.PASSWORD || e.PASS || '';
    if (!e.USER || !e.NAME) throw new Error(K('DB_USER·DB_NAME 이 .env 에 없음', 'DB_USER/DB_NAME missing in .env'));
    const args = ['--no-defaults', '--batch', '--raw', '-N', '--connect-timeout=10', '-u', e.USER].concat(e.SOCKET ? ['-S', e.SOCKET] : ['-h', e.HOST || '127.0.0.1', '-P', e.PORT || '3306'], ['-e', sqlOf(c, since), '--', e.NAME]);
    const r = await run('mysql', args, { env: { PATH: process.env.PATH, LANG: 'C.UTF-8', MYSQL_PWD: pw } });
    if (r.code !== 0) { const m = text((String(r.err).split('\n').filter((x) => /ERROR/.test(x))[0]) || 'mysql ' + r.code, 160); throw new Error(pw ? m.split(pw).join('***') : m); }
    const map = new Map();
    for (const l of String(r.out).split('\n')) { const f = l.split('\t'); if (f.length === 6) put(map, f[0], f[1], f[2], f[3], Number(f[4]), Number(f[5])); }
    return map;
  }
  async function script(dir, c) {
    const r = await run(process.execPath, [c.script], { cwd: dir });
    if (r.code !== 0) throw new Error('exit ' + r.code);
    let j; try { j = JSON.parse(r.out); } catch (_) { throw new Error(K('출력이 JSON 이 아님', 'output is not JSON')); }
    if (!j || !Array.isArray(j.rows)) throw new Error(K('출력에 rows 없음', 'no rows in output'));
    const map = new Map();
    for (const x of j.rows.slice(0, 20000)) if (x) put(map, String(x.date || ''), x.provider || 'openai', x.model, x.purpose, Number(x.calls == null ? 1 : x.calls), Number(x.usd), x.priceUnknown);
    return map;
  }
  /** 한 번 돌기 — 한 곳이 실패해도 나머지는 그대로. 실패한 곳은 지난번 숫자를 지키고 까닭을 남긴다 */
  async function tick(projects) {
    if (busy) return; busy = true;
    try {
      const keys = new Set();
      for (const p of projects) {
        const c = conf(p); if (!c) continue;
        keys.add(p.key);
        const old = proj.get(p.key) || { parts: [] }, parts = [], since = dayOf(now() - KEEP_DAYS * 864e5);
        for (const s of c.sources) {
          const sid = JSON.stringify(s), had = old.parts.find((x) => x.sid === sid);
          try { parts.push({ sid, map: s.kind === 'jsonl' ? await jsonl(path.join(p.dir, s.file), s) : s.kind === 'mysql' ? await mysql(p.dir, s, since) : await script(p.dir, s), at: now(), err: null }); }
          catch (e) { parts.push({ sid, map: had ? had.map : null, at: had ? had.at : null, err: text(e.code === 'ENOENT' ? K('파일 없음', 'file not found') : e.message || e, 160) }); }
        }
        proj.set(p.key, { conf: c, name: p.name || p.key, parts });
      }
      for (const k of [...proj.keys()]) if (!keys.has(k)) proj.delete(k);
    } finally { busy = false; }
  }
  /** 화면 자료 — 솔루션마다 오늘·이번 달·지난달 · 이번 달(없으면 지난달) 용도별 */
  function view() {
    if (!proj.size) return null;
    const t = now(), today = dayOf(t), month = today.slice(0, 7), pm = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)) - 2, 1)).toISOString().slice(0, 7);
    const z = () => ({ today: 0, month: 0, prev: 0, n: 0, pn: 0 });
    const sum = (b, d, x) => { if (d === today) b.today += x.usd; if (d.slice(0, 7) === month) { b.month += x.usd; b.n += x.n; } else if (d.slice(0, 7) === pm) { b.prev += x.usd; b.pn += x.n; } };
    const total = z(), list = [];
    for (const [k, r] of proj) {
      const b = z(), uses = new Map(), un = new Map(); let last = null, known = false;
      for (const part of r.parts) {
        if (!part.map) continue; known = true;
        for (const [kk, x] of part.map) {
          const [d, pv, m, u] = kk.split('\t'), id = u + '\t' + m;
          if (x.n && (!last || d > last)) last = d;
          sum(b, d, x); sum(total, d, x);
          if (x.un && d.slice(0, 7) >= pm) un.set(m, (un.get(m) || 0) + x.un);   // 지난달부터 — 표에 보이는 기간만
          if (!uses.has(id)) uses.set(id, Object.assign(z(), { name: r.conf.labels[u] || u || '?', model: m, provider: pv }));
          sum(uses.get(id), d, x);
        }
      }
      const rows = [...uses.values()].filter((x) => x.n || x.pn).sort((x, y) => (y.month - x.month) || (y.prev - x.prev));
      const errs = r.parts.filter((x) => x.err).map((x) => x.err); if (r.conf.bad) errs.push(K('projects.json aiUsage 에 잘못 적힌 읽을 곳 ', 'invalid source(s) in projects.json aiUsage: ') + r.conf.bad);
      const ats = r.parts.map((x) => x.at).filter(Boolean);
      list.push(Object.assign({ key: k, name: r.name, providers: r.conf.providers, missing: r.conf.missing, known, last, at: ats.length ? Math.min(...ats) : null, errs, uses: rows.slice(0, 8), more: Math.max(0, rows.length - 8), noPrice: [...un].map(([model, n]) => ({ model, n })) }, b));
    }
    list.sort((a, b) => (b.month + b.prev) - (a.month + a.prev));
    return { day: today, month, prevMonth: pm, total, known: list.some((x) => x.known), projects: list };
  }
  return { tick, view };
}
module.exports = { conf, dbEnv, sqlOf, make };
