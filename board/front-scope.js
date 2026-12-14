'use strict';
// 디자이너(=프론트엔드 개발자) «바로 진행» 범위 — 훅(front-guard.js)·끝난 뒤 판정(review.js)·상황판(server.js)이 같은 규칙을 쓴다
const fs = require('fs');
const path = require('path');
const { globRe } = require('./review');

// 범위 목록에 들어 있어도 늘 빼는 것 — 로그인·권한·결제(라우트 가드 포함) · 의존성·빌드 설정 · 보호 영역 · DB 구조 (Fable 꼭 고칠 것 7)
const ALWAYS_DENY = [
  '**/*{auth,login,logout,signin,signup,session,password,permission,role,guard,middleware,payment,billing,invoice,refund,settle,price,checkout,subscription}*',
  '**/*{auth,login,permission,payment,billing,guard,middleware}*/**',
  '**/{package.json,package-lock.json,yarn.lock,pnpm-lock.yaml,npm-shrinkwrap.json,bun.lockb}',
  '**/*.config.{js,cjs,mjs,ts,mts,cts}', '**/tsconfig*', '**/.babelrc*', '**/.eslintrc*',
  '**/.env*', '**/.git/**', '**/.git', '**/.github/**', '**/*.sh', '**/.claude/**', '**/CLAUDE.md',
  '**/*{deploy,rollback}*', '**/ecosystem.config.*', '**/nginx*', '**/Dockerfile*', '**/*.{key,pem,p12}',
  '**/{migrations,migration,seeders,schema,schemas,models,entities}/**', '**/*.sql', '**/node_modules/**',
];
// 범위와 상관없이 Edit/Write 로 고쳐도 되는 것 — 작업기록(상황판·공용 규칙이 방에 쓰라고 하는 파일)
const ALWAYS_OK = ['session-state.md', '.claude/session-state.md'];
const denyRes = ALWAYS_DENY.map(globRe);

/** 진짜 경로 — 링크·«..» 를 풀어서(없는 파일이면 있는 위 폴더까지 풀고 나머지를 붙임) */
function realish(p) {
  let cur = path.resolve(p); const rest = [];
  for (let i = 0; i < 64; i++) {
    try { return path.join(fs.realpathSync(cur), ...rest.reverse()); } catch (_) { /* 없음 → 위로 */ }
    const up = path.dirname(cur); if (up === cur) break;
    rest.push(path.basename(cur)); cur = up;
  }
  return path.resolve(p);
}
/**
 * 이 파일을 바로 진행 방이 고쳐도 되나 — { ok, rel?, why? }
 * cfg = { dir(솔루션 폴더), paths([glob]) } · base = 상대 경로 기준 폴더
 */
function check(cfg, file, base) {
  if (!file || typeof file !== 'string') return { ok: false, why: 'no-path' };
  const dir = realish(cfg.dir).replace(/\/+$/, '');
  const abs = realish(path.isAbsolute(file) ? file : path.join(base || cfg.dir, file));
  if (!abs.startsWith(dir + '/')) return { ok: false, why: 'outside-project', abs };
  // 상황판 자신(코드·설정·상태·범위 설정)과 Claude 설정은 어느 솔루션 범위에 들어 있어도 늘 거절 — 방이 자기 권한을 못 고치게 (Fable 완료 검증 1)
  const boardDir = realish(__dirname), claudeDir = realish(path.join(process.env.HOME || '/nonexistent', '.claude'));
  if (abs === boardDir || abs.startsWith(boardDir + '/') || abs.startsWith(claudeDir + '/')) return { ok: false, why: 'always-deny', rel: abs };
  const rel = abs.slice(dir.length + 1);
  if (ALWAYS_OK.includes(rel)) return { ok: true, rel };
  if (denyRes.some((re) => re.test(rel))) return { ok: false, why: 'always-deny', rel };
  const res = (cfg.paths || []).map(globRe);
  if (!res.length || !res.some((re) => re.test(rel))) return { ok: false, why: 'not-in-front-paths', rel };
  return { ok: true, rel };
}

// ── Bash 허용 목록 (Fable 꼭 고칠 것 1) — 읽기 명령 + 정해 둔 빌드·검사 + 범위 안 경로만 든 git add/commit·rm·mv·cp. 나머지 거절
const READ_CMDS = new Set(['ls', 'cat', 'head', 'tail', 'grep', 'egrep', 'fgrep', 'rg', 'wc', 'sort', 'uniq', 'cut', 'tr', 'diff', 'stat', 'file', 'du', 'df', 'pwd', 'echo', 'printf', 'basename', 'dirname', 'realpath', 'readlink', 'date', 'which', 'true', 'false', 'test', '[', 'jq', 'column', 'nl', 'tree', 'awk', 'sed', 'find', 'cd', 'sleep', 'env']);
const GIT_READ = new Set(['status', 'diff', 'log', 'show', 'blame', 'grep', 'ls-files', 'rev-parse', 'shortlog', 'describe']);
const NPM_RUN_RE = /^(build|lint|test|typecheck|type-check|check|format:check|lint:check)([:-][\w-]+)*$/;
const words = (s) => (s.match(/'[^']*'|"(?:\\.|[^"\\])*"|\S+/g) || []).map((w) => w.replace(/^'(.*)'$/s, '$1').replace(/^"(.*)"$/s, '$1'));
const isBoardUrl = (u) => /^https?:\/\/(127\.0\.0\.1|localhost):8800(\/|$)/.test(u);

/** 명령 하나(«|·&&·;» 로 나눈 조각) — 통과면 null, 아니면 까닭 */
function segWhy(seg, cfg, cwd) {
  let w = words(seg.trim());
  while (w.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(w[0])) w.shift();   // 앞의 변수=값
  if (!w.length) return null;
  let c = w[0];
  if (c === 'timeout') { w = w.slice(1); while (w.length && /^(-|\d)/.test(w[0])) w.shift(); if (!w.length) return null; c = w[0]; }
  if (/(^|\/)mem-slot$/.test(c)) { const i = w.indexOf('--'); if (w[1] !== 'run' || i < 0) return 'mem-slot 은 «run 이름 MB -- 명령» 만'; return segWhy(w.slice(i + 1).join(' '), cfg, cwd); }
  const inScope = (p) => check(cfg, p, cwd).ok;
  if (READ_CMDS.has(c)) {
    // «읽기» 명령의 쓰기·실행 옵션 (Fable 완료 검증 2) — sed 는 줄 범위 보기(«10,20p»)와 바꿔 보기(s/…/…/ + g·p·I·숫자)만
    if (c === 'sed') {
      const args = w.slice(1); let scripts = [];
      for (let i = 0; i < args.length; i++) {
        const x = args[i];
        if (/^-[a-zA-Z]*[if]|^--(in-place|file)/.test(x)) return 'sed -i·-f 는 안 됨(파일 고치기는 Edit 도구로)';
        if (x === '-e' || x === '--expression') { scripts.push(args[++i] || ''); continue; }
        if (/^-/.test(x)) continue;
        if (!scripts.length) scripts.push(x);
      }
      const okScript = (sc) => sc.split(/[;\n]/).map((x) => x.trim()).filter(Boolean).every((x) => /^(\d+|\$|\/[^/]*\/)?(,(\d+|\$|\/[^/]*\/))?\s*[pd=]$/.test(x) || /^((\d+|\$|\/[^/]*\/)(,(\d+|\$|\/[^/]*\/))?)?\s*s(.)(?:(?!\5).)*\5(?:(?!\5).)*\5[gpI0-9]*$/.test(x));
      if (!scripts.every(okScript)) return 'sed 는 줄 보기(«10,20p»)·바꿔 보기(s/a/b/g)만 — w·e 등은 안 됨';
    }
    if (c === 'find' && w.some((x) => /^-(exec|execdir|ok|okdir|delete|fprint\w*|fls)$/.test(x))) return 'find -exec·-delete·-fprint 는 안 됨';
    if (c === 'awk' && (/[|>]|system|getline|@include|@load/.test(w.slice(1).join(' ')) || w.some((x) => /^-(i|f|-include|-file|-load|l|E)\b/.test(x)))) return 'awk 로 명령 실행·파일 쓰기·불러오기는 안 됨';
    if (c === 'sort' && w.some((x) => /^-[a-zA-Z]*o|^--output|^--compress-program/.test(x))) return 'sort -o(파일 쓰기)는 안 됨';
    if (c === 'uniq' && w.slice(1).filter((x) => !/^-/.test(x)).length > 1) return 'uniq 의 두 번째 인자(출력 파일)는 안 됨';
    if ((c === 'rg' || c === 'grep') && w.some((x) => /^--pre/.test(x))) return 'rg --pre(명령 실행)는 안 됨';
    if (c === 'tree' && w.some((x) => /^-o/.test(x))) return 'tree -o(파일 쓰기)는 안 됨';
    if (c === 'date' && w.some((x) => /^(-s|--set)/.test(x))) return 'date -s 는 안 됨';
    if (c === 'file' && w.some((x) => /^-[a-zA-Z]*C|^--compile/.test(x))) return 'file -C 는 안 됨';
    if (c === 'env' && w.length > 1 && !w.slice(1).every((x) => /^[A-Za-z_][A-Za-z0-9_]*=/.test(x))) return 'env 로 다른 명령 실행은 안 됨';
    return null;
  }
  if (c === 'git') {
    let i = 1; while (i < w.length && /^-/.test(w[i])) { if (w[i] === '-C' || w[i] === '-c') return 'git -C·-c 는 안 됨'; i++; }
    const sub = w[i], args = w.slice(i + 1);
    if (GIT_READ.has(sub)) return args.some((x) => /^--output|^-O|^--open-files-in-pager|^--ext-diff|^--textconv/.test(x)) ? 'git 의 --output·-O·외부 diff 는 안 됨' : null;
    if (sub === 'branch' && args.every((x) => /^(--show-current|-a|-v|-vv|--list|-r)$/.test(x))) return null;
    if (sub === 'add' || sub === 'rm') {
      const ps = args.filter((x) => !/^-/.test(x) && x !== '--');
      if (ps.some((p) => /[$~`*?[]/.test(p))) return 'git ' + sub + ' 경로에 $·~·* 는 안 됨 — 파일 경로를 그대로 적기';
      if (args.some((x) => /^(-A|--all|-u|--update|-f|--force|-r|\.)$/.test(x)) || !ps.length) return 'git ' + sub + ' 는 범위 안 파일 경로를 하나씩 적어서(-A·. 금지 — 다른 방 변경이 섞임)';
      const bad = ps.find((p) => !inScope(p)); if (bad) return 'git ' + sub + ' 범위 밖: ' + bad;
      if (sub === 'rm' && cfg.lock !== false) { const lk = ps.find((p) => require('./data-lock').lockKind(check(cfg, p, cwd).rel || p, cfg.free) !== 'free'); if (lk) return '데이터 잠금: 코드 파일 git rm 은 안 됨(' + lk + ')'; }
      return null;
    }
    if (sub === 'commit') {   // 정해 둔 옵션만 — 경로·-a·-i·-o·-n·--amend 는 다른 방의 미커밋 변경을 섞거나 검사를 건너뜀 (Fable 완료 검증 3)
      for (let j = 0; j < args.length; j++) {
        const x = args[j];
        if (x === '-m' || x === '--message') { j++; continue; }
        if (/^-m./.test(x) || /^--message=/.test(x) || /^(-q|--quiet|-s|--signoff|-v|--verbose)$/.test(x)) continue;
        return 'git commit 은 «git commit -m 메시지» 만(경로·-a·-i·-o·-n·--amend 안 됨) — 범위 안 파일을 git add 한 뒤 commit';
      }
      return null;
    }
    return 'git ' + (sub || '') + ' 는 바로 진행 방에서 안 됨(push·checkout·reset·stash·merge·rebase·clean·apply 등)';
  }
  if (c === 'node') return w.length === 3 && w[1] === '--check' ? null : 'node 는 «node --check 파일» 만';
  if (c === 'npm' || c === 'pnpm' || c === 'yarn') {
    if (w[1] === 'test' && w.length === 2) return null;
    // 이름 끝이 fix·write·deploy 등인 스크립트와 «--» 뒤 인자(출력 폴더 바꾸기 등)는 거절 (Fable 완료 검증 4)
    if (w[1] === 'run' && NPM_RUN_RE.test(w[2] || '') && !/(fix|write|deploy|release|publish|migrat|seed|format|prettier|clean|reset)/i.test(w[2]) && w.length === 3) return null;
    return c + ' 은 빌드·검사(run build·lint·test·typecheck·check)만 — 패키지 설치·다른 스크립트는 제안으로';
  }
  if (c === 'npx') {
    const t = w[1] || '', rest = w.slice(2);
    if (rest.some((x) => x === '--' || /^(--outDir|--out-dir|--outdir|-o|--output|--output-file|--emptyOutDir|--empty-out-dir|--outFile|--declarationDir|--tsBuildInfoFile|--build|-b|--config|-c|--rulesdir|--resolve-plugins-relative-to|--cache-location)\b/.test(x))) return 'npx 의 출력 위치·설정 바꾸기 옵션은 안 됨';
    if ((t === 'tsc' || t === 'vue-tsc') && rest.includes('--noEmit')) return null;
    if (t === 'eslint' && !rest.some((x) => /^--fix/.test(x))) return null;
    if (t === 'prettier' && rest.includes('--check') && !rest.some((x) => /^--write/.test(x))) return null;
    if (t === 'vite' && rest[0] === 'build' && rest.slice(1).every((x) => /^--mode(=|$)|^[a-z]+$/.test(x))) return null;
    return 'npx 는 tsc --noEmit·eslint(--fix 없이)·prettier --check·vite build 만';
  }
  if (c === 'curl') {
    if (w.some((x) => /^(-o|-O|--output|--remote-name|-T|--upload-file|-K|--config|-D|--dump-header|-c|--cookie-jar|--trace|--trace-ascii|--libcurl|--stderr|--output-dir|--etag-save|--hsts|--alt-svc)$/.test(x) || /^-[a-zA-Z]*[oOTDcK]/.test(x) && !/^--/.test(x))) return 'curl 로 파일 쓰기·올리기는 안 됨';
    const urls = w.filter((x) => /^https?:\/\//.test(x));
    // 상황판(질문·보고)은 쓰기도 됨 · 그 밖은 읽기(GET)만 — 개발 백엔드 데이터 바꾸기는 남은 구멍(문서)이지만 명시적 쓰기는 막음
    if (urls.length && urls.every(isBoardUrl)) return null;
    if (w.some((x) => /^(-X|--request|-d|--data|--data-\w+|-F|--form|--json)$/.test(x) || /^-[a-zA-Z]*[dF]/.test(x) && !/^--/.test(x))) return 'curl 쓰기(POST·PUT·DELETE)는 상황판 주소만';
    return null;
  }
  if (c === 'rm' || c === 'mv' || c === 'cp') {
    const ps = w.slice(1).filter((x) => !/^-/.test(x));
    if (!ps.length) return c + ' 대상 없음';
    if (w.slice(1).some((x) => /^-[a-zA-Z]*[rRt]/.test(x) || /^--(recursive|target-directory)/.test(x))) return c + ' -r·-t(폴더 통째·대상 폴더)는 안 됨';
    if (ps.some((p) => /[$~`*?[]/.test(p))) return c + ' 경로에 $·~·* 는 안 됨 — 파일 경로를 그대로 적기';
    const need = c === 'cp' ? [ps[ps.length - 1]] : ps;
    const bad = need.find((p) => !inScope(p)); if (bad) return c + ' 범위 밖: ' + bad;
    // 데이터 잠금 — 코드 파일을 지우거나 옛 사본으로 덮는 되돌리기 (Fable 꼭 고칠 것 5)
    if (cfg.lock !== false) { const lk = (c === 'mv' ? ps : need).find((p) => require('./data-lock').lockKind(check(cfg, p, cwd).rel || p, cfg.free) !== 'free'); if (lk) return '데이터 잠금: 코드 파일 ' + c + ' 는 안 됨(' + lk + ') — 스타일·그림 파일만'; }
    return null;
  }
  return '«' + c + '» 명령은 바로 진행 방에서 안 됨 — 필요하면 그 부분을 제안으로 넘기세요';
}
/** Bash 명령 전체 — 통과면 null, 아니면 까닭 */
function bashWhy(cmd, cfg, cwd) {
  let s = String(cmd || '');
  // heredoc 본문은 자료(상황판 질문·보고 curl --data-binary @-) — 떼고 본다. 본문을 받는 명령이 curl 상황판이 아니면 아래에서 거절됨
  const docs = []; s = s.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?\n\s*\2\s*(\n|$)/g, (m, q) => { docs.push({ m, quoted: !!q }); return m.slice(0, m.indexOf('\n')) + '\n'; });
  for (const d of docs) if (!d.quoted) { const body = d.m.replace(/\$\(basename "?\$CLAUDE_JOB_DIR"?\)/g, ''); if (/`|\$\(/.test(body)) return 'heredoc 본문의 $(…)·`…` 는 안 됨'; }
  // 따옴표 안 글자(정규식의 «|»·«;»·«>» 등)는 가르기·쓰기 검사에서 빼고 본다 — 조각마다 되돌림
  const qs = []; s = s.replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, (m) => { if (m[0] === '"' && /`|\$\(/.test(m)) { qs.push(m); return '\u0001' + (qs.length - 1) + '\u0001'; } qs.push(m); return '\u0002' + (qs.length - 1) + '\u0002'; });
  const back = (t) => t.replace(/[\u0001\u0002](\d+)[\u0001\u0002]/g, (_, i) => qs[+i]);
  { const raw = back(s.replace(/\u0002\d+\u0002/g, 'Q')); if (/`/.test(raw)) return '명령 안의 `…` 는 안 됨'; }
  const subs = back(s.replace(/\u0002\d+\u0002/g, 'Q')).match(/\$\(([^()]*)\)/g) || [];
  if (subs.some((x) => !/^\$\(basename "?\$CLAUDE_JOB_DIR"?\)$/.test(x)) || /\$\(\(/.test(s)) return '명령 안의 $(…) 는 안 됨($(basename "$CLAUDE_JOB_DIR") 만)';
  if (/<\(|>\(/.test(s)) return '<( ) >( ) 는 안 됨';
  for (const m of s.matchAll(/(\d*)(>>?|>\|)\s*(&?\S+)/g)) {
    if (/^&[12]$/.test(m[3]) || m[3] === '/dev/null') continue;
    return '«>» 로 파일 쓰기는 안 됨 — 파일은 Edit·Write 도구로(범위 검사를 받음)';
  }
  if (/<<</.test(s)) return '<<< 는 안 됨';
  let cur = cwd;
  const masked = s.replace(/\d*>&\d|\d*>\s*\/dev\/null/g, ' ');
  if (/(^|[^&])&(?!&)/.test(masked)) return '«명령 &»(뒤로 돌리기)는 안 됨';
  for (const seg0 of masked.split(/\n|&&|\|\||;|\||&/)) {
    const t = back(seg0).trim(); if (!t || /^#/.test(t)) continue;
    const w = words(t);
    if (/^<<-?/.test(w[w.length - 1] || '') || w.some((x) => /^<<-?/.test(x))) { const head = t.replace(/<<-?\s*\S+.*$/, ''); const hw = words(head); if (hw[0] !== 'curl' || !hw.some(isBoardUrl)) return 'heredoc 은 상황판 curl 에만'; continue; }
    if (w[0] === 'cd') { const d = (w[1] || '').replace(/^~(?=\/|$)/, process.env.HOME || '~'); if (d) cur = path.resolve(cur, d); continue; }
    const why = segWhy(t, cfg, cur); if (why) return why;
  }
  return null;
}

/** 잠금만 붙은 방('off'·승인된 'on' 디자이너 방) — 도구·Bash 는 그대로, 화면 파일·프론트엔드 경로 안 고치기만 데이터 잠금 (15절)
 *  Bash 로 파일을 바꾸는 길은 막지 않음(이 방들엔 Bash 허용 목록이 없음) — «줄였다» 이지 «막았다» 가 아님 */
function lockOnlyCheck(cfg, name, inp, cwd) {
  if (!/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return { ok: true };
  const f = inp.file_path || inp.notebook_path;
  if (!f || typeof f !== 'string') return { ok: false, why: 'no-path' };
  const dir = realish(cfg.dir).replace(/\/+$/, ''), abs = realish(path.isAbsolute(f) ? f : path.join(cwd || cfg.dir, f));
  if (!abs.startsWith(dir + '/')) return { ok: true, path: f };   // 솔루션 밖(방 메모 등)
  const rel = abs.slice(dir.length + 1), dl = require('./data-lock');
  if (/(^|\/)\.git\//.test(rel) || !dl.lockApplies(rel, cfg)) return { ok: true, path: rel };
  if (name === 'NotebookEdit') return { ok: false, path: rel, why: '데이터 잠금: 화면 파일은 Edit·Write 로' };
  const why = dl.lockWhy(name, inp, abs, rel, cfg.free);
  return why ? { ok: false, path: rel, why } : { ok: true, path: rel };
}

// ── 도구 허용 목록 (Fable 꼭 고칠 것 2) — 모르는 도구는 거절
const TOOLS_READ = new Set(['Read', 'Grep', 'Glob', 'LS', 'WebFetch', 'WebSearch', 'TodoWrite', 'TaskCreate', 'TaskUpdate', 'TaskList', 'TaskGet', 'TaskOutput', 'ToolSearch', 'AskUserQuestion', 'Skill', 'EnterPlanMode', 'ExitPlanMode', 'SubagentHandback', 'BashOutput', 'KillShell', 'KillBash']);
/** 도구 호출 하나 — { ok, why?, path? } */
function toolCheck(cfg, name, input, cwd) {
  const inp = input && typeof input === 'object' ? input : {};
  if (cfg.mode === 'lock') return lockOnlyCheck(cfg, name, inp, cwd);
  if (TOOLS_READ.has(name)) return { ok: true };
  if (name === 'Agent' || name === 'Task') return inp.isolation ? { ok: false, why: '하위 에이전트 격리(worktree·remote)는 안 됨' } : { ok: true };
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) {
    const f = inp.file_path || inp.notebook_path;
    const job = process.env.CLAUDE_JOB_DIR;   // 이 방 자신의 임시 폴더(작업 메모) — 솔루션 코드가 아님
    if (f && job && /\/\.claude\/jobs\/[0-9a-f]{8}$/.test(job) && realish(f).startsWith(realish(job) + '/tmp/')) return { ok: true, path: f };
    const r = check(cfg, f, cwd);
    if (!r.ok) return { ok: false, path: r.rel || f, why: r.why === 'always-deny' ? '늘 빼는 파일(로그인·권한·결제·빌드 설정·DB 구조 등)' : r.why === 'outside-project' ? '솔루션 폴더 밖' : '프론트엔드 경로 목록 밖' };
    if (cfg.lock !== false && name !== 'NotebookEdit') { const why = require('./data-lock').lockWhy(name, inp, realish(path.isAbsolute(f) ? f : path.join(cwd || cfg.dir, f)), r.rel, cfg.free); if (why) return { ok: false, path: r.rel, why }; }
    return { ok: true, path: r.rel };
  }
  if (name === 'Bash') { const why = bashWhy(inp.command, cfg, cwd); return why ? { ok: false, why, path: String(inp.command || '').slice(0, 200) } : { ok: true }; }
  return { ok: false, why: '«' + name + '» 도구는 바로 진행 방에서 안 됨' };
}

module.exports = { ALWAYS_DENY, ALWAYS_OK, check, bashWhy, toolCheck, realish };
