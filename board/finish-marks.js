'use strict';

const LINE_RE = /^[\s>*_-]*\**\s*\[(요청과 다름|요청과 다르게 함|Differs from request|남은 일|Left undone|단계\s*(\d{1,2})\s*\/\s*(\d{1,2})|Stage\s*(\d{1,2})\s*\/\s*(\d{1,2}))\]\**\s*[:：—-]?\s*(.*)$/i;
const IMPS = ['high', 'mid', 'low'];

function clip(s, n) { s = String(s || '').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }

/** 줄에 적힌 번호(대기 일 qid·방 8자리·카드) — 진짜 있는 번호인지는 server.js handedOf 가 봄
 */
const ID_RE = /(?<![0-9a-zA-Z])[0-9a-z]{8,24}(?![0-9a-zA-Z])/g;
const HANDED_RE = /(?:넘김|넘긴 곳|handed(?: over)? to)(.*)$/i;
function idsIn(t) {
  const s = String(t || ''), after = (s.match(HANDED_RE) || [])[1] || '';
  return [...new Set((s.match(ID_RE) || []).filter((x) => /[0-9]/.test(x)).concat(after.match(ID_RE) || []))].slice(0, 12);
}
/** 보고 글 → { diff, left, stage:{n,of,next} } (없는 것은 빠짐) · 줄 머리에 있을 때만(본문 속 인용은 안 셈) */
const MEMO_MAX = 4000;   // 두 벌로 돌려 씀(방 수보다 커야 함)
let marksMemo = new Map(), marksOld = new Map();
function parseMarks(report) {
  if (typeof report !== 'string' || !report) return {};
  let v = marksMemo.get(report);
  if (!v) { v = marksOld.get(report) || parseMarks0(report); if (marksMemo.size >= MEMO_MAX) { marksOld = marksMemo; marksMemo = new Map(); } marksMemo.set(report, v); }
  return Object.assign({}, v, v.leftIds ? { leftIds: v.leftIds.map((x) => x.slice()) } : {}, v.stage ? { stage: Object.assign({}, v.stage) } : {});
}
function parseMarks0(report) {
  const out = {};
  // 코드 묶음(```) 안은 예시일 수 있어 뺀다
  let inCode = false;
  for (const raw of report.split('\n')) {
    if (/^\s*```/.test(raw)) { inCode = !inCode; continue; }
    if (inCode) continue;
    const m = raw.match(LINE_RE); if (!m) continue;
    const tag = m[1], rest = clip(m[6], 220);
    if (/^(요청과 다|Differs)/i.test(tag)) { if (!out.diff) out.diff = clip(m[6], 320) || '-'; }
    else if (/^(남은 일|Left)/i.test(tag)) { if (!out.left) out.left = rest || '-'; (out.leftIds = out.leftIds || []).push(idsIn(m[6])); }
    else {
      const n = Number(m[2] || m[4]), of = Number(m[3] || m[5]);
      if (!(n >= 1 && of >= 1 && n <= of && of <= 20) || out.stage) continue;
      out.stage = { n, of, next: clip(rest.replace(/^(다음|Next)\s*[:：]\s*/i, ''), 220) || undefined };
    }
  }
  return out;
}

/** 다음 단계가 있어야 하는가 — 마지막 단계가 아니고 ✅ 로 끝남(⏸·❌·🕓 은 그 일이 먼저) */
function needsNext(marks, report) {
  return !!(marks && marks.stage && marks.stage.n < marks.stage.of && /^\s*✅/.test(String(report || '')));
}

/** 저절로(AI·묶음) 완료하면 안 되는 까닭 — 없으면 null. nextOk: 다음 단계 방·대기 일이 있음 */
function holdReason(marks, report, opt) {
  const o = opt || {};
  const first = String(report || '').split('\n').map((x) => x.trim()).filter(Boolean)[0] || '';
  if (/^[⏸🕓❌]/u.test(first)) return 'not-done';
  if (marks && marks.diff) return 'diff';
  if (marks && marks.left && !o.handed) return 'left';   // 다른 방·대기열·카드로 넘긴 것은 완료해도 됨 (D34)
  if (o.apply) return o.apply;   // 반영이 안 끝남 — apply.js (D31)
  if (needsNext(marks, report) && !o.nextOk) return 'no-next';
  if (o.split) return o.split;
  if (o.imp === 'high') return 'high';
  return null;
}
const HOLD_TEXT = {
  'not-done': ['끝난 보고가 아님(⏸·🕓·❌)', 'not a finished report (⏸/🕓/❌)'],
  diff: ['맡긴 것과 다르게 한 부분 있음', 'done differently from the request'],
  left: ['남은 일 있음', 'something left undone'],
  human: ['사람 할 일 남음 — 반영할 명령·단계가 있음', 'a step for a person is left — something to apply'],
  proposal: ['제안만 하고 아직 안 고침', 'only proposed — not changed yet'],
  wait: ['반영 대기 — 아직 서버에 안 올라감', 'waiting to be applied — not on the server yet'],
  when: ['반영을 누가 언제 하는지 안 적음', 'does not say who applies it and when'],
  'no-next': ['다음 단계 방이 아직 없음', 'next stage not started yet'],
  split: ['여러 일을 한 보고 — 일마다 나눠지지 않음', 'several tasks in one report — not split per task'],
  part: ['함께 맡은 일 중 안 끝난 것 있음', 'some of the tasks in this batch are not finished'],
  high: ['중요도 높음 — 직접 확인', 'high importance — check it yourself']
};

function normImp(v) { return IMPS.includes(v) ? v : undefined; }
function normChain(c) {
  if (!c || typeof c !== 'object') return undefined;
  const n = Number(c.stage || c.n), of = Number(c.of);
  if (!(n >= 1 && of >= 1 && n <= of && of <= 20)) return undefined;
  const from = /^[0-9a-f]{8}$/.test(String(c.from || '')) ? String(c.from) : undefined;
  return { n, of, from };
}

module.exports = { idsIn, parseMarks, needsNext, holdReason, HOLD_TEXT, normImp, normChain, IMPS };
