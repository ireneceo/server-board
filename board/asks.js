'use strict';

const one = (s, n) => { s = String(s || '').replace(/[*`]/g, '').replace(/\s+/g, ' ').trim(); return n && s.length > n ? s.slice(0, n - 1) + '…' : s; };
const key = (s) => String(s || '').toLowerCase().replace(/[^0-9a-z가-힣]/g, '');
/** 굵은 질문(**…?**) */
const boldQs = (t) => [...String(t || '').matchAll(/\*\*([^*\n]{4,300}?[?？])\s*\*\*/g)].map((m) => m[1].trim());

// ── 1. 버튼 ──
const REC_RE = /\((권고|추천|권장|recommended)\)|\[(권고|추천)\]/i;
const KEEP_OPT_RE = /안\s*함|안\s*하기|하지\s*않|그대로|유지|놔\s*두|keep|leave|do nothing|no change|skip/i;
/** 방이 적은 options — 글자열이거나 { label, send, rec } */
function normOptions(v) {
  return (Array.isArray(v) ? v : []).slice(0, 6).map((o) => {
    if (o && typeof o === 'object') return { label: one(String(o.label || o.send || '').replace(REC_RE, ''), 80), send: String(o.send || '').trim().slice(0, 600) || undefined, rec: o.rec === true || REC_RE.test(String(o.label || '')) || undefined };
    const s = String(o == null ? '' : o).trim(); return { label: one(s.replace(REC_RE, ''), 80), send: s.length > 80 ? s.slice(0, 600) : undefined, rec: REC_RE.test(s) || undefined };
  }).filter((o) => o.label);
}
const MARK_RE = /^[\s>|*_•·-]*(?:(\d)\s*안|([A-Fa-f])\s*안|(?:Option|Plan)\s+(?:(\d)|([A-F])))(?=[\s.:)：—–\-*(|]|$)/i;
/** 본문에 적힌 선택지 줄 — 줄 머리의 1안/2안 · A안/B안 · Option 1/A 만(«1. 2. 3.» 은 할 순서일 수 있어 안 읽음) · 한 덩어리·한 벌·차례대로일 때만 */
function optionLines(text) {
  const out = []; let code = false, gap = 0;
  for (const raw of String(text || '').split('\n')) {
    if (/^\s*```/.test(raw)) { code = !code; continue; }
    if (code) continue;
    const m = raw.match(MARK_RE);
    if (!m) { if (raw.trim() && !/^[\s|:-]+$/.test(raw) && ++gap > 3 && out.length === 1) out.length = 0; continue; }
    if (out.length && gap > 3) return [];   // 멀리 떨어진 두 곳 — 한 선택 묶음이 아님
    gap = 0;
    const num = m[1] || m[3], n = num ? Number(num) : (m[2] || m[4]).toUpperCase().charCodeAt(0) - 64;
    const cells = raw.trim().replace(/^\||\|$/g, '').split('|').map((x) => one(x)).filter(Boolean);
    const line = raw.trim().startsWith('|') ? (key(cells[0]).length <= 3 && cells[1] ? cells[0] + ' ' + cells[1] : cells[0]) : one(raw.replace(/^[\s>•·-]+/, ''));
    const head = line.replace(REC_RE, '').split(/\s[—–]\s|(?<=[^\s\d안]):\s|\.\s/)[0];
    out.push({ kind: num ? 'n' : 'a', n, label: one(head, 80), send: one(cells.length > 1 ? cells.join(' · ') : line, 400), rec: REC_RE.test(raw) || undefined });
  }
  if (out.length < 2 || out.length > 6 || out.some((o, i) => o.kind !== out[0].kind || o.n !== i + 1)) return [];
  return out.map(({ label, send, rec }) => ({ label, send, rec }));
}
const YES_KO = /(할까요|될까요|까요|해도 돼요|해도 되나요|괜찮을까요|돼요)\s*[?？]\s*$/, YES_EN = /^\s*(should|shall|do you want|would you like|may|can)\b.*\?\s*$/i;
const ASK_WHAT = /무엇|뭐|뭘|어느|어떤|어떻게|얼마|몇|언제|누구|어디|알려|적어|보내\s*주|골라|\b(which|what|how|when|who|where)\b/i;
const EITHER = /까요\s*[,，]|아니면|또는|혹은|\bor\b|\bvs\b/i;
const FLIP = /말까요|둘까요|유지|그대로|취소|아니면|또는|중단|멈출|\b(keep|leave|cancel|stop|not|or)\b/i;
const DANGER = /배포|운영|삭제|지울|지우|발송|보낼까|결제|환불|\b(deploy|production|prod|delete|remove|drop|send|pay|payment|refund|charge)\b/i;
const NOTHING = /^\s*(안\s*해도|할 것 없음|하지\s*않|그대로|안\s*함|skip|nothing|leave|keep|do not|don't)/i;
/**
 * 결정 카드의 버튼 — { q, danger, buttons:[{ id, label, send, rec, keep }] } · 버튼으로 정할 수 없는 질문이면 buttons:[]
 *  ask: { title, question, options, recommend, act, terminal } · cut: 글 가운데가 잘려 본문을 믿을 수 없음
 */
function ui(ask, opt) {
  const a = ask || {}, o = opt || {}, text = String(a.question || ''), qs = boldQs(text);
  const q = qs.length ? qs[qs.length - 1] : ((text.match(/([^.!。\n?？]{4,}[?？])\s*$/) || [])[1] || '').trim();
  const out = { q, danger: false, buttons: [] };
  let opts = normOptions(a.options);
  const work = !!a.act || !!(a.terminal && a.terminal.length);
  if (!opts.length && work) return out;   // 직접 할 행동·명령 — «✓ 했어요» 쪽(D23)
  if (!opts.length && !o.cut && qs.length === 1) opts = optionLines(text).map((x) => Object.assign(x, { read: true }));
  const rec = one(a.recommend || '', 400);
  if (opts.length) {
    if (rec && !opts.some((x) => x.rec)) {
      const rk = key(rec), hit = opts.filter((x) => { const k = key(x.label), m = key((x.label.match(MARK_RE) || [])[0]); return (k.length >= 4 && rk.includes(k)) || (m && rk.startsWith(m)); });
      if (hit.length === 1) hit[0].rec = true;
    }
    out.buttons = opts.map((x, i) => ({ id: 'o' + (i + 1), label: x.label, send: x.send, rec: x.rec, read: x.read }));
    if (rec && !opts.some((x) => x.rec)) out.buttons.unshift({ id: 'rec', label: '', send: rec, rec: true });
    if (!opts.some((x) => KEEP_OPT_RE.test(x.label))) out.buttons.push({ id: 'keep', keep: true });
  } else if (qs.length <= 1 && q && !ASK_WHAT.test(q)) {
    const yes = (YES_KO.test(q) || YES_EN.test(q)) && !EITHER.test(q);
    if (rec) out.buttons.push({ id: 'rec', label: '', send: rec, rec: true, skip: NOTHING.test(rec) || undefined });
    if (yes && (!rec || NOTHING.test(rec))) out.buttons.push({ id: 'yes' });
    if (out.buttons.length && !FLIP.test(q) && !(rec && NOTHING.test(rec))) out.buttons.push({ id: 'keep', keep: true });
  } else if (rec) out.buttons.push({ id: 'rec', label: '', send: rec, rec: true });
  // 되돌리기 어려운 질문 — 글로 쓰던 승인이 한 번 누르기가 되므로 주인만·한 번 더 확인
  //   질문·제목에 있으면 «하기» 쪽 전부, 선택지·권고 글에만 있으면 그 버튼만
  const base = DANGER.test(q + ' ' + String(a.title || ''));
  for (const b of out.buttons) if (!b.keep && (base || DANGER.test((b.label || '') + ' ' + (b.send || '')))) b.danger = true;
  out.danger = out.buttons.some((b) => b.danger);
  return out;
}

// ── 2. 답이 어느 질문 것인가 ──
const ID_RE = /(?:질문|question)\s+(ask[0-9a-z]{6,16})/gi;
const askIds = (text) => [...new Set([...String(text || '').matchAll(ID_RE)].map((m) => m[1]))];
/**
 * 방에 온 사람 말들로 이 질문이 풀렸나 — null | 'id'(번호로) | 'only'(그 방 질문이 이것 하나) | 'stale'(번호 없는 말 뒤 방이 차례를 끝냈는데 다시 안 올림)
 *  msgs: [{ text, at }] 질문을 올린 뒤의 사람 말 · others: 같은 방에 열린 다른 질문 수 · turn: { open, reportAt }
 */
function answeredBy(aid, msgs, others, turn) {
  let bare = null;
  for (const m of msgs || []) {
    const ids = askIds(m.text);
    if (ids.length) { if (ids.includes(aid)) return 'id'; continue; }
    bare = bare || m;
  }
  if (!bare) return null;
  if (!others) return 'only';
  return turn && !turn.open && turn.reportAt && turn.reportAt > Date.parse(bare.at) ? 'stale' : null;
}

// ── 3. 서버 창 명령의 줄(line) — 새 판이 옛 판을 대신함 ──
const isDate = (s) => (/^\d{4}$/.test(s) && Number(s.slice(0, 2)) >= 1 && Number(s.slice(0, 2)) <= 12 && Number(s.slice(2)) >= 1 && Number(s.slice(2)) <= 31) || /^(19|20)\d{2}$/.test(s) || /^(19|20)?\d{2}(0[1-9]|1[0-2])(0[1-9]|[12]\d|3[01])$/.test(s);
/** 명령에 든 묶음 번호 어림 — 파일 이름이 «숫자» 나 «낱말-숫자» 일 때만(날짜·판 번호 뺌) */
function guessLine(cmds) {
  for (const c of cmds || []) for (const m of String(c).matchAll(/(?:^|[\s/='"])([A-Za-z]+-)?(\d{1,6})\.(tar\.gz|tgz|tar|zip|bundle)(?=$|[\s'";|&])/g)) {
    if (isDate(m[2])) continue;
    const line = String(c).replace(/^\s*(?:[-*>]\s+|\d+[.)]\s+)*`?!?\s*/, '').replace(/`\s*$/, '').replace(new RegExp('(?<!\\d)' + m[2] + '(?!\\d)', 'g'), '#').replace(/\b[0-9a-f]{12,}\b/gi, '*').replace(/\s+/g, ' ').trim().slice(0, 200);
    return { line, seq: Number(m[2]) };
  }
  return null;
}
/** 이 카드의 줄 — sure: 접어도 되는 줄(방이 직접 적었거나 솔루션이 «번호가 커지면 앞 것을 포함» 이라고 정함) */
function lineOf(a, bundle, alias) {   // bundle: true/false 또는 (명령 모양) → 접을까(주인이 모양마다 정한 것) · alias: (명령 모양) → 방이 같은 모양에 적어 둔 줄 이름
  if (a.line && Number.isFinite(Number(a.seq)) && a.seq !== null && a.seq !== '') return { line: String(a.line), seq: Number(a.seq), sure: true };
  const g = guessLine(a.terminal);
  if (!g) return null;
  const on = !!(typeof bundle === 'function' ? bundle(g.line) : bundle);
  return { line: (on && alias && alias(g.line)) || g.line, seq: g.seq, sure: on, guess: true };
}
/**
 * 번호만 다른 같은 모양 명령이 여러 방에 열려 있는데 아무도 «새 번호가 앞 것을 대신하나» 를 정한 적이 없음 — 가장 새 카드에서 한 번 물음(그 전엔 아무것도 숨기지 않음)
 *  xs: [{ project, shape, seq, who(방), open(아직 안 정함), card }] → [{ project, shape, seqs, card }]
 */
function lineAsks(xs) {
  const g = {}, out = [];
  for (const x of xs) (g[x.project + '|' + x.shape] = g[x.project + '|' + x.shape] || []).push(x);
  for (const l of Object.values(g)) {
    const seqs = [...new Set(l.map((x) => x.seq))].sort((a, b) => a - b);
    if (seqs.length < 2 || new Set(l.map((x) => x.who)).size < 2 || !l.some((x) => x.open)) continue;
    out.push({ project: l[0].project, shape: l[0].shape, seqs, card: l.find((x) => x.seq === seqs[seqs.length - 1]).card });
  }
  return out;
}
/**
 * 같은 줄의 옛 판을 새 판 아래로 접기 — 카드 목록에서 매번 새로 셈(새 카드가 사라지면 옛 카드가 저절로 다시 보임)
 *  recs[project|line] = { seq, room, aid, state:'open'|'pending'(했어요 뒤 그 방이 확인하는 중)|'done' }
 *  돌려줌 { keep:[…], folded:[{ card, by:{seq,room,aid} }] } — keep 의 새 판엔 older 가 붙음
 */
function foldLines(cards, recs) {
  const top = {}, k = (c) => c.project + '|' + c.ln.line;
  for (const c of cards) if (c.ln && c.ln.sure) { const t = top[k(c)]; if (!t || c.ln.seq > t.ln.seq || (c.ln.seq === t.ln.seq && String(c.createdAt || '') > String(t.createdAt || ''))) top[k(c)] = c; }
  const keep = [], folded = [];
  for (const c of cards) {
    if (!c.ln || !c.ln.sure) { keep.push(c); continue; }
    const t = top[k(c)], r = (recs || {})[k(c)];
    if (r && r.state === 'pending' && r.seq > c.ln.seq && r.seq >= t.ln.seq) { folded.push({ card: c, by: { seq: r.seq, room: r.room, aid: r.aid } }); continue; }
    if (c !== t) { folded.push({ card: c, by: { seq: t.ln.seq, room: t.room, aid: t.aid } }); (t.older = t.older || []).push({ aid: c.aid, room: c.room, roomName: c.roomName, seq: c.ln.seq, title: c.title }); continue; }
    keep.push(c);
  }
  return { keep, folded };
}
/** 새로 올리는 카드를 받을까 — null | { code, seq } · older: 다른 방의 더 새 판이 있음 · done: 더 새 판이 이미 들어감 · rejected: 거절된 번호 */
function lineRefuse(rec, o) {
  if (!rec) return null;
  const n = (rec.rejected || {})[o.seq] || 0;
  if (n >= 2 || (n === 1 && !o.retryWhy)) return { code: 'rejected', seq: o.seq, n };
  if (rec.state === 'done' && o.seq <= rec.seq) return { code: 'done', seq: rec.seq };
  if ((rec.state === 'open' || rec.state === 'pending') && o.seq < rec.seq && o.room !== rec.room) return { code: 'older', seq: rec.seq };
  return null;
}
const REJECT_DEF = /넣지\s*않았|반영(하지|되지)\s*않았|얹을\s*수\s*없|already\s+(applied|deployed|installed)\b[^\n]{0,40}\b(skip|abort|nothing|no changes?\b)|\b(rejected|refus(ed|ing)|not applied|out of date)\b/i;
function rejected(text, re) { if (re) { try { if (new RegExp(re, 'i').test(String(text || ''))) return true; } catch (_) { /* 잘못 적은 정규식 — 기본만 */ } } return REJECT_DEF.test(String(text || '')); }

/** 보고가 «406번이 들어갔다» 고 말하나 — 같은 줄에 그 번호와 «반영됐·들어갔·적용됐» · 아직/안 됨·앞으로 할 일은 아님 */
function saysIn(report, seq) {
  if (!/^\s*✅/u.test(String(report || '')) || !Number.isFinite(seq)) return false;
  const n = new RegExp('(?:^|[^\\d.:])' + seq + '(?!\\d|[.:]\\d|\\s*(?:개|줄|건|곳|명|files?\\b|lines?\\b))([^\\n]{0,40})'), yes = /(?:반영|적용)(?:됐|되었|돼\s*있|이?\s*끝났|\s*완료)|들어갔|들어가\s*있|들어간\s*(?:것|걸)\S{0,2}\s*(?:읽기로\s*)?확인(?!\s*(?:할|해|하려|하면|전))|\b(?:is|was|now) (?:in|applied|live)\b/i;
  const no = /아직|않|못|전입니다|뒤에|나면|으면|예정|확인\s*필요|는지|[?？]|\bnot\b|n['’]t\b|\b(?:once|after|when|if|until|will|to be)\b/i;
  // 번호와 «반영됐» 이 같은 문장에, 번호 뒤 40자 안에 · 그 사이에 다른 번호가 없어야
  return String(report).split('\n').some((l) => l.slice(0, 1000).split(/[.!。;·](?=\s|$)|(?<=[?？])/).some((t) => { const m = t.match(n), y = m && m[1].match(yes); return !!y && !/\d{3,}/.test(m[1].slice(0, y.index)) && !no.test(t) && !rejected(t); }));
}

const OUT = /(?<![가-힣])(?:안|못)\s*(?:넣|올리|올렸|올림|들어|반영|적용)(?!\S*도\s)|(?:넣|올리|들어가|반영하|반영되|적용하|적용되)지(?:는|도)?\s*(?:않(?!아도)|못|말)|(?:넣기|올리기|반영|적용|묶음|명령|번호?)\S{0,2}\s*(?:취소|보류|그만|건너)|(?:묶음|명령|번호|카드)\S{0,2}\s*닫|\bnot\s+(?:applied|deployed|installed|in\b)|\bwithout\s+(?:applying|deploying)|\b(?:cancell?ed|skipped)\b/i;
/** ✅ 보고가 «이 번호를 안 넣었다» 고 말하나 — 그 번호가 있는 문장, 또는 다른 번호가 없는 첫 줄 · 운영·공개판 이야기는 뺌 */
function saysOut(report, seq) {
  return String(report || '').split('\n').filter((l) => l.trim()).some((l, i) => l.slice(0, 1000).split(/[.!。;·](?=\s|$)|(?<=[?？])/).some((t) => {
    const m = t.match(OUT); if (!m || /운영|공개판|\bprod/i.test(t)) return false;
    const before = (t.slice(0, m.index + m[0].length).match(/\d{2,}/g) || []).pop(), any = (t.match(/\d{2,}/g) || []).pop();
    return before ? Number(before) === seq : any ? Number(any) === seq : i === 0;
  }));
}
// 사람 답 — «안 넣기로 했어» 의 «했어» 를 «했어요» 로 읽지 않게, 안 한다는 말을 먼저 덜어 냄
const NOT_DONE = /(?<![가-힣])(?:안|못)\s*(?:넣|올|하|할|해|했|돌|쓰)\S*(?:\s*(?:기로|거|것|게|걸)\S*)*(?:\s*(?:했|할|하)\S*)?|(?:넣|올리|하|돌리)지\S?\s*(?:않|말|마|못)\S*(?:\s*(?:했|할|하)\S*)?|(?:취소|그만|보류|건너)\S*(?:\s*(?:했|할|하)\S*)?|나중에|필요\s*없\S*|\b(?:don['’]?t|do not|did not|didn['’]?t|not|skip\w*|cancel\w*|later|never ?mind)\b[^.\n]*/gi;
const DID = /했어|했습니다|했음|했다|넣었|올렸|돌렸|완료|됐|되었|끝났|(?:^|\s)네(?:\s|[.,!]|$)|\b(?:done|ran|applied|deployed|finished|ok|success\w*)\b/i;
function wentIn(report, seq, says, re) {
  if (!/^\s*✅/u.test(String(report || ''))) return 'out';
  if (saysIn(report, seq)) return 'in';
  if (saysOut(report, seq)) return 'out';
  const ts = (says || []).map((s) => String(s || '')).filter((s) => s.trim());
  const no = ts.some((t) => rejected(t, re) || (t.length <= 200 && t.search(NOT_DONE) >= 0)), yes = ts.some((t) => !rejected(t, re) && DID.test(t.replace(NOT_DONE, ' ').replace(/기로\s*(?:했|할|하)\S*/g, ' ')));
  if (no) return yes ? 'ask' : 'out';
  if (yes) return 'in';
  const named = new RegExp('(?<!\\d)' + seq + '(?!\\d)[^\\n\\d?？]{0,20}(?:확인|완료|정상|성공|넣음|넣었|올렸|\\b(?:confirmed|done|verified)\\b)', 'i');
  return !ts.length && named.test(String(report)) ? 'in' : 'ask';
}

// ── 4. 묶음 만들기는 한 곳 ──
/** 보고의 «[묶음 대기] 무엇» 줄 */
function bundleWaits(report) {
  const out = []; let code = false;
  for (const raw of String(report || '').split('\n')) {
    if (/^\s*```/.test(raw)) { code = !code; continue; }
    const m = !code && raw.match(/^[\s>*_-]*\**\s*\[(?:묶음 대기|Waiting for bundle)\]\**\s*[:：—-]?\s*(.+)$/i);
    if (m) out.push(one(m[1], 200));
  }
  return out.slice(0, 10);
}

// ── 5. 묶음(여러 일) 보고 — 일마다 한 칸 ──
/** «### n. 제목» 칸으로 나눔 — [{ n, title, state:'done'|'ask'|'blocked'|'later'|'back'|'missing', head, text }] · 돌아온 배열.missing = 빠진 번호 */
function batchParts(report, tasks) {
  const ls = String(report || '').split('\n'), at = {}; let code = false;
  ls.forEach((l, i) => { if (/^\s*```/.test(l)) code = !code; const m = !code && l.match(/^\s*#{2,4}\s*\**\s*(\d{1,2})[.)]\s*(.*)$/); if (m && at[m[1]] === undefined) at[m[1]] = i; });
  const starts = Object.values(at).sort((a, b) => a - b);
  const out = (tasks || []).map((t, i) => {
    const n = i + 1, s = at[n]; if (s === undefined) return { n, qid: t.qid, title: t.title, state: 'missing', head: '', text: '' };
    const e = starts.find((x) => x > s) || ls.length, title = ls[s].replace(/^\s*#+\s*\**\s*\d+[.)]\s*/, ''), body = ls.slice(s + 1, e).join('\n').trim();
    const first = ((body.split('\n').find((x) => x.trim()) || '')).trim(), sig = (first + ' ' + title).match(/✅|⏸|❌|🕓|↩/u);
    return { n, qid: t.qid, title: t.title, state: !sig ? 'missing' : { '✅': 'done', '⏸': 'ask', '❌': 'blocked', '🕓': 'later', '↩': 'back' }[sig[0]], head: one(first, 240), text: body.slice(0, 4000) };
  });
  out.missing = out.filter((x) => x.state === 'missing').map((x) => x.n);
  return out;
}

// ── 6. 같은 화면을 다루는 두 일 ──
const TOPIC_STOP = new Set('공개판 내기 고침 고치 묶음 배포 검증 점검 시험 테스트 결과 완료 일 외 bundle deploy test check 화면 카드 버튼 수정 오류 추가 개선 변경 고치기 만들기 확인 문제 기능 정리 표시 작업 요청 이어서 답 안내 보기 목록 관리 설정 처리 적용 관련 같은 다시 에서 으로 하기 the and for fix add update page screen button card error change issue task make show list'.split(' '));
const TAIL = /(으로|에서|에게|까지|부터|이나|을|를|이|가|은|는|의|에|로|와|과|도|만)$/;
function topicWords(t, stop) {
  return new Set(String(t || '').toLowerCase().replace(/\[[^\]]*\]/g, ' ').split(/[^0-9a-z가-힣]+/).map((w) => (w.length > 2 ? w.replace(TAIL, '') : w)).filter((w) => w.length >= 2 && !/^\d+$/.test(w) && !TOPIC_STOP.has(w) && !(stop || []).includes(w)));
}
/** 제목이 말하는 화면 — «업무 화면», «orders page» */
function screens(t, stop) {
  return new Set([...String(t || '').toLowerCase().matchAll(/([0-9a-z가-힣]{2,})\s?(화면|페이지|screen|page)(?![a-z])/g)].filter((m) => !TOPIC_STOP.has(m[1]) && !stop.includes(m[1]) && !/^(이|그|저|첫|새|전체|모든|the|this|new|all|web)$/.test(m[1])).map((m) => m[1] + ' ' + m[2]));
}
/** 같은 화면 이름, 아니면 겹친 낱말(2개 이상·짧은 쪽 절반 이상) — 없으면 null */
function sameTopic(a, b, stop) {
  const st = (stop || []).map((x) => String(x || '').toLowerCase()), x = topicWords(a, st), y = topicWords(b, st), hit = [...x].filter((w) => y.has(w));
  const sb = screens(b, st), sc = [...screens(a, st)].filter((w) => sb.has(w)); if (sc.length) return sc;
  return hit.length >= 2 && hit.length >= 0.5 * Math.min(x.size, y.size) ? hit : null;
}

module.exports = { ui, normOptions, optionLines, boldQs, key, askIds, answeredBy, guessLine, lineOf, lineAsks, foldLines, lineRefuse, rejected, saysIn, saysOut, wentIn, bundleWaits, batchParts, sameTopic };
