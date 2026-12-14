'use strict';
// 디자이너 방 «데이터 잠금» — 화면 파일 안에서도 DB·API 와 이어진 항목(입력 칸·표 칸·목록)의 추가·삭제·순서·그룹,
const fs = require('fs');
const path = require('path');
const { globRe } = require('./review');

// 자유 — 스타일·그림·글꼴·문서 (서명 비교 안 함)
const FREE_EXT = /\.(css|scss|sass|less|styl|pcss|svg|png|jpe?g|gif|webp|avif|ico|bmp|woff2?|ttf|otf|eot|mp4|webm|mp3|md|txt)$/i;
const TS_EXT = /\.(tsx|jsx|ts|js|mjs|cjs|mts|cts)$/i;
// 감싸는 틀(투명) — 이 태그를 넣고 빼고 바꿔도 서명이 같음
const LAYOUT = new Set(['div', 'span', 'section', 'article', 'aside', 'header', 'footer', 'main', 'nav', 'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'strong', 'em', 'b', 'i', 'u', 's', 'small', 'mark', 'br', 'hr', 'img', 'picture', 'figure', 'figcaption', 'svg', 'path', 'g', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'defs', 'use', 'blockquote', 'pre', 'code', 'sup', 'sub', 'abbr', 'time', 'label', 'li', 'ul', 'ol', 'details', 'summary']);
// 데이터 칸이 되는 태그 — 열림/닫힘을 서명에 남김(그룹·순서 변경을 잡음)
// 그 밖의 소문자 태그와 대문자(컴포넌트) 태그도 열림/닫힘을 남김
const MASK_ATTR = /^(className|class|style|sx|css|tw|\$.*)$/;
// 꾸미기 속성 — 고정값(글·숫자)이면 넣고 빼고 바꿔도 됨. 그 밖 속성(mode·accept·step·required·data-field 등)은 고정값이어도 서명에 남김 (Fable 완료 검증 1·2)
const COSMETIC = /^(variant|tone|size|color|colour|theme|shade|intent|appearance|kind|shape|radius|rounded|elevation|shadow|weight|fontSize|fontWeight|align|justify|direction|gap|spacing|padding|margin|width|height|minWidth|maxWidth|minHeight|maxHeight|zIndex|opacity|icon|iconPosition|alt|role|tabIndex|data-testid|testID|aria-.*|d|fill|stroke|strokeWidth|stroke-width|strokeLinecap|strokeLinejoin|viewBox|xmlns|x|y|x1|x2|y1|y2|cx|cy|r|rx|ry|points|transform|fillRule|clipRule|fillOpacity|preserveAspectRatio)$/;
// 문구 속성 — 있고 없음은 서명에 남기고 내용은 T(문구 고치기는 됨)
const WORDING = /^(placeholder|title|label|helperText|helpText|description|tooltip|emptyText|emptyMessage|caption|subtitle|hint|message|okText|cancelText)$/;
const STYLED_TAGS = new Set(['css', 'keyframes', 'createGlobalStyle', 'injectGlobal', 'styled', 'tw']);

/** 이 파일을 읽을 typescript — 파일 위 폴더들의 node_modules 에서 (상황판엔 의존성이 없음) */
const tsCache = new Map();
function findTs(file) {
  let d = path.dirname(path.resolve(file));
  for (let i = 0; i < 40; i++) {
    if (tsCache.has(d)) return tsCache.get(d);
    const p = path.join(d, 'node_modules', 'typescript');
    if (fs.existsSync(path.join(p, 'package.json'))) {
      let ts = null; try { ts = require(p); } catch (_) { ts = null; }
      tsCache.set(d, ts); return ts;
    }
    const up = path.dirname(d); if (up === d) break; d = up;
  }
  return null;
}

/** styled.div`…` · styled(X)`…` · styled.div.attrs(…)`…` · css`…` — 꾸미기 템플릿인가 · 바탕 태그(styled.div → 'div', styled(X) → 'X') */
function styledBase(ts, tag) {
  let e = tag;
  for (let i = 0; i < 8 && e; i++) {
    if (ts.isIdentifier(e)) return STYLED_TAGS.has(e.text) ? (e.text === 'styled' || e.text === 'tw' ? '?' : '-') : null;
    if (ts.isPropertyAccessExpression(e)) {
      if (ts.isIdentifier(e.expression) && (e.expression.text === 'styled' || e.expression.text === 'tw')) return e.name.text;
      if (e.name.text === 'attrs' || e.name.text === 'withConfig') { e = e.expression; continue; }
      e = e.expression; continue;
    }
    if (ts.isCallExpression(e)) {
      if (ts.isIdentifier(e.expression) && e.expression.text === 'styled') { const a = e.arguments[0]; return a ? (ts.isStringLiteral(a) ? a.text : a.getText()) : '?'; }
      e = e.expression; continue;
    }
    return null;
  }
  return null;
}
const isStyledTemplate = (ts, n) => ts.isTaggedTemplateExpression(n) && styledBase(ts, n.tag) !== null;
/** t('키')·i18n.t·$t — 문구(글 T)로 봄 */
function isTextCall(ts, n) {
  if (!ts.isCallExpression(n)) return false;
  const e = n.expression;
  // t('키') · $t · i18n.t · i18next.t · this.$t 만 — db.t('users') 같은 남의 .t 는 아님 (Fable 완료 검증 3)
  const ok = ts.isIdentifier(e) ? (e.text === 't' || e.text === '$t')
    : ts.isPropertyAccessExpression(e) && (e.name.text === 't' || e.name.text === '$t') && (e.expression.kind === ts.SyntaxKind.ThisKeyword || ts.isIdentifier(e.expression) && /^(i18n|i18next|intl|translation)$/.test(e.expression.text));
  return ok && n.arguments.length >= 1 && n.arguments.length <= 2 && ts.isStringLiteralLike(n.arguments[0]);
}
const ASSET_IMPORT = /\.(css|scss|sass|less|styl|svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf)(\?.*)?$/i;

/** TS/JSX 파일 서명 — { sig } 또는 { err } */
function tsSignature(ts, file, text) {
  const kind = /\.tsx$/i.test(file) ? ts.ScriptKind.TSX : /\.jsx$/i.test(file) ? ts.ScriptKind.JSX : /\.(ts|mts|cts)$/i.test(file) ? ts.ScriptKind.TS : ts.ScriptKind.JSX;
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, kind);
  if ((sf.parseDiagnostics || []).length) return { err: '파일을 읽지 못함(문법 오류 ' + sf.parseDiagnostics.length + '건)' };
  // 이 파일에서 만든 styled 컴포넌트 — 이름 → 바탕 태그
  const local = new Map();
  const styleImports = new Set();
  const out = [];
  const K = ts.SyntaxKind;
  function tagName(t) { return t.getText(sf).replace(/\s+/g, ''); }
  // 태그가 투명(감싸는 틀)인가
  function transparent(name) {
    if (/^[a-z]/.test(name) && !name.includes('.') && !name.includes('-')) return LAYOUT.has(name);
    if (local.has(name)) { const b = local.get(name); return b === '-' || b === '?' || LAYOUT.has(b) || (local.has(b) && transparent(b)); }
    if (styleImports.has(name)) return true;
    return false;
  }
  function attrs(list, tr) {
    const transparentTag = !!tr;   // 지역 — 속성 값 안의 JSX 가 다시 attrs 를 불러도 바깥 판정이 바뀌지 않게
    for (const p of list.properties) {
      if (ts.isJsxSpreadAttribute(p)) { out.push('{...'); walk(p.expression); out.push('}'); continue; }
      const nm = p.name.getText(sf);
      if (MASK_ATTR.test(nm)) continue;                                        // 꾸미기 속성 — 넣고 빼고 바꿔도 됨
      const init = p.initializer, lit = init && (ts.isStringLiteral(init) || ts.isJsxExpression(init) && init.expression && (ts.isStringLiteral(init.expression) || ts.isNumericLiteral(init.expression) || ts.isNoSubstitutionTemplateLiteral(init.expression) || ts.isPrefixUnaryExpression(init.expression) && ts.isNumericLiteral(init.expression.operand)));
      if (COSMETIC.test(nm) && (!init || lit)) continue;                       // 꾸미기 고정값(variant="primary"·size={16})
      if (!init && transparentTag) continue;                                   // 감싸는 틀의 값 없는 속성
      out.push('@' + nm);
      if (!init) continue;                                                     // 값 없는 속성(required·readOnly·isMulti) — 있고 없음을 남김
      if (WORDING.test(nm) && lit) { out.push('T'); continue; }
      if (ts.isStringLiteral(init)) out.push(JSON.stringify(init.text));
      else walk(init);
    }
  }
  // styled 사슬의 .attrs(…)·.withConfig(…) 인자
  function styledAttrs(tag) {
    for (let e = tag, i = 0; e && i < 8; i++) {
      if (ts.isCallExpression(e)) {
        const c = e.expression;
        if (ts.isPropertyAccessExpression(c) && (c.name.text === 'attrs' || c.name.text === 'withConfig')) { out.push('.' + c.name.text + '('); e.arguments.forEach(walk); out.push(')'); }
        e = c; continue;
      }
      if (ts.isPropertyAccessExpression(e)) { e = e.expression; continue; }
      break;
    }
  }
  function walk(n) {
    if (!n) return;
    // 꾸미기 템플릿 — 내용·보간 모두 가림
    if (ts.isTaggedTemplateExpression(n) && isStyledTemplate(ts, n)) { out.push('STYLED'); styledAttrs(n.tag); return; }
    if (isTextCall(ts, n)) { out.push('T('); if (n.arguments[1]) walk(n.arguments[1]); out.push(')'); return; }   // 키는 문구 · 둘째 인자(값 계산)는 남김
    if (ts.isImportDeclaration(n)) {
      const spec = ts.isStringLiteral(n.moduleSpecifier) ? n.moduleSpecifier.text : '';
      if (ASSET_IMPORT.test(spec)) return;                                     // css·그림 가져오기는 자유
      if (/(^|[/.])styles?(\.|$)|\.styled?$/i.test(spec) && n.importClause) {
        const c = n.importClause; if (c.name) styleImports.add(c.name.text);
        if (c.namedBindings && ts.isNamedImports(c.namedBindings)) for (const e of c.namedBindings.elements) styleImports.add(e.name.text);
      }
    }
    if (ts.isVariableStatement(n)) {
      // const Wrap = styled.div`…` — 선언을 넣고 빼도 됨(Fable 꼭 고칠 것 1)
      const ds = n.declarationList.declarations;
      if (ds.length && ds.every((d) => d.initializer && isStyledTemplate(ts, d.initializer))) {
        // .attrs({ type, name }) 인자는 꾸미기가 아님 — 있으면 선언 이름과 함께 남김 (Fable 완료 검증 4)
        for (const d of ds) { const at = out.length; styledAttrs(d.initializer.tag); if (out.length > at) out.splice(at, 0, 'STYLEDDECL', d.name.getText(sf)); }
        return;
      }
    }
    if (ts.isJsxText(n)) { if (n.text.trim()) out.push('T'); return; }
    if (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n)) {
      const open = ts.isJsxElement(n) ? n.openingElement : n;
      const name = tagName(open.tagName), tr = transparent(name);
      if (!tr) out.push('<' + name);
      attrs(open.attributes, tr);
      if (!tr) out.push('>');
      if (ts.isJsxElement(n)) for (const c of n.children) walk(c);
      if (!tr) out.push('</' + name);
      return;
    }
    if (ts.isJsxFragment(n)) { for (const c of n.children) walk(c); return; }
    if (ts.isJsxExpression(n)) { if (n.expression) { out.push('{'); walk(n.expression); out.push('}'); } return; }
    // 그 밖 — 구문 종류 + 이름·값
    out.push(K[n.kind]);
    if (ts.isIdentifier(n) || ts.isPrivateIdentifier(n)) out.push(n.text);
    else if (ts.isStringLiteralLike(n) || ts.isNumericLiteral(n) || ts.isBigIntLiteral(n) || ts.isRegularExpressionLiteral(n) || n.kind === K.TemplateHead || n.kind === K.TemplateMiddle || n.kind === K.TemplateTail) out.push(JSON.stringify(n.text));
    else if (n.kind >= K.FirstToken && n.kind <= K.LastToken) { /* 키워드·기호 — 종류로 충분 */ }
    let any = false;
    ts.forEachChild(n, (c) => { any = true; walk(c); });
    if (!any && n.kind !== K.Identifier) { /* 잎 */ }
    out.push(')');
  }
  // 먼저 이 파일의 styled 선언을 모음(쓰는 곳이 선언보다 앞일 수 있음)
  (function collect(n) {
    if (ts.isVariableDeclaration(n) && n.initializer && ts.isIdentifier(n.name) && isStyledTemplate(ts, n.initializer)) local.set(n.name.text, styledBase(ts, n.initializer.tag));
    ts.forEachChild(n, collect);
  })(sf);
  for (const s of sf.statements) walk(s);
  return { sig: out.join(' ') };
}
// 고정 글이어도 데이터 열쇠가 되는 속성 — 이 값은 서명에 남김
const DATA_KEY = /^(name|dataIndex|dataKey|field|prop|accessorKey|accessor|key|id|htmlFor|for|type|value|defaultValue|to|href|path|valueKey|labelKey|sortKey|groupBy|column|source|model|v-model|formControlName|register)$/;

/** JSON — 열쇠 구조·순서와 글 아닌 값(번역 파일은 문구만 바꿀 수 있음) */
function jsonSignature(text) {
  let o; try { o = JSON.parse(text); } catch (_) { return { err: 'JSON 을 읽지 못함' }; }
  const out = [];
  (function w(v, p) {
    if (Array.isArray(v)) { out.push(p + '[' + v.length + ']'); v.forEach((x, i) => w(x, p + '[' + i + ']')); }
    else if (v && typeof v === 'object') { out.push(p + '{'); for (const k of Object.keys(v)) w(v[k], p + '.' + k); out.push(p + '}'); }
    else if (typeof v === 'string') out.push(p + '=T');
    else out.push(p + '=' + JSON.stringify(v));
  })(o, '');
  return { sig: out.join('\n') };
}
/** 그 밖 코드(vue·svelte·html 등) — 파서가 없으니 <style> 블록만 빼고 파일 전체 잠금(빈칸 무시) */
function plainSignature(text) {
  return { sig: String(text).replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<style/>').replace(/\s+/g, ' ').trim() };
}

/** 파일의 잠금 종류 — 'free'(자유) · 'ts' · 'json' · 'plain' */
function lockKind(file, free) {
  const rel = String(file);
  if ((free || []).map(globRe).some((re) => re.test(rel))) return 'free';
  if (FREE_EXT.test(rel)) return 'free';
  if (/\.d\.ts$/i.test(rel)) return 'plain';
  if (TS_EXT.test(rel)) return 'ts';
  if (/\.json5?$/i.test(rel)) return 'json';
  return 'plain';
}
/** 서명 — { sig } · { err } */
function signature(abs, text, kind) {
  if (kind === 'json') return jsonSignature(text);
  if (kind === 'plain') return plainSignature(text);
  const ts = findTs(abs);
  if (!ts) return { err: '이 솔루션에서 typescript 파서를 찾지 못함' };
  try { return tsSignature(ts, abs, text); } catch (e) { return { err: '파서 오류 ' + String(e && e.message).slice(0, 80) }; }
}

/** 도구 입력대로 고친 뒤 내용 — { before, after } · { err } (파일이 없으면 before = null) */
function simulate(name, inp, abs) {
  let before = null;
  try { before = fs.readFileSync(abs, 'utf8'); } catch (_) { before = null; }
  if (name === 'Write') return { before, after: String(inp.content == null ? '' : inp.content) };
  const edits = name === 'MultiEdit' ? (Array.isArray(inp.edits) ? inp.edits : []) : [inp];
  if (before === null) return { err: '없는 파일을 고침' };
  let cur = before;
  for (const e of edits) {
    const o = String(e.old_string == null ? '' : e.old_string), nw = String(e.new_string == null ? '' : e.new_string);
    if (!o) return { err: '빈 old_string' };
    const i = cur.indexOf(o); if (i < 0) return { err: '바꿀 글을 찾지 못함' };
    cur = e.replace_all ? cur.split(o).join(nw) : cur.slice(0, i) + nw + cur.slice(i + o.length);
  }
  return { before, after: cur };
}

/**
 * 이 고치기가 데이터 잠금에 걸리나 — 통과면 null, 아니면 까닭
 * name = Edit/Write/MultiEdit · abs = 진짜 경로 · free = 주인이 푼 경로(솔루션 기준 상대 glob) · rel = 솔루션 기준 상대 경로
 */
function lockWhy(name, inp, abs, rel, free) {
  const kind = lockKind(rel || abs, free);
  if (kind === 'free') return null;
  if (/(^|\/)(\.claude\/)?session-state\.md$/.test(rel || '')) return null;
  const s = simulate(name, inp || {}, abs);
  if (s.err) return '데이터 잠금: ' + s.err;
  if (s.before === null) return '데이터 잠금: 새 코드 파일은 만들 수 없음 — 새 컴포넌트·화면은 제안으로';
  const a = signature(abs, s.before, kind);
  if (a.err) return '데이터 잠금: ' + a.err;
  const b = signature(abs, s.after, kind);
  if (b.err) return '데이터 잠금: 고친 뒤 ' + b.err + ' — 한 번에 문법이 맞게(MultiEdit) 고치세요';
  if (a.sig === b.sig) return null;
  return '데이터 잠금: DB·API 와 이어진 항목(칸·열·목록)의 추가·삭제·순서·그룹이나 데이터 가공 코드가 바뀜 — 꾸미기(스타일·클래스·감싸는 틀·문구)만 바로 되고, 이 부분은 제안으로';
}

/** 한 방의 잠금이 이 파일에 걸리나(잠금만 붙은 방 — 'off'·승인된 'on' 디자이너 방) — 화면 파일이거나 프론트엔드 경로 안 */
const MARKUP_EXT = /\.(tsx|jsx|vue|svelte|html?)$/i;
function lockApplies(rel, cfg) {
  if (MARKUP_EXT.test(rel)) return true;
  return (cfg.paths || []).map(globRe).some((re) => re.test(rel));
}

module.exports = { lockWhy, lockKind, signature, simulate, lockApplies, findTs, FREE_EXT };
