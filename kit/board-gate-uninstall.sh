#!/usr/bin/env bash
set -euo pipefail
ROOT="${ROOT:-}"
HERE="$(cd "$(dirname "$0")" && pwd)"
FILES=()
if [ $# -gt 0 ]; then for a in "$@"; do FILES+=("$ROOT${a%%:*}"); done
elif [ -f "$HERE/gate-sites.local" ]; then while IFS= read -r a; do case "$a" in ''|'#'*) continue;; esac; FILES+=("$ROOT${a%%:*}"); done < "$HERE/gate-sites.local"
fi
[ ${#FILES[@]} -gt 0 ] || { echo "사용: sudo bash $0 /etc/nginx/sites-enabled/<사이트파일>[:<server_name>] [...]  (또는 kit/gate-sites.local)"; exit 2; }
for f in "${FILES[@]}"; do
  [ -f "$f" ] || continue
  sed '\#include /etc/nginx/board-gate/gate\.conf;#d' "$f" > "$f.gatetmp"
  cat "$f.gatetmp" > "$f"; rm -f "$f.gatetmp"; echo "✔ 뺌: $f"
done
# 관문 물음 답하는 곳(upstream) — gate.conf 를 쓰는 사이트가 하나도 안 남았을 때만 지움(남았는데 지우면 nginx 설정 검사 실패)
if ! grep -RlsE '^[[:space:]]*include[[:space:]]+/etc/nginx/board-gate/gate\.conf;' "$ROOT/etc/nginx/sites-enabled/" "$ROOT/etc/nginx/conf.d/" "$ROOT/etc/nginx/nginx.conf" | grep -q .; then
  UP="$ROOT/etc/nginx/conf.d/board-gate-upstream.conf"
  if [ -f "$UP" ]; then
    mv -f "$UP" "$UP.off"
    if [ -n "$ROOT" ] || nginx -t 2>/dev/null; then rm -f "$UP.off"; else mv -f "$UP.off" "$UP"; fi   # 다른 곳에서 아직 쓰면 되살림
  fi
fi
if [ -n "$ROOT" ]; then exit 0; fi
nginx -t && systemctl reload nginx && echo "✔ 끝 — 개발 사이트는 관문 없이 열림"
