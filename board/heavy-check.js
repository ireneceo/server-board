'use strict';
/**
 *  
 *        «방이 멈추거나 끝날 때 그 방이 띄운 검사 프로세스도 같이 정리해 줘»
 * 새로 시작하는 것은 bin/mem-slot-guard(실행 전 검사)·bin/mem-slot(자리표)이 막는다. 여기는 «이미 도는 것» — 무엇이 도는지, 누구 것인지, 정리할지.
 * 목록은 heavy-checks.list 하나(bin/deploy-busy 와 같은 파일·같은 규칙 — 시험이 둘을 대조).
 */
const fs = require('fs');
const path = require('path');

function rules(extra) {
  let lines = [];
  try { lines = fs.readFileSync(path.join(__dirname, 'heavy-checks.list'), 'utf8').split('\n'); } catch (_) { /* 없으면 아무것도 무거운 검사로 안 봄 */ }
  const yes = [], no = [];
  for (const l of lines.concat(extra || [])) {
    if (!String(l).trim() || l[0] === '#') continue;
    try { (l[0] === '!' ? no : yes).push(new RegExp(l[0] === '!' ? l.slice(1) : l)); } catch (_) { /* 틀린 줄은 건너뜀 */ }
  }
  return { yes, no };
}
/** 명령의 한 토막이라도 무거운 검사면 그 토막 · 아니면 null */
function match(text, extra) {
  const { yes, no } = rules(extra);
  for (const seg of String(text || '').split(/[;&|\n]+/)) if (yes.some((r) => r.test(seg)) && !no.some((r) => r.test(seg))) return seg.trim().slice(0, 160);
  return null;
}
/** 기다렸다 뭔가 하는 명령 — «until …; do sleep 5; done; 검사» · 자리표 줄 */
const LOOP_RE = /\b(until|while|for)\b[\s\S]*\bsleep\s+[\d.$]/;
const SHELL_RE = /^(\S*timeout\s+(-\S+\s+)*\S+\s+)?\S*\b(ba|z|da)?sh\s+(-\S+\s+)*-\w*c\b/;
const IDLE_RE = /^\S*\b(sleep|ps|pgrep|u?grep|sed|awk|tail|head|cat|cut|tr|sort|flock|tee)(\s|$)|\bdeploy-busy\b/;
const WAIT_RE = /\b(until|while|for)\b[\s\S]*\bsleep\s+[\d.$]|\bmem-slot\s+run\b|\bdeploy-busy\s+wait\b/;

/** 방이 띄운 명령을 «Bash 도구가 감싼 셸» 하나씩으로 묶음 — [{ root, all:[…], heavy, wait }] (procs = proc-peek sessionProcs 의 한 방 몫) */
function trees(procs, extra) {
  const by = new Map(procs.map((x) => [x.pid, x]));
  const rootOf = (x) => { let r = null; for (let y = x, n = 0; y && n < 50; y = by.get(y.ppid), n++) if (y.wrap) r = y; return r; };
  const out = new Map();
  for (const x of procs) { const r = rootOf(x); if (!r) continue; if (!out.has(r.pid)) out.set(r.pid, { root: r, all: [] }); out.get(r.pid).all.push(x); }
  return [...out.values()].map((t) => {
    const hits = t.all.map((x) => ({ pid: x.pid, hit: x.wrap || SHELL_RE.test(x.cmd) || WAIT_RE.test(x.cmd) ? null : match(x.cmd, extra) })).filter((x) => x.hit), run = hits.length ? hits[0].hit : null;   // 지금 실제로 도는 검사(감싼 셸·기다리는 껍데기는 아님)
    const text = t.all.map((x) => match(x.cmd, extra)).find(Boolean) || null;
    const idle = t.all.every((x) => x.wrap || SHELL_RE.test(x.cmd) || WAIT_RE.test(x.cmd) || IDLE_RE.test(x.cmd));   // 지금은 기다리기만 함
    // end = 방이 끝났으면 정리할 것 — 도는 검사 · 기다리기만 하는 검사나 반복. 빌드·개발 서버가 도는 묶음은 두고, 그 뒤 검사로 넘어가면 그때 잡힌다
    return Object.assign(t, { running: run, runPids: hits.map((x) => x.pid), heavy: run || text, wait: t.all.some((x) => WAIT_RE.test(x.cmd)), end: !!run || (idle && (!!text || LOOP_RE.test(t.root.cmd))) });
  });
}
/** 방이 정말 끝났나 — 끝난 방만 그 방 명령을 정리한다.
 *  꺼졌어도 «🕓 진행 중»·이어서 할 방은 다시 켜질 때 Claude Code 가 도는 명령을 도로 맡으므로(jobs/<방>/adopt.json) 건드리지 않는다. */
const GRACE_MS = 3 * 60 * 1000;
function roomOver(r, o) {   // o = { stopped, parked, now, ownerAlive, kept }
  if (!r) return !o.ownerAlive && (!o.kept || !!o.stopped);   // 삭제된 방 — 띄운 Claude 도 꺼졌을 때만 · kept = 대화가 남아 있어 이어서 할 수 있는 방
  if (r.kind && r.kind !== 'background') return false;
  if (r.turnOpen) return false;
  if (o.stopped || o.parked) return !r.alive;   // ■ 중지 · 배포가 멈춘 방(배포 뒤 새로 시킴)
  if (r.lastActivity > (r.lastReportAt || 0) + 60 * 1000) return false;   // ✅ 뒤에 새 차례를 시작했다 꺼짐 — 지난 보고로 판단하지 않음
  return /^\s*✅/.test(String(r.lastReport || '')) && o.now - (r.lastReportAt || o.now) > GRACE_MS;
}

/** 방 것이 아닌(cron·터미널·다른 계정) 도는 검사 — dir 폴더 안에서. skip = 이미 방 몫으로 센 pid */
function strays(dir, extra, skip, procDir) {
  const root = procDir || '/proc', out = [];
  let pids = []; try { pids = fs.readdirSync(root).filter((x) => /^\d+$/.test(x)); } catch (_) { return out; }
  for (const p of pids) {
    if (skip && skip.has(+p)) continue;
    let cmd; try { cmd = fs.readFileSync(path.join(root, p, 'cmdline'), 'utf8').replace(/\0/g, ' ').trim(); } catch (_) { continue; }
    if (!cmd || SHELL_RE.test(cmd) || WAIT_RE.test(cmd)) continue;   // 감싼 셸 글이 아니라 실제로 도는 것만
    const hit = match(cmd, extra); if (!hit) continue;
    let cwd = ''; try { cwd = fs.readlinkSync(path.join(root, p, 'cwd')); } catch (_) { /* 다른 계정 */ }
    if (cwd === dir || cwd.startsWith(dir + '/') || cmd.includes(dir + '/')) out.push({ pid: +p, cmd: hit });
  }
  return out;
}
/** 지금 도는 프로그램 — pid → { ppid, cmd } */
function procMap(procDir) {
  const root = procDir || '/proc', out = new Map();
  let pids = []; try { pids = fs.readdirSync(root).filter((x) => /^\d+$/.test(x)); } catch (_) { return out; }
  for (const p of pids) try {
    const s = fs.readFileSync(path.join(root, p, 'stat'), 'utf8');
    out.set(+p, { ppid: +s.slice(s.lastIndexOf(')') + 2).split(' ')[1], cmd: fs.readFileSync(path.join(root, p, 'cmdline'), 'utf8').replace(/\0/g, ' ').trim() });
  } catch (_) { /* 없어짐 */ }
  return out;
}
/** 배포가 뜨면 비켜 주는 검사인가 — 나나 조상이 «늦어도 되는 일» 목록에 맞고(자리표 mem-slot 과 같은 규칙), 실제로 자리표를 거쳐 돈다.
 *  자리표를 안 거치는 것(밤 검사가 직접 부르는 health-check)은 멈춰 줄 것이 없으므로 끝나길 기다린다. */
const SLOT_RE = /\bmem-slot\s+run\b/;
function yields(pid, low, pm) {
  let isLow = false, slot = false;
  for (let p = pid, n = 0; p > 1 && pm.has(p) && n < 40; p = pm.get(p).ppid, n++) { const c = pm.get(p).cmd; if (low.some((r) => r.test(c))) isLow = true; if (SLOT_RE.test(c)) slot = true; }
  if (!isLow || slot) return isLow;
  for (const [q, x] of pm) if (SLOT_RE.test(x.cmd)) for (let p = q, n = 0; p > 1 && pm.has(p) && n < 40; p = pm.get(p).ppid, n++) if (p === pid) return true;
  return false;
}
module.exports = { procMap, yields, match, trees, roomOver, strays, WAIT_RE, GRACE_MS };
