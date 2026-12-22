'use strict';
const fs = require('fs');
const path = require('path');

const NOTE_RE = /^\s*\[(?:(?:시작 전 선검사|Pre-start check|Pre-check)\][^\n]*|(?:이 일: 단계 \d+\/\d+[^\n]*? — 끝나면 보고에|This task: stage \d+\/\d+[^\n]*? — end the report with)[^\n]*\]|(?:이 일: 팀원 |This task: proposed by team member )[^\n]*\]|(?:재발 \d+번째\] 같은 문제를 이미|Repeat #\d+\] this same problem was already)[^\n]*|(?:바로 진행 — 디자이너|Direct start — designer|데이터 잠금 — 디자이너|Data lock — designer task|Data lock — task from a designer)[^\n]*\]|(?:이 솔루션은 «검증은 묶어서 따로» 로 켜져 있음|This project has «verify in batches» on)[\s\S]*?(?:못 돌린 검사를 통과했다고 쓰지 않는다\.|Never claim checks you did not run\.))[ \t]*(?:(?:\r?\n)+|$)/;
function bare(t) { let s = String(t || ''), m; while ((m = NOTE_RE.exec(s))) s = s.slice(m[0].length); return s; }
const BATCH_RE = /^\s*\[(?:상황판 묶음 배정|Board — batch of)/;
const clean = (t) => bare(t).trim();

function open(file) {
  const items = new Map();   // qid → { qid, project, task, title, at }
  const rooms = new Map();   // 방 번호 → { room, qids, task, project, at }
  const used = new Set();    // 방이 생긴 qid
  let filled = false;
  function take(o) {
    if (o.k === 'q' && o.qid) items.set(o.qid, Object.assign({}, items.get(o.qid), o));
    else if (o.k === 'r' && o.room) { rooms.set(o.room, o); (o.qids || []).forEach((q) => used.add(q)); }
    else if (o.k === 'filled') filled = true;
  }
  let raw = ''; try { raw = fs.readFileSync(file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  for (const l of raw.split('\n')) { if (!l) continue; try { take(JSON.parse(l)); } catch (_) { /* 쓰다 끊긴 줄 */ } }
  let torn = !!raw && !raw.endsWith('\n');
  function put(list) {   // 파일에 쓴 뒤에만 기억 — 못 썼으면 다음 저장 때 다시 시도
    if (!list.length) return;
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    fs.appendFileSync(file, (torn ? '\n' : '') + list.map((o) => JSON.stringify(o)).join('\n') + '\n', { mode: 0o600 });
    torn = false; list.forEach(take);
  }
  /** 대기열 — 처음 보거나 글·제목이 바뀐 것만 쌓는다. 이미 있는 방에 보내는 답·이어서는 «시킨 일» 이 아니라 뺀다 */
  function queue(list) {
    const add = [];
    for (const q of list || []) {
      if (!q || !q.qid || q.resumeSessionId || q.handoverFrom || !String(q.task || '').trim()) continue;
      const had = items.get(q.qid), task = String(q.task), title = q.titlePending ? undefined : q.title;
      if (had && had.task === task && (!title || had.title === title)) continue;
      add.push({ k: 'q', qid: q.qid, project: q.project, task, title: title || (had && had.title) || q.title, at: (had && had.at) || q.createdAt || new Date().toISOString() });
    }
    put(add);
  }
  /** 방이 시작함 — 어느 글(묶음이면 여럿)로 */
  function start(room, qids, more) {
    if (!room) return;
    put([Object.assign({ k: 'r', room, qids: (qids || []).filter((q) => items.has(q)), at: new Date().toISOString() }, more || {})]);
  }
  /** 이 방에 시킨 글 — 없으면 '' */
  function of(room) {
    const r = rooms.get(room); if (!r) return '';
    const ts = (r.qids || []).map((q) => items.get(q)).filter(Boolean).map((x) => clean(x.task));
    return ts.length > 1 ? ts.map((t, i) => (i + 1) + '. ' + t).join('\n\n') : ts[0] || clean(r.task);
  }
  /** 방 없이 끝난 글(대기열에서 빠짐·다른 일에 합쳐짐) — 새것 먼저 */
  function loose(skip) {
    return [...items.values()].filter((x) => !used.has(x.qid) && !skip.has(x.qid)).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  }
  /**
   * 처음 한 번 — 지난 접수 기록(log/날짜.log)에서 되살린다. 접수 줄엔 번호가 없지만 번호가 접수 시각(ms, 36진수)이라
   *   같은 솔루션에서 3초 안 가장 가까운 줄로 맞춘다.
   */
  function fillFromLogs(dir) {
    if (filled) return null;
    const adds = [], starts = [], direct = [];
    let files = []; try { files = fs.readdirSync(dir).filter((f) => /^\d{4}-\d\d-\d\d\.log$/.test(f)).sort(); } catch (_) { /* 새 설치 */ }
    for (const f of files) for (const l of fs.readFileSync(path.join(dir, f), 'utf8').split('\n')) {
      if (!/"action":"(queue-add|queue-auto-start|start)"/.test(l)) continue;
      let o; try { o = JSON.parse(l); } catch (_) { continue; }
      if (o.action === 'queue-add' && o.task) adds.push({ t: Date.parse(o.at), o });
      else if (o.action === 'queue-auto-start' && o.ok && o.id && o.qid && !o.gate) starts.push({ qid: o.qid, room: o.id, project: o.project, name: o.name, at: o.at });
      else if (o.action === 'start' && o.ok && o.id && o.task) (o.fromQueue ? starts : direct).push({ qid: o.fromQueue, room: o.id, project: o.project, name: o.name, task: o.task, at: o.at });
    }
    const out = [], hit = new Set();
    for (const s of starts) {
      const t = parseInt(s.qid, 36); let b = null;
      for (const a of adds) { const d = a.t - t; if (d >= 0 && d < 3000 && a.o.project === s.project && (!b || d < b.d)) b = { a, d }; }
      if (b) hit.add(b.a);
      const task = b ? b.a.o.task : s.task;
      if (!task || rooms.has(s.room)) continue;
      if (!items.has(s.qid)) out.push({ k: 'q', qid: s.qid, project: s.project, task, title: s.name, at: b ? b.a.o.at : s.at, old: true });
      out.push({ k: 'r', room: s.room, qids: [s.qid], project: s.project, at: s.at, old: true });
    }
    for (const s of direct) if (!rooms.has(s.room)) out.push({ k: 'r', room: s.room, qids: [], task: s.task, project: s.project, at: s.at, old: true });
    // 방을 못 찾은 접수 — 지금 대기 중인 것(이미 쌓임)은 빼고 글만 남긴다
    for (const a of adds) if (!hit.has(a) && ![...items.values()].some((x) => x.project === a.o.project && x.task === a.o.task)) out.push({ k: 'q', qid: 'old' + a.t.toString(36), project: a.o.project, task: a.o.task, at: a.o.at, old: true });
    put(out.concat([{ k: 'filled', at: new Date().toISOString() }]));
    return { items: out.filter((o) => o.k === 'q').length, rooms: out.filter((o) => o.k === 'r').length };
  }
  /**
   * 대화 기록이 아직 있는 방의 처음 지시로 채움 — 원글 기록이 없는 방(터미널·상황판이 바로 연 방)과 묶음 방(접수 기록엔 첫 일만 이어짐).
   * list = [{ room, project, text, at }]
   */
  function fillFromPrompts(list) {
    const out = [], left = loose(new Set()).map((x) => ({ qid: x.qid, project: x.project, t: clean(x.task) })).filter((x) => x.t.length >= 10);
    for (const p of list) {
      if (!p.room || !String(p.text || '').trim()) continue;
      const inside = BATCH_RE.test(p.text) ? left.filter((x) => x.project === p.project && p.text.includes(x.t)).map((x) => x.qid) : [];
      const had = rooms.get(p.room);
      if (had && !inside.length) continue;
      out.push({ k: 'r', room: p.room, project: p.project, qids: ((had && had.qids) || []).concat(inside), task: inside.length ? undefined : p.text, at: p.at || new Date().toISOString() });
    }
    put(out);
    return out.length;
  }
  return { queue, start, of, fillFromPrompts, has: (room) => rooms.has(room), loose, fillFromLogs, size: () => ({ items: items.size, rooms: rooms.size }) };
}
module.exports = { open, clean, bare, NOTE_RE };
