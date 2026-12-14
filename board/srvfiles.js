'use strict';
// ── 🔎 서버 파일 찾아 받기 ──
//   찾는 곳: 홈 폴더 + 등록된 솔루션 폴더(projects.json dir) — 그 밖(/etc·/root 등)은 안 봄
//   안 보이고 못 받는 것(찾기·받기 같은 검사 하나 — allowed()):
//     · 숨은 이름(«.» 으로 시작하는 폴더·파일 전부 — .ssh·.config·.claude·.git·.env·.bash_history …)
//     · 무거운 묶음 폴더(node_modules·vendor·__pycache__·venv)
//     · 비밀 파일(상황판 📥 와 같은 FILE_SECRET — 키·비밀번호·DB 덤프·상황판 설정/상태/기록)
//     · 백업 폴더(backup·backups — DB 전체가 든 사본은 💾 백업 칸의 «PC 로 받기» 길로만)
//   찾기: 이름·경로 낱말(띄어 쓰면 모두 들어간 것) · 링크는 따라가지 않음 · 한 번에 하나 · 시간·개수 한도
//   받기: 하나는 그대로, 여러 개는 zip 하나로(python3 zipfile — 이미 압축된 사진·영상·zip 은 다시 안 누름)
//   계정이 갈린 서버(ACCOUNT_SPLIT)에서는 상황판 계정이 읽을 수 있는 파일만 찾고 받는다(못 읽는 폴더는 건너뜀)
const fs = require('fs');
const path = require('path');

const SKIP_DIRS = new Set(['node_modules', 'vendor', '__pycache__', 'venv', 'bower_components']);
const BACKUP_SEG = /(^|[-_.])(backups?|dumps?)([-_.]|$)/i;
const BACKUP_OK = /^backup-dir$/i;   // Gradle 빌드 폴더 이름
// 상황판 FILE_SECRET 위에 더 막는 것(서버 전체를 훑으니 이름이 평범한 비밀도) — 로그인 쿠키·브라우저 로그인 상태·Firebase/구글 서비스 파일·애플 .p8 키·PM2 설정(환경 변수에 비밀번호)
const EXTRA_SECRET = /(^|\/)cookies?[^/]*\.(txt|json)$|storage_?state[^/]*\.json$|auth[-_]?state[^/]*\.json$|google-services\.json$|GoogleService-Info\.plist$|adminsdk[^/]*\.json$|service[-_]?account[^/]*\.json$|\.p8$|\.(crt|cer|der|gpg|asc|ovpn|tfstate)$|(^|\/)ecosystem\.config\.(c?js|json)$|(^|\/)\.?(npmrc|pypirc|netrc)$/i;
const VARIANT_SECRET = /(^|[/._-])env([._-][^/]*)?$|\.(pem|key|p12|pfx|jks|keystore|sql|dump|sqlite3?|db|env)[.~-][^/]*$|key\.properties$|(^|\/)(my\.cnf|passwords?[^/]*\.(txt|csv|json)|tokens?\.json)$|board\/config\.json|\.(bak|old|orig|save|swp)$/i;   // 설정 파일 남은 사본(config.json.bak 등)
const STORED_EXT = /\.(jpe?g|png|gif|webp|heic|avif|mp4|mov|webm|mkv|mp3|m4a|aac|ogg|zip|gz|tgz|bz2|xz|7z|rar|zst|pdf|docx|xlsx|pptx|hwpx|woff2?)$/i;
const LIMITS = { results: 300, visit: 400000, ms: 8000, pick: 200, oneBytes: 4 * 1024 ** 3, zipBytes: 2 * 1024 ** 3 };

function create({ secret, roots, spawn }) {   // spawn = acct.spawn('self', …) — 바깥 프로그램은 account.js 통로로만(test/account.test.js)
  /** 찾는 곳 — 진짜 경로로 풀고, 다른 곳 안에 든 곳은 뺌 */
  function rootList() {
    const out = [];
    for (const r of roots()) {
      let real; try { real = fs.realpathSync(r); if (!fs.statSync(real).isDirectory()) continue; } catch (_) { continue; }
      if (real === '/') continue;   // 솔루션 폴더가 «/» 로 잘못 적혀도 파일 시스템 전체가 찾는 곳이 되지 않게 (Fable ③)
      if (!out.includes(real)) out.push(real);
    }
    return out.filter((r) => !out.some((o) => o !== r && (r.startsWith(o + path.sep) || o === '/')));
  }
  function rootOf(real, list) { return (list || rootList()).find((r) => real === r || real.startsWith(r + path.sep)) || null; }
  /** 이 경로(진짜 경로)를 보여 주거나 내줘도 되나 — 까닭 글 또는 null */
  function why(real, isDir, list) {
    const root = rootOf(real, list);
    if (!root) return 'outside';
    const rel = path.relative(root, real);
    const segs = rel ? rel.split(path.sep) : [];
    for (let i = 0; i < segs.length; i++) {
      const s = segs[i];
      if (s.startsWith('.')) return 'hidden';
      if (BACKUP_SEG.test(s) && !BACKUP_OK.test(s) && (isDir || i < segs.length - 1)) return 'backup';
      if ((isDir || i < segs.length - 1) && SKIP_DIRS.has(s)) return 'skip';
    }
    if (secret.test(real) || secret.test(real + (isDir ? '/' : '')) || (!isDir && (EXTRA_SECRET.test(real) || VARIANT_SECRET.test(real)))) return 'secret';
    return null;
  }

  let searching = false;
  /** 찾기 — { items:[{path,size,mtime}], cut, visited, ms } 또는 { err:[코드,'busy'|'short'|'root'] } */
  async function search(q, rootPick) {
    const terms = String(q || '').toLowerCase().split(/\s+/).filter(Boolean).slice(0, 6);
    if (terms.join('').length < 2) return { err: [400, 'short'] };
    const all = rootList();
    let list = all;
    if (rootPick) { let rp; try { rp = fs.realpathSync(String(rootPick)); } catch (_) { rp = null; } if (!rp || !all.includes(rp)) return { err: [400, 'root'] }; list = [rp]; }
    if (searching) return { err: [409, 'busy'] };
    searching = true;
    const t0 = Date.now(), found = [];
    let visited = 0, cut = null;
    try {
      const stack = list.slice().reverse().map((r) => [r, r]);
      while (stack.length) {
        if (visited >= LIMITS.visit) { cut = 'visit'; break; }
        if (Date.now() - t0 > LIMITS.ms) { cut = 'time'; break; }
        const [dir, root] = stack.pop();
        let d; try { d = await fs.promises.opendir(dir); } catch (_) { continue; }
        const sub = [];
        try {
          for await (const e of d) {
            visited++;
            const full = path.join(dir, e.name);
            if (e.isDirectory()) { if (!why(full, true, all)) sub.push(full); continue; }
            if (!e.isFile()) continue;   // 링크·장치 파일은 안 봄
            const hay = full.slice(root.length).toLowerCase();   // 찾는 곳 아래 길만(«/home/owner» 같은 앞부분이 다 맞지 않게)
            if (!terms.every((t) => hay.includes(t))) continue;
            if (why(full, false, all)) continue;
            found.push(full);
            if (found.length >= LIMITS.results) { cut = 'results'; break; }
          }
        } catch (_) { /* 읽다 막힌 폴더는 건너뜀 */ }
        if (cut) break;
        for (let i = sub.length - 1; i >= 0; i--) stack.push([sub[i], root]);
      }
    } finally { searching = false; }
    const items = [];
    for (const f of found) { try { const s = fs.statSync(f); items.push({ path: f, size: s.size, mtime: s.mtimeMs }); } catch (_) {} }
    items.sort((a, b) => b.mtime - a.mtime);
    return { items, cut, visited, ms: Date.now() - t0, roots: list };
  }

  /** 받을 파일들 검사 — { files:[{path,size}], bytes } 또는 { err:[코드, 경로, 까닭] } */
  function pick(paths) {
    const arr = Array.isArray(paths) ? paths.map(String) : [];
    if (!arr.length) return { err: [400, '', 'none'] };
    if (arr.length > LIMITS.pick) return { err: [400, '', 'many'] };
    const all = rootList(), files = [], seen = new Set();
    let bytes = 0;
    for (const p of arr) {
      if (!path.isAbsolute(p)) return { err: [400, p, 'abs'] };
      const w0 = why(path.resolve(p), false, all); if (w0) return { err: [403, p, w0] };   // 적어 낸 경로도(링크 이름이 숨은 이름이면)
      let real; try { real = fs.realpathSync(p); } catch (_) { return { err: [404, p, 'gone'] }; }
      const w = why(real, false, all); if (w) return { err: [403, p, w] };
      let s; try { s = fs.statSync(real); } catch (_) { return { err: [404, p, 'gone'] }; }
      if (!s.isFile()) return { err: [400, p, 'notfile'] };
      if (seen.has(real)) continue; seen.add(real);
      if (s.size > LIMITS.oneBytes) return { err: [413, p, 'big'] };
      bytes += s.size; files.push({ path: real, size: s.size });
    }
    if (files.length > 1 && bytes > LIMITS.zipBytes) return { err: [413, '', 'zipbig'] };
    return { files, bytes };
  }
  /** zip 안 이름 — 모두가 함께 든 가장 깊은 폴더 기준(같은 이름 파일이 겹치지 않게 폴더 길 그대로) */
  function arcNames(files) {
    let common = path.dirname(files[0].path);
    for (const f of files) while (common !== '/' && !(f.path.startsWith(common + path.sep))) common = path.dirname(common);
    return files.map((f) => [f.path, path.relative(common, f.path)]);
  }
  const ZIP_PY = [
    'import sys, json, zipfile, re',
    'L = json.load(sys.stdin)',
    'st = re.compile(sys.argv[1], re.I)',
    'z = zipfile.ZipFile(sys.stdout.buffer, "w", zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True)',
    'for src, arc in L:',
    '    z.write(src, arc, compress_type=(zipfile.ZIP_STORED if st.search(src) else zipfile.ZIP_DEFLATED))',
    'z.close()'
  ].join('\n');
  /** zip 만드는 프로세스 — stdout 이 zip 글자 흐름 */
  function zipSpawn(files, env) {
    const child = spawn('nice', ['-n', '10', 'python3', '-I', '-c', ZIP_PY, STORED_EXT.source], { stdio: ['pipe', 'pipe', 'pipe'], detached: true, env });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify(arcNames(files)));
    return child;
  }
  return { rootList, why, search, pick, arcNames, zipSpawn, LIMITS };
}
module.exports = { create, LIMITS };
