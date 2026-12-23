'use strict';

const SKIP_REF = /^(audit(-fix)?|verify|reply|look|publish|browse[a-z]*|inq[a-z]*|backup-create|verify-setup|diverged|testfail|done):/i;
const VISIBLE_MIN = 2;                       // 일원 2개부터 화면에(혼자 묶음은 숨김 — 그래도 후보로는 씀 · Fable ⑥)
const IDLE_MS = 14 * 864e5;
const DONE_SHOW_MS = 3 * 864e5;              // 끝난 묶음 «✓» 로 보이는 기간
const DROP_MS = 30 * 864e5;                  // 닫힌 묶음 지우기
const CAND_MAX = 30;
const NAME_MAX = 24;

function clip(s, n) { s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
function tms(x) { const n = typeof x === 'number' ? x : Date.parse(x || ''); return isNaN(n) ? 0 : n; }

/** 묶을 «사람의 일» 인가 — 상황판이 만든 일·이어서 하기·명령은 뺌 (Fable ③ — 선검사 needsCheck 와 다름: 우선 실행·front 도 묶음) */
function groupable(q) {
  if (!q || !q.task || !q.project) return false;
  if (q.gate || q.program || q.note || q.resumeSessionId || q.todoAsk || q.todoCheck || q.inqFlow || q.inqDone || q.handoverFrom || q.setup || q.scout) return false;
  if (String(q.task).trim().startsWith('/')) return false;
  if (/^\s*\[(상황판|Board)[\s\]—-]/i.test(String(q.task))) return false;
  if (SKIP_REF.test(String(q.ref || ''))) return false;
  return true;
}

function groups(st) { st.workGroups = st.workGroups || {}; return st.workGroups; }
function seen(st) { st.wgSeen = st.wgSeen || {}; return st.wgSeen; }
function markSeen(st, qid) {
  const s = seen(st); s[qid] = Date.now();
  const ks = Object.keys(s); if (ks.length > 1500) ks.sort((a, b) => s[a] - s[b]).slice(0, ks.length - 1500).forEach((k) => delete s[k]);
}
function findMember(st, pred) {
  for (const g of Object.values(groups(st))) { const m = g.members.find(pred); if (m) return { g, m }; }
  return null;
}
function memberKey(m) { return m.id ? 'r:' + m.id : 'q:' + m.qid; }

/** 방이 시작된 순간 — 그 일(qid)의 일원에 방 번호를 적고, 아직 안 묶인 일은 묶을 차례에 넣음 (Fable ② · qStarted 는 300개에서 잘림) */
function started(st, items, id) {
  st.wgPending = st.wgPending || [];
  for (const q of items || []) {
    if (!q || !q.qid) continue;
    const hit = findMember(st, (m) => m.qid === q.qid);
    if (hit) { hit.m.id = id; hit.g.touchedAt = new Date().toISOString(); continue; }   // 막 시작 — «움직임» (Fable 완료 검증 ③)
    if (seen(st)[q.qid] || !groupable(q)) continue;
    if (!st.wgPending.some((x) => x.qid === q.qid)) st.wgPending.push({ qid: q.qid, id, project: q.project, title: clip(q.title || '', 60), task: String(q.task || '').slice(0, 1500), at: new Date().toISOString() });
  }
  if (st.wgPending.length > 50) st.wgPending = st.wgPending.slice(-50);
}

/** 넘긴 방(handover) — 앞 방은 곧바로 completed 에 들어가므로 일원을 새 방으로 옮김 (Fable ①) */
function followHandover(st) {
  const map = {};
  for (const h of Object.values(st.handover || {})) if (h && h.id && h.newId) map[h.id] = h.newId;
  let n = 0;
  for (const g of Object.values(groups(st))) for (const m of g.members) {
    let i = 0; while (m.id && map[m.id] && i++ < 10) { m.id = map[m.id]; n++; }
  }
  return n;
}

/** 일원 상태 — ctx: { rooms(배열), doneIds(Set), queued(Set qid) } */
function memberState(m, ctx) {
  if (m.id) {
    if (ctx.doneIds.has(m.id)) return 'confirmed';
    const r = ctx.roomById.get(m.id);
    if (r) {
      const c = r.status && r.status.code;
      if (r.turnOpen || r.pendingReply) return 'working';   // 답이 줄 선 ✅ 방은 «끝남» 아님 (Fable 완료 검증 ④)
      if (c === 'done' || c === 'off') return 'finished';
      if (c === 'waiting' || c === 'blocked' || c === 'stuck') return 'waiting';
      if (c === 'stopped' || c === 'later') return 'resting';
      return 'working';
    }
    return 'gone';
  }
  return ctx.queued.has(m.qid) ? 'queued' : 'gone';
}
function ctxOf(st, rooms) {
  const roomById = new Map(); for (const r of rooms || []) if (r && r.id) roomById.set(r.id, r);
  const doneIds = new Set(); for (const c of Object.values(st.completed || {})) if (c && c.id) doneIds.add(c.id);
  const queued = new Set((st.queue || []).map((q) => q.qid));
  return { roomById, doneIds, queued };
}
const LIVE = new Set(['queued', 'working', 'waiting']);

/** 닫기·다시 열기·지우기 (Fable ⑦) — 바뀐 게 있으면 true */
function closeTick(st, rooms, now) {
  now = now || Date.now();
  const ctx = ctxOf(st, rooms); let changed = followHandover(st) > 0;
  for (const [gid, g] of Object.entries(groups(st))) {
    const states = g.members.map((m) => memberState(m, ctx));
    const counted = states.filter((s) => s !== 'gone');
    if (g.closedAt) {
      if (now - tms(g.closedAt) > DROP_MS) { delete st.workGroups[gid]; changed = true; continue; }
      if ((g.closeWhy === 'done' || g.closeWhy === 'gone') && counted.some((s) => s !== 'confirmed' && s !== 'finished')) { delete g.closedAt; delete g.closeWhy; g.touchedAt = new Date(now).toISOString(); changed = true; }   // 다시 일함 → 다시 엶
      continue;
    }
    let act = tms(g.touchedAt || g.createdAt);
    for (const m of g.members) { const r = m.id && ctx.roomById.get(m.id); if (r && r.lastActivity) act = Math.max(act, tms(r.lastActivity)); }
    let why = null;
    if (!counted.length) { if (now - act > 864e5) why = 'gone'; }
    else if (counted.every((s) => s === 'confirmed')) why = 'done';
    else if (!counted.some((s) => LIVE.has(s)) && now - act > IDLE_MS) why = 'idle';
    if (why) { g.closedAt = new Date(now).toISOString(); g.closeWhy = why; changed = true; }
  }
  return changed;
}

/** haiku 에 보여 줄 후보 — 보이는 묶음 먼저 → 최근 혼자 묶음 → 3일 안에 닫힌 묶음 (Fable ⑥·참고) */
function candidates(st, project, now) {
  now = now || Date.now();
  const all = Object.values(groups(st)).filter((g) => g.project === project);
  const by = (a, b) => tms(b.touchedAt || b.createdAt) - tms(a.touchedAt || a.createdAt);
  const open = all.filter((g) => !g.closedAt);
  const vis = open.filter((g) => g.members.length >= VISIBLE_MIN).sort(by);
  const solo = open.filter((g) => g.members.length < VISIBLE_MIN).sort(by);
  const recent = all.filter((g) => g.closedAt && g.closeWhy === 'done' && now - tms(g.closedAt) < DONE_SHOW_MS).sort(by);
  return vis.concat(solo, recent).slice(0, CAND_MAX);
}

function assignPrompt(projName, item, cands, en) {
  const list = cands.map((g) => '- [' + g.gid + '] ' + g.name + ' — ' + g.members.slice(-4).map((m) => '«' + clip(m.title, 50) + '»').join(', ')).join('\n') || (en ? '- (none yet)' : '- (아직 없음)');
  return (en ? [
    'You sort development tasks of the project «' + projName + '» into groups of the SAME context (same feature, same screen/flow, same problem or its follow-ups).',
    'Existing groups (id, name, recent tasks):', list, '',
    'New task: «' + clip(item.title, 80) + '»', String(item.task || '').slice(0, 1500), '',
    'Answer with ONE line of JSON only: {"group":"<existing id>|new|none","name":"<only for new: short group name, max 4 words>"}',
    '- existing id: only when the task clearly continues/fixes/extends that group\'s work. Similar words alone are not enough.',
    '- new: a piece of feature/problem work likely to get related tasks later.',
    '- none: a tiny one-off chore (a single wording fix, a question, a check) with no context to group.',
  ] : [
    '너는 솔루션 «' + projName + '» 의 개발 일을 «같은 맥락»(같은 기능·같은 화면/흐름·같은 문제와 그 뒷일)끼리 묶는다.',
    '지금 묶음(번호, 이름, 최근 일):', list, '',
    '새 일: «' + clip(item.title, 80) + '»', String(item.task || '').slice(0, 1500), '',
    '답은 JSON 한 줄만: {"group":"<지금 묶음 번호>|new|none","name":"<new 일 때만: 묶음 이름 12자 안팎 명사구>"}',
    '- 지금 묶음 번호: 이 일이 그 묶음 일을 분명히 잇거나·고치거나·넓힐 때만. 낱말이 비슷한 것만으로는 안 됨.',
    '- new: 뒤에 관련 일이 더 올 만한 기능·문제 일.',
    '- none: 맥락 없는 아주 작은 단발 일(문구 하나·질문·확인).',
  ]).join('\n');
}
function parseAssign(out, candIds) {
  const ms = String(out || '').match(/\{[^{}]*"group"[^{}]*\}/g);
  if (!ms) return null;
  try {
    const j = JSON.parse(ms[ms.length - 1]);
    const g = String(j.group || '').trim();
    if (g === 'none') return { group: 'none' };
    if (g === 'new') { const name = clip(String(j.name || '').replace(/[«»"`*#]/g, ''), NAME_MAX); return name ? { group: 'new', name } : null; }
    return candIds.includes(g) ? { group: g } : { group: 'none', bad: g };   // 보여 준 후보 밖 번호는 받지 않음 (Fable ⑤)
  } catch (_) { return null; }
}
function newGid(st) { let g; do { g = 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5); } while (groups(st)[g]); return g; }

/** 판정 적용 — 기다린 뒤 새로 읽은 st 에 (Fable ⑤) */
function applyAssign(st, item, v, now) {
  const at = new Date(now || Date.now()).toISOString();
  markSeen(st, item.qid);
  const pend = (st.wgPending || []).find((x) => x.qid === item.qid);   // 기다리는 사이 우선 실행으로 시작 → 방 번호가 여기 (Fable 완료 검증 ②)
  st.wgPending = (st.wgPending || []).filter((x) => x.qid !== item.qid);
  if (!v || v.group === 'none') return null;
  if ((st.wgOut || {})[item.qid] || (item.id && (st.wgOut || {})['r:' + item.id])) return null;   // 손으로 뺀 일은 다시 안 묶음 (Fable ⑪)
  if (findMember(st, (m) => m.qid === item.qid || (item.id && m.id === item.id))) return null;
  // 대기열에서 이미 시작했으면 방 번호를 같이
  const qs = (st.qStarted || {})[item.qid];
  const member = { qid: item.qid, id: item.id || (pend && pend.id) || (qs && qs.id) || undefined, title: clip(item.title, 60), at };
  let g;
  if (v.group === 'new') { const gid = newGid(st); g = st.workGroups[gid] = { gid, project: item.project, name: v.name, createdAt: at, touchedAt: at, members: [] }; }
  else { g = groups(st)[v.group]; if (!g || g.project !== item.project) return null; if (g.closedAt) { delete g.closedAt; delete g.closeWhy; } }
  g.members.push(member); g.touchedAt = at;
  return g.gid;
}

/** 다음 묶을 일 — 방이 시작된 일(wgPending) 먼저, 그다음 대기열(제목이 붙은 것만) */
function nextItem(st) {
  const s = seen(st);
  for (const x of st.wgPending || []) if (!s[x.qid]) return x;
  for (const q of st.queue || []) if (groupable(q) && !s[q.qid] && !q.titlePending && q.title) return { qid: q.qid, project: q.project, title: q.title, task: String(q.task).slice(0, 1500) };
  return null;
}

// ── 처음 한 번 묶기 (Fable ⑧) — 지난 7일 끝난 일·방·대기 일 제목을 한 번에 · 이미 다 완료된 묶음은 만들지 않음 ──
const ROUTINE_RE = /^(정기 점검|아침 점검|배포|검증 후 배포|개발완료|\/|🤖|AI 테스트|할 일 점검|공개판|점검|답:|Scheduled|Deploy|Dev done)/i;
function backfillItems(st, project, rooms, now) {
  now = now || Date.now();
  const items = [], ids = new Set();
  const doneIds = new Set();
  for (const c of Object.values(st.completed || {})) {
    if (!c || c.project !== project || !c.id || ROUTINE_RE.test(String(c.name || ''))) continue;
    if (now - Math.max(tms(c.confirmedAt), tms(c.startedAt)) > 7 * 864e5) continue;
    if (ids.has(c.id)) continue; ids.add(c.id); doneIds.add(c.id);
    items.push({ id: c.id, title: clip(c.name, 60), done: true });
  }
  for (const r of rooms || []) {
    if (!r || r.project !== project || !r.id || ids.has(r.id) || r.kind !== 'background' || ROUTINE_RE.test(String(r.name || ''))) continue;
    if (now - tms(r.startedAt) > 7 * 864e5) continue;
    ids.add(r.id); items.push({ id: r.id, title: clip(r.name, 60) });
  }
  for (const q of st.queue || []) if (q.project === project && groupable(q) && q.title) items.push({ qid: q.qid, title: clip(q.title, 60) });
  return items.slice(-80);
}
function backfillPrompt(projName, items, en) {
  const list = items.map((x, i) => (i + 1) + '. ' + x.title).join('\n');
  return (en ? [
    'Group these recent development tasks of «' + projName + '» by SAME context (same feature, screen/flow, or problem and its follow-ups).',
    'Ignore routine/maintenance items. Only make groups of 2 or more tasks; leave unrelated tasks out. Similar words alone are not enough.',
    list, '',
    'Answer with JSON only: {"groups":[{"name":"<short name, max 4 words>","items":[<numbers>]}]}',
  ] : [
    '솔루션 «' + projName + '» 의 최근 개발 일을 «같은 맥락»(같은 기능·화면/흐름·같은 문제와 뒷일)끼리 묶어라.',
    '정기 점검·관리 같은 일은 빼고, 2개 이상인 묶음만 만든다. 관련 없는 일은 넣지 않는다. 낱말이 비슷한 것만으로는 안 됨.',
    list, '',
    '답은 JSON 만: {"groups":[{"name":"<묶음 이름 12자 안팎>","items":[<번호들>]}]}',
  ]).join('\n');
}
function parseBackfill(out, n) {
  const s = String(out || ''); const a = s.indexOf('{'), b = s.lastIndexOf('}');
  if (a < 0 || b <= a) return null;
  try {
    const j = JSON.parse(s.slice(a, b + 1));
    if (!Array.isArray(j.groups)) return null;
    const used = new Set();
    return j.groups.map((g) => ({ name: clip(String(g.name || '').replace(/[«»"`*#]/g, ''), NAME_MAX), items: (Array.isArray(g.items) ? g.items : []).map(Number).filter((i) => Number.isInteger(i) && i >= 1 && i <= n && !used.has(i) && used.add(i)) }))
      .filter((g) => g.name && g.items.length >= VISIBLE_MIN);
  } catch (_) { return null; }
}
function applyBackfill(st, project, items, parsed, now) {
  const at = new Date(now || Date.now()).toISOString(); let made = 0;
  for (const g of parsed || []) {
    const ms = g.items.map((i) => items[i - 1]);
    if (ms.every((x) => x.done)) continue;   // 이미 다 완료 — 첫날 «끝난 묶음» 으로 채우지 않음
    if (ms.some((x) => findMember(st, (m) => (x.id && m.id === x.id) || (x.qid && m.qid === x.qid)))) continue;
    const gid = newGid(st);
    st.workGroups[gid] = { gid, project, name: g.name, createdAt: at, touchedAt: at, backfill: true, members: ms.map((x) => ({ qid: x.qid, id: x.id, title: x.title, at })) };
    made++;
  }
  for (const g of parsed || []) for (const i of g.items) { const x = items[i - 1]; if (x && x.qid && findMember(st, (m) => m.qid === x.qid)) markSeen(st, x.qid); }   // 묶인 것만 — 안 묶인 대기 일은 따로 배정 받게
  st.wgBackfill = st.wgBackfill || {}; st.wgBackfill[project] = at;
  return made;
}

/** 솔루션 카드용 */
function view(st, project, rooms, now) {
  now = now || Date.now();
  const ctx = ctxOf(st, rooms), out = [];
  for (const g of Object.values(groups(st))) {
    if (g.project !== project) continue;
    if (g.closedAt && !(g.closeWhy === 'done' && now - tms(g.closedAt) < DONE_SHOW_MS)) continue;
    const ms = g.members.map((m) => {
      const s = memberState(m, ctx), r = m.id && ctx.roomById.get(m.id);
      return { key: memberKey(m), id: m.id || null, qid: m.qid || null, title: (r && r.name) || m.title, state: s, sessionId: r ? r.sessionId : null };
    }).filter((m) => m.state !== 'gone');
    if (ms.length < VISIBLE_MIN) continue;
    const n = (k) => ms.filter((m) => m.state === k).length;
    let act = tms(g.touchedAt || g.createdAt);
    for (const m of g.members) { const r = m.id && ctx.roomById.get(m.id); if (r && r.lastActivity) act = Math.max(act, tms(r.lastActivity)); }
    out.push({ gid: g.gid, name: g.name, closed: !!g.closedAt, total: ms.length, confirmed: n('confirmed'), finished: n('finished'), working: n('working') + n('waiting'), queued: n('queued'), resting: n('resting'), members: ms, at: act });
  }
  return out.sort((a, b) => (a.closed - b.closed) || (b.at - a.at));
}

/** 손으로: 묶음 닫기 · 일원 빼기 */
function closeGroup(st, gid, now) { const g = groups(st)[gid]; if (!g || g.closedAt) return false; g.closedAt = new Date(now || Date.now()).toISOString(); g.closeWhy = 'hand'; return true; }
function dropMember(st, gid, key) {
  const g = groups(st)[gid]; if (!g) return false;
  const i = g.members.findIndex((m) => memberKey(m) === key || (m.qid && 'q:' + m.qid === key));
  if (i < 0) return false;
  const m = g.members.splice(i, 1)[0];
  st.wgOut = st.wgOut || {}; if (m.qid) st.wgOut[m.qid] = Date.now(); if (m.id) st.wgOut['r:' + m.id] = Date.now();
  const ks = Object.keys(st.wgOut); if (ks.length > 500) ks.sort((a, b) => st.wgOut[a] - st.wgOut[b]).slice(0, ks.length - 500).forEach((k) => delete st.wgOut[k]);
  return true;
}

module.exports = { groupable, started, followHandover, memberState, closeTick, candidates, assignPrompt, parseAssign, applyAssign, nextItem, backfillItems, backfillPrompt, parseBackfill, applyBackfill, view, closeGroup, dropMember, VISIBLE_MIN };
