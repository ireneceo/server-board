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
const YET_RE = /아직|\byet\b/i;
const YET_PLACE_RE = /(?:시험|테스트|개발|스테이징|검수)\s*(?:서버|사이트|환경)|서버(?:에|에는|엔)(?=\s)|\b(?:test|dev|staging)\s+(?:server|site)|\b(?:the|your) server\b/i;
const YET_NEG_RE = /(?:안|못)\s*(?:올라|올렸|올린|올림|들어갔|들어간|반영|적용|배포)|(?:올라가|올리|들어가|(?:반영|적용|배포)(?:하|되)?)지(?:는|도)?\s*(?:않(?!은|는\s)|못)|(?:반영|적용|배포)\s*(?:안\s*(?:됨|됐|했|함)|전(?:입니다|이에요|이고|이라|임|\s*[.)]?\s*$))|\bnot (?:yet )?(?:been )?(?:applied|deployed|live|uploaded)\b|\b(?:is|are|has|have)n['’]t (?:been )?(?:applied|deployed|live)\b/i;
const YET_OUT_RE = /운영|이번\s*배포|공개|GitHub|스토어|production|\bstore\b/i;
const YET_LINK_RE = /[—–-]\s{0,9}(?:⚠\uFE0F?\s*)?(?:시험\s*서버에?\s*)?(?:(?:반영(?:한|된)?|적용(?:된)?)\s*(?:뒤|후|되면)|after (?:it is )?(?:applied|deployed))/iu;   // 주소 뒤쪽만 잘라서 봄(yetLink) — 한 정규식으로 이으면 «http://a-» 가 되풀이된 줄에서 1.5초 멈춤 · 확인할 곳 — «반영 뒤 …가 보임» · «적용한 뒤» 는 쓰는 사람이 화면에서 적용하는 말이라 안 셈(방 7c3d20bf)
const YET_BARE_RE = /반영|적용|배포|고쳤|고친|바꿨|바꾼|수정|커밋|appl|deploy|fix|chang|updat|commit|push|merg|releas/i;   // 서버 이름이 없을 때 — «글 8편은 아직 올라가지 않습니다»·«요금제가 아직 올라가지 않았습니다» 는 코드 얘기가 아님
const YET_ONLY_RE = /^[\s>*_✅-]*(?:(?:단|다만|but|however),?\s+)?(?:(?:아직|yet)\s|(?:it(?:['’]s|\s+is(?:n['’]t)?|\s+has(?:n['’]t)?)|this\s+is(?:n['’]t)?|not)\s)/iu;   // «아직 안 올라갔습니다.»·«It is not live yet.» — 무엇이인지 안 쓴 한마디는 방금 한 일 얘기
const YET_CUT_RE = /(?<=[가-힣](?:고|며|지만|는데|은데))[\s,]+|[,;]\s*|\s+(?:and|but|while)\s+/i;
const yetLink = (raw) => { const i = raw.search(/https?:\/\/\S/i); return i >= 0 && YET_LINK_RE.test(raw.slice(i + 8)); };
/** 이 줄이 «아직 안 올라감» 인가 — 그 문장 · head = 첫 줄(둘째 줄일 때 같이 봄) */
function notYet(raw, n, head) {
  if (yetLink(raw) && !YET_OUT_RE.test(raw)) return raw;
  const top = n <= 2 ? (n === 2 ? head + '\n' : '') + raw : '', topOk = !!top && !YET_OUT_RE.test(top), bare = topOk && YET_BARE_RE.test(top);
  return raw.split(/(?<=[.!?。])\s+/).find((t) => {
    const s = t.replace(/«[^»]*»/g, ' '); if (!YET_RE.test(s) || !YET_NEG_RE.test(s)) return false;
    if (YET_OUT_RE.test(s)) return s.split(YET_CUT_RE).some((c) => YET_RE.test(c) && YET_NEG_RE.test(c) && YET_PLACE_RE.test(c) && !YET_OUT_RE.test(c));   // «시험 서버에는 아직 반영되지 않았고 운영은 다음 배포 때» — 운영 말이 없는 마디만
    return YET_PLACE_RE.test(s) || bare || (topOk && s.length < 60 && YET_ONLY_RE.test(s));
  });
}
// 바꿔 달라는 일인데 이 방이 솔루션 파일을 하나도 안 고쳤나(opt.noEdit) — 보고 글이 무엇이라 하든 그림·설명뿐
const CHANGE_RE = /바꿔|바꾸|변경|고쳐|고치|수정|추가해|넣어|만들어|없애|빼\s*줘|삭제|옮겨|줄여|키워|\b(?:change|fix|add|remove|make|move)\b/i;
const NOCHANGE_RE = /시안|제안|추천|조사|알아봐|찾아봐|방법|의견|확인|점검|검토|설계|계획|어떻게|왜|고치지\s*(?:말|않)|[?？]|mock-?up|propos|suggest|research|review|check|how\b|why\b/i;
const HANDED_RE = /대기열|다른\s*방|이미|안\s*고쳤|고칠\s*(?:것|곳)|queue|another session|already/i;
const PAST_RE = /했(?:습니다|어요|음|고|다)|돌렸|실행함|실행됨|넣었|올렸|이미|예전|이전에|되돌리|되돌릴|만약|문제가 (?:있|생기)|필요하면|원하면|원하시면|막히면|없이|already|roll ?back|undo|if (?:you|needed|it)|ran\b/i;

// 하지 말라고 적은 명령 · 지우거나 멈추는 명령 — 카드의 «붙여 넣을 명령» 으로 올리지 않는다
const NEVER_RE = /(?:실행|입력|붙여\s*넣|사용|쓰|넣|돌리)[^.\n]{0,12}(?:마세요|마십시오|말아|말\s*것|마라|금지|않습니다|않아요|안\s*됩니다|안\s*돼요|안\s*됨)|(?:do not|don['’]t|never|must not) (?:run|use|paste|execute)/i;
const RISKY_RE = /\brm\s+(?:-\S+\s+)*-\S*[rRf]|\b(?:mkfs|dd|shred|wipefs|shutdown|reboot|poweroff|userdel|fdisk|parted)\b|\b(?:drop|truncate)\s+(?:table|database)|\bsystemctl\s+(?:stop|disable|mask)\b|--force\b|reset\s+--hard/i;
//   두 벌로 돌려 씀 — 한 벌이 차면 지난 벌만 버림. 방이 1,300개라 «1,000개 넘으면 비우기» 로는 매번 전부 다시 계산했다
const MEMO_MAX = 4000;
let readMemo = new Map(), readOld = new Map();
function read(report) {
  const k = String(report || ''); let v = readMemo.get(k);
  if (!v) { v = readOld.get(k) || read0(k); if (readMemo.size >= MEMO_MAX) { readOld = readMemo; readMemo = new Map(); } readMemo.set(k, v); }
  return Object.assign({}, v, { cmds: v.cmds.slice() });
}
function read0(report) {
  const o = { cmds: [] }; let prev = '', head = '', code = false, past = false, n = 0;
  for (const long of String(report || '').split('\n')) {
    const raw = long.slice(0, 2000), never = NEVER_RE.test(raw); if (never) { o.never = true; if (code) past = true; }
    if (/^\s*```/.test(raw)) { if (!code) past = PAST_RE.test(prev) || NEVER_RE.test(prev); code = !code; continue; }
    const m = !code && raw.match(MARK_RE);
    if (m) { if (!o.mark) { o.markText = clip(m[1], 240); o.mark = DONE_RE.test(o.markText) ? 'ok' : o.markText.length >= 6 && WHEN_RE.test(o.markText) ? 'later' : 'empty'; } continue; }
    if (!code && raw.trim()) { n++; const y = !o.notyet && notYet(raw, n, head); if (n === 1) head = raw; if (y) o.notyet = clip(y.replace(/^[\s>*#✅-]+/u, ''), 200); }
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
/** ✅ 보고가 받아들여지는가 — null 이면 됨, 아니면 { why:'human'|'proposal'|'when'|'wait', cmds, line } · wait = 반영 대기(soft 는 되묻지 않음 · D36)
 *  opt.noDeploy 상황판에 배포 명령이 없는 솔루션(«다음 배포 때» 를 해 줄 곳이 없음) · opt.bundle 상황판이 «[묶음 대기]» 를 모으는 솔루션 · opt.deploy 운영 배포 스크립트 이름들(카드로 올리지 않는 명령)
 *  opt.task 처음 맡긴 말 · opt.cards 그 방이 올렸던 카드의 명령들 · opt.carded 이 차례에 카드를 올림 */
function check(report, opt) {
  const o = opt || {}; if (!/^\s*✅/u.test(String(report || ''))) return null;
  const r = read(report), waits = /^[\s>*_-]*\**\s*\[(?:묶음 대기|Waiting for bundle)\]/im.test(report);
  r.cmds = r.cmds.filter((c) => !(o.deploy || []).some((s) => c.includes(s)));
  if (r.mark === 'ok') return null;
  if (r.mark === 'empty') return { why: 'when', cmds: r.cmds, line: r.markText };
  if (r.mark === 'later') {
    if (r.cmds.length && !o.carded && !r.cmds.every((c) => (o.cards || []).some((x) => norm(x) === norm(c)))) return { why: 'human', cmds: r.cmds, line: r.ask || r.markText };
    return r.notyet || ((o.noDeploy || o.bundle) && !/운영|공개판|production/i.test(r.markText)) ? { why: 'wait', cmds: [], line: r.markText, later: r.markText, soft: true } : null;   // 넘긴 곳이 있으니 되묻지 않고 «반영 대기» 로만
  }
  const left = r.cmds.filter((c) => !(o.cards || []).some((x) => norm(x) === norm(c)));
  if ((left.length || (r.ask && !r.cmds.length)) && !o.carded) return { why: 'human', cmds: left, line: r.ask || left[0] };
  if (waits) return o.bundle ? { why: 'wait', cmds: [], line: '', waits: true, soft: true } : { why: 'when', cmds: [], line: '' };   // 모으는 곳이 없으면 그대로 사라짐
  if (r.notyet) return { why: 'wait', cmds: [], line: r.notyet, soft: !!o.carded };
  if (r.prop && String(o.task || '').trim() && !/^\s*\//.test(o.task) && !PROP_TASK_RE.test(String(o.task || ''))) return { why: 'proposal', cmds: [], line: r.prop };
  if (o.noEdit && CHANGE_RE.test(String(o.task || '')) && !NOCHANGE_RE.test(String(o.task || '').slice(0, 600)) && !HANDED_RE.test(report)) return { why: 'proposal', cmds: [], line: '' };
  if (r.later && o.noDeploy) return { why: 'when', cmds: [], line: r.later };
  if (o.bundle && o.edited && String(o.task || '').trim() && !NOCHANGE_RE.test(String(o.task || '').slice(0, 600)) && !o.carded && !(o.cards || []).length) return { why: 'wait', cmds: [], line: '', none: true };   // 사람이 묶음을 넣어야 반영되는 솔루션인데 카드도 «[묶음 대기]» 도 «[반영]» 도 없음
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
/** 화면이 바뀔 수 있는 고침을 마지막으로 한 때(ms · 없으면 0) — 기록 문서(.md)와 커밋만 한 것은 세지 않음 */
function lastEdit(jsonl, dir) {
  let at = 0;
  for (const l of String(jsonl || '').split('\n')) {
    if (!l.includes('"tool_use"')) continue;
    const files = [...l.matchAll(/"name":"(?:Edit|Write|NotebookEdit|MultiEdit)","input":\{[^}]{0,80}?"file_path":"([^"]+)"/g)].map((m) => m[1]);
    if (!files.some((f) => f.startsWith(dir) && !/\.md$/i.test(f)) && !/sed -i|write_text|writeFileSync|open\([^)\n]{0,200}['"]w/.test(l)) continue;
    let t = NaN; try { t = Date.parse(JSON.parse(l).timestamp); } catch (_) { /* 끊긴 줄 */ }
    if (t > at) at = t;
  }
  return at;
}
module.exports = { cardCmds, read, check, norm, edited, lastEdit };
