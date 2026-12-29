'use strict';

const clip = (s, n) => { s = String(s || '').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const MARK_RE = /^[\s>*_-]*\**\s*\[(?:반영|Apply|Applied)\]\**\s*[:：—-]?\s*(.*)$/i;
const DONE_RE = /^\**\s*(끝남|끝|됨|했음|완료|없음|필요\s*없음|해당\s*없음|done|applied|none|not needed|n\/a)(?=$|[\s:：—–\-·,.(*])/i;
const WHEN_RE = /\d|카드|묶음|배포|답|날|때|뒤|후에|card|bundle|deploy|after|when|once/i;
const CMD_RE = /^\s*(?:[-*>]\s+|\d+[.)]\s+)*`?\s*(?:[$#]\s+)?(!\s*(?=[\w./~])\S.*|(?:[A-Z_][A-Z0-9_]*=\S+\s+)*sudo\s+[-\w./].*)$/;
const INLINE_CMD_RE = /`((?:!\s*(?=[\w./~])|(?:[A-Z_][A-Z0-9_]*=\S+\s+)*sudo\s+)[^`]{3,})`/g;
// 사람에게 하는 부탁 — «서버 창에 … 붙여 넣어 주세요», «서버에서 반영하세요», «직접 실행해 주세요»
const ASK_RE = /(?:서버\s*창|터미널|서버에서|서버에|직접|명령(?:을|어를)?|아래)[^.\n]{0,60}(?:넣|실행|반영|적용|올려|올리)[^.\n]{0,8}(?:세요|주셔야|주시면|하시면|하셔야)|(?:서버에서|서버에|서버\s*창|명령)[^.\n]{0,40}(?:반영|적용)(?:하세요|하시면)|(?:반영|적용)(?:해\s*주세요|하세요|하시면\s*(?:됩니다|돼요|끝))|(?:paste|run) (?:this|the|it|these)\b[^.\n]{0,60}\b(?:in|on) (?:the|your) (?:server|terminal)|please (?:apply|deploy|run) (?:this|the|it|these)\b/i;
const PROP_RE = /(?:이렇게|이런\s*식으로|이대로|아래처럼|다음과\s*같이)\s*(?:바꾸|고치|변경하|만들)[가-힣]*면\s*(?:됩니다|돼요|되어요|돼(?![가-힣]))|아직\s*(?:화면|코드|파일|실제)?(?:은|는|을|를)?\s*(?:바꾸|고치|만들|반영하|변경하)지(?:는)?\s*않|(?:제안|시안|그림|예시\s*화면)만\s*(?:했|만들|드|보여|냈)|(?:have|has)(?: not|n't) (?:changed|implemented|applied) (?:it|the code|anything|any)|(?:only a|just a) (?:mockup|proposal)/i;
// 처음부터 제안·조사·그림을 달라는 일
const PROP_TASK_RE = /시안|제안|추천|조사|검토|알아봐|찾아봐|방법|어떻게|왜\s|의견|계획|설계|정리해|확인해|점검|고치지\s*(?:말|않)|mock-?up|proposal|suggest|research|review|investigate|how (?:to|can|do)|plan\b|design\b/i;
const LATER_RE = /반영[^.\n]{0,24}(?:나중|다음\s*배포|다음에|이후)|(?:production|applied?|deploy\w*)[^.\n]{0,30}(?:next deploy|later)/i;
const PROD_RE = /운영|production/i;
// 바꿔 달라는 일인데 이 방이 솔루션 파일을 하나도 안 고쳤나(opt.noEdit) — 보고 글이 무엇이라 하든 그림·설명뿐
const CHANGE_RE = /바꿔|바꾸|변경|고쳐|고치|수정|추가해|넣어|만들어|없애|빼\s*줘|삭제|옮겨|줄여|키워|\b(?:change|fix|add|remove|make|move)\b/i;
const NOCHANGE_RE = /시안|제안|추천|조사|알아봐|찾아봐|방법|의견|확인|점검|검토|설계|계획|어떻게|왜|고치지\s*(?:말|않)|[?？]|mock-?up|propos|suggest|research|review|check|how\b|why\b/i;
const HANDED_RE = /대기열|다른\s*방|이미|안\s*고쳤|고칠\s*(?:것|곳)|queue|another session|already/i;
const PAST_RE = /했(?:습니다|어요|음|고|다)|돌렸|실행함|실행됨|넣었|올렸|이미|예전|이전에|되돌리|되돌릴|만약|문제가 (?:있|생기)|필요하면|원하면|원하시면|막히면|없이|already|roll ?back|undo|if (?:you|needed|it)|ran\b/i;

// 하지 말라고 적은 명령 · 지우거나 멈추는 명령 — 카드의 «붙여 넣을 명령» 으로 올리지 않는다
const NEVER_RE = /(?:실행|입력|붙여\s*넣|사용|쓰|넣|돌리)[^.\n]{0,12}(?:마세요|마십시오|말아|말\s*것|마라|금지|않습니다|않아요|안\s*됩니다|안\s*돼요|안\s*됨)|(?:do not|don['’]t|never|must not) (?:run|use|paste|execute)/i;
const RISKY_RE = /\brm\s+(?:-\S+\s+)*-\S*[rRf]|\b(?:mkfs|dd|shred|wipefs|shutdown|reboot|poweroff|userdel|fdisk|parted)\b|\b(?:drop|truncate)\s+(?:table|database)|\bsystemctl\s+(?:stop|disable|mask)\b|--force\b|reset\s+--hard/i;
/** 보고에서 — { mark, markText, cmds, ask, prop } */
function read(report) {
  const o = { cmds: [] }; let prev = '', code = false, past = false;
  for (const long of String(report || '').split('\n')) {
    const raw = long.slice(0, 2000), never = NEVER_RE.test(raw); if (never) { o.never = true; if (code) past = true; }
    if (/^\s*```/.test(raw)) { if (!code) past = PAST_RE.test(prev) || NEVER_RE.test(prev); code = !code; continue; }
    const m = !code && raw.match(MARK_RE);
    if (m) { if (!o.mark) { o.markText = clip(m[1], 240); o.mark = DONE_RE.test(o.markText) ? 'ok' : o.markText.length >= 6 && WHEN_RE.test(o.markText) ? 'later' : 'empty'; } continue; }
    const c = raw.match(CMD_RE);
    if (c) { if (!(never || (code ? past : PAST_RE.test(raw.replace(c[1], '')) || PAST_RE.test(prev) || NEVER_RE.test(prev)))) o.cmds.push(c[1].replace(/`.*$/, '').trim()); }
    else if (!code) {
      if (!PAST_RE.test(raw) && !never) {   // «» 로 인용한 말은 부탁이 아님
        const a = ASK_RE.test(raw.replace(/«[^»]*»/g, ' ')); if (a && !o.ask) o.ask = clip(raw.replace(/^[\s>*#-]+/, ''), 200);
        if (a) for (const x of raw.matchAll(INLINE_CMD_RE)) o.cmds.push(x[1].trim());
      }
      if (!o.later && LATER_RE.test(raw)) o.later = clip(raw.replace(/^[\s>*#-]+/, ''), 200);
      if (!o.prop && !/범위\s*밖|out of scope/i.test(raw) && PROP_RE.test(raw) && !PROD_RE.test(raw)) o.prop = clip(raw.replace(/^[\s>*#-]+/, ''), 200);
    }
    if (raw.trim() && !code) prev = raw;
  }
  o.cmds = [...new Set(o.cmds)].slice(0, 4);
  return o;
}
const norm = (s) => String(s || '').replace(/^\s*!\s*/, '').replace(/\s+/g, ' ').trim();
/** ✅ 보고가 받아들여지는가 — null 이면 됨, 아니면 { why:'human'|'proposal'|'when', cmds, line }
 *  opt.noDeploy 상황판에 배포 명령이 없는 솔루션(«다음 배포 때» 를 해 줄 곳이 없음) · opt.bundle 상황판이 «[묶음 대기]» 를 모으는 솔루션 · opt.deploy 운영 배포 스크립트 이름들(카드로 올리지 않는 명령)
 *  opt.task 처음 맡긴 말 · opt.cards 그 방이 올렸던 카드의 명령들 · opt.carded 이 차례에 카드를 올림 */
function check(report, opt) {
  const o = opt || {}; if (!/^\s*✅/u.test(String(report || ''))) return null;
  const r = read(report), waits = /^[\s>*_-]*\**\s*\[(?:묶음 대기|Waiting for bundle)\]/im.test(report);
  r.cmds = r.cmds.filter((c) => !(o.deploy || []).some((s) => c.includes(s)));
  if (r.mark === 'ok') return null;
  if (r.mark === 'empty') return { why: 'when', cmds: r.cmds, line: r.markText };
  if (r.mark === 'later') return r.cmds.length && !o.carded && !r.cmds.every((c) => (o.cards || []).some((x) => norm(x) === norm(c))) ? { why: 'human', cmds: r.cmds, line: r.ask || r.markText } : null;
  const left = r.cmds.filter((c) => !(o.cards || []).some((x) => norm(x) === norm(c)));
  if ((left.length || (r.ask && !r.cmds.length)) && !o.carded) return { why: 'human', cmds: left, line: r.ask || left[0] };
  if (waits) return o.bundle ? null : { why: 'when', cmds: [], line: '' };   // 모으는 곳이 없으면 그대로 사라짐
  if (r.prop && String(o.task || '').trim() && !/^\s*\//.test(o.task) && !PROP_TASK_RE.test(String(o.task || ''))) return { why: 'proposal', cmds: [], line: r.prop };
  if (o.noEdit && CHANGE_RE.test(String(o.task || '')) && !NOCHANGE_RE.test(String(o.task || '').slice(0, 600)) && !HANDED_RE.test(report)) return { why: 'proposal', cmds: [], line: '' };
  if (r.later && o.noDeploy) return { why: 'when', cmds: [], line: r.later };
  return null;
}
/** 카드에 올려도 되는 명령만 — 보고에 «실행하지 마세요» 가 있거나 지우거나 멈추는 명령이면 비움(사람이 보고를 읽고 판단) */
function cardCmds(report, cmds) { return !(cmds || []).length || read(report).never || cmds.some((c) => RISKY_RE.test(c)) ? [] : cmds; }
/** 대화 기록 글에서 — 이 방이 솔루션 폴더의 파일을 고쳤나(고치는 도구 · 커밋 · 명령으로 쓰기) */
function edited(jsonl, dir) {
  const s = String(jsonl || '');
  for (const m of s.matchAll(/"name":"(?:Edit|Write|NotebookEdit|MultiEdit)","input":\{[^}]{0,80}?"file_path":"([^"]+)"/g)) if (m[1].startsWith(dir)) return true;
  return /git (?:-C \S+ )?commit|sed -i|write_text|writeFileSync|open\([^)\n]{0,200}['"]w/.test(s);
}
/** 이미 완료 목록으로 간 일이 정말 끝났었나 — { kind, why, left } 또는 null. handed: 다른 방·대기열이 맡았다고 적은 것은 뺌 */
function hidden(c, marks, needsNext, opt) {
  const rep = String(c.report || ''), first = clip(rep.split('\n').find((x) => x.trim()) || '', 180), handed = (t) => /대기열|다른\s*방|새\s*방|저절로|다음\s*배포|맡고\s*있|이미\s*(?:있는|올라가)[^\n]{0,40}카드|queue|another session|existing card/i.test(String(t || ''));
  if (/^\s*[⏸❌🕓]/u.test(rep)) return { kind: 'waiting', why: first };
  const x = check(rep, opt); if (x && x.why !== 'when') return { kind: x.why === 'proposal' ? 'proposal' : 'apply', why: x.line || first, left: x.cmds[0] };
  if (marks && marks.left && !handed(marks.left)) return { kind: 'partial', why: first, left: marks.left };
  if (needsNext && !handed(marks.stage && marks.stage.next)) return { kind: 'next', why: first, left: marks.stage.next };
  return null;
}
module.exports = { cardCmds, read, check, norm, edited, hidden };
