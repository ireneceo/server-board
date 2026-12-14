'use strict';
// 작은 가상 화면 — 터미널 프로그램(claude setup-token)이 그린 마지막 화면을 글로
function render(raw, cols = 400, rows = 200) {
  const s = String(raw || '');
  const scr = [];
  let r = 0, c = 0, saved = [0, 0];
  const line = (i) => { while (scr.length <= i) scr.push([]); return scr[i]; };
  const clampR = () => { if (r < 0) r = 0; if (r > rows * 50) r = rows * 50; };
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\x1b') {
      const n = s[i + 1];
      if (n === '[') {   // CSI
        let j = i + 2, p = '';
        while (j < s.length && /[0-9;?>=<!]/.test(s[j])) p += s[j++];
        const f = s[j] || ''; i = j;
        if (/[?>=<!]/.test(p)) continue;   // 화면 모드 바꾸기 등 — 칸과 무관
        const a = p.split(';').map((x) => (x === '' ? NaN : parseInt(x, 10)));
        const n1 = Number.isFinite(a[0]) ? a[0] : 1;
        switch (f) {
          case 'A': r -= n1; clampR(); break;
          case 'B': r += n1; break;
          case 'C': c += n1; break;
          case 'D': c = Math.max(0, c - n1); break;
          case 'E': r += n1; c = 0; break;
          case 'F': r -= n1; c = 0; clampR(); break;
          case 'G': c = Math.max(0, n1 - 1); break;
          case 'd': r = Math.max(0, n1 - 1); break;
          case 'H': case 'f': r = Math.max(0, (Number.isFinite(a[0]) ? a[0] : 1) - 1); c = Math.max(0, (Number.isFinite(a[1]) ? a[1] : 1) - 1); break;
          case 'K': {
            const m = Number.isFinite(a[0]) ? a[0] : 0, L = line(r);
            if (m === 0) L.length = Math.min(L.length, c);
            else if (m === 1) for (let k = 0; k <= c && k < L.length; k++) L[k] = ' ';
            else L.length = 0;
            break;
          }
          case 'J': {
            const m = Number.isFinite(a[0]) ? a[0] : 0;
            if (m === 2 || m === 3) { scr.length = 0; }
            else if (m === 0) { const L = line(r); L.length = Math.min(L.length, c); scr.length = Math.min(scr.length, r + 1); }
            break;
          }
          default: break;   // 색(m) 등
        }
        continue;
      }
      if (n === ']') {   // OSC … BEL 또는 ESC \
        let j = i + 2;
        while (j < s.length && s[j] !== '\x07' && !(s[j] === '\x1b' && s[j + 1] === '\\')) j++;
        i = s[j] === '\x07' ? j : j + 1;
        continue;
      }
      if (n === '7') { saved = [r, c]; i++; continue; }
      if (n === '8') { [r, c] = saved; i++; continue; }
      if (n === '(' || n === ')') { i += 2; continue; }
      i++; continue;
    }
    if (ch === '\r') { c = 0; continue; }
    if (ch === '\n') { r++; continue; }
    if (ch === '\b') { c = Math.max(0, c - 1); continue; }
    if (ch === '\t') { c = (Math.floor(c / 8) + 1) * 8; continue; }
    if (ch < ' ' || ch === '\x7f') continue;
    if (c >= cols) { c = 0; r++; }   // 줄 끝 — 다음 줄로 접힘
    const L = line(r);
    while (L.length < c) L.push(' ');
    L[c] = ch; c++;
  }
  return scr.map((L) => L.join('').replace(/\s+$/, ''));
}
const TOKEN_RE = /sk-[a]nt-oat[0-9]*-[A-Za-z0-9_-]{20,}/g;
/** 복사 신호(OSC 52 — 터미널 클립보드로 보내는 글)·링크(OSC 8) 안의 글 — Claude Code 는 열쇠를 화면엔 «****…끝6자» 로 가리고
 *  «c 로 복사» 때 이 신호로만 보낸다 */
function oscTexts(raw) {
  const out = [], re = /\x1b\](\d+);([^\x07\x1b]*)(?:\x07|\x1b\\)/g; let m;
  while ((m = re.exec(String(raw || '')))) {
    if (m[1] === '52') { const b = m[2].split(';').pop(); try { out.push(Buffer.from(b, 'base64').toString('utf8')); } catch (_) {} }
    else out.push(m[2]);
  }
  return out;
}
/** OSC 번호만(내용 없이) — 실패 기록용 */
function oscKinds(raw) { const k = {}; String(raw || '').replace(/\x1b\](\d+);/g, (_, n) => { k[n] = (k[n] || 0) + 1; return ''; }); return k; }
/** 화면이 열쇠를 가렸는지(«****…끝자리») */
function masked(raw, cols = 400) { return render(raw, cols).some((x) => /\*{12,}[A-Za-z0-9_-]{3,10}\b/.test(x)); }
/** 1년 열쇠 찾기 — ① 복사 신호·링크 안 ② 마지막 화면(접힌 줄은 이어 붙여) ③ 제어 문자 그대로인 흐름 */
function findToken(raw, cols = 400) {
  for (const t of oscTexts(raw).reverse()) { const m = (t.match(TOKEN_RE) || []).pop(); if (m) return m; }
  const viaScreen = findTokenScreen(raw, cols); if (viaScreen) return viaScreen;
  return (String(raw || '').match(TOKEN_RE) || []).pop() || null;
}
function findTokenScreen(raw, cols) {
  const lines = render(raw, cols);
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = (lines[i].match(TOKEN_RE) || []).pop();
    if (!m) continue;
    let tok = m;
    // 화면 폭에 닿아 접혔으면 다음 줄 앞의 열쇠 글자를 이어 붙임
    for (let k = i; lines[k] && lines[k].length >= cols && lines[k].endsWith(tok.slice(-1)) && lines[k + 1]; k++) {
      const more = (lines[k + 1].match(/^[A-Za-z0-9_-]+/) || [''])[0]; if (!more) break; tok += more;
    }
    return tok;
  }
  return null;
}
/** 마지막 화면의 뜻 있는 글 몇 줄 — 열쇠는 가림 (실패 때 기록·안내용) */
function screenTail(raw, n = 6, cols = 400) {
  return render(raw, cols).map((x) => x.trim()).filter((x) => x && !/^[.░▓█*\s]+$/.test(x)).slice(-n)
    .map((x) => x.replace(/sk-[a]nt-[A-Za-z0-9_-]+/g, '[열쇠]').slice(0, 200));
}
module.exports = { render, findToken, screenTail, masked, oscKinds, oscTexts };
