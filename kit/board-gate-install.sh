#!/usr/bin/env bash
set -Eeuo pipefail
ROOT="${ROOT:-}"                       # 시험 때만 다른 뿌리 폴더
NGINX_T="${NGINX_T:-nginx -t}"; RELOAD="${RELOAD:-systemctl reload nginx}"   # 시험 때만 바꿈
HERE="$(cd "$(dirname "$0")" && pwd)"; BOARD="${BOARD:-$HERE/../board}"
# 대상 사이트: 인자 «<nginx 사이트 파일>:<server_name>» 여러 개, 없으면 kit/gate-sites.local 의 줄들
SITES=()
if [ $# -gt 0 ]; then for a in "$@"; do SITES+=("$ROOT$a"); done
elif [ -f "$HERE/gate-sites.local" ]; then while IFS= read -r a; do case "$a" in ''|'#'*) continue;; esac; SITES+=("$ROOT$a"); done < "$HERE/gate-sites.local"
fi
[ ${#SITES[@]} -gt 0 ] || { echo "사용: sudo bash $0 /etc/nginx/sites-enabled/<사이트파일>:<server_name> [...]  (또는 kit/gate-sites.local 에 한 줄씩)"; exit 2; }
LINE="    include /etc/nginx/board-gate/gate.conf;"
TS=$(date +%Y%m%d%H%M%S); BK="$ROOT/etc/nginx/backups"
GC="$ROOT/etc/nginx/board-gate/gate.conf"; UP="$ROOT/etc/nginx/conf.d/board-gate-upstream.conf"
mkdir -p "$BK"
for s in "${SITES[@]}"; do f="${s%%:*}"; [ -f "$f" ] || { echo "✘ 없음: $f"; exit 1; }; done
for s in "${SITES[@]}"; do f="${s%%:*}"; cp -pL "$f" "$BK/$(basename "$f").bak-gate-$TS"; done   # -L = 링크(sites-enabled)면 내용을 복사 — 링크째 복사하면 되돌릴 때 원본이 빈 파일이 됨
for f in "$GC" "$UP"; do if [ -f "$f" ]; then cp -a "$f" "$BK/$(basename "$f").bak-gate-$TS"; fi; done
restore() {   # 바꾼 것 모두 전으로 — 없던 파일은 지움
  for s in "${SITES[@]}"; do f="${s%%:*}"; cat "$BK/$(basename "$f").bak-gate-$TS" > "$f"; rm -f "$f.gatetmp"; done
  for f in "$GC" "$UP"; do if [ -f "$BK/$(basename "$f").bak-gate-$TS" ]; then cat "$BK/$(basename "$f").bak-gate-$TS" > "$f"; else rm -f "$f"; fi; done
}
trap 'trap - ERR; echo "✘ 도중에 멈춤 — 바꾼 것을 되돌립니다"; restore; exit 1' ERR
# 상황판·관문 포트와, 관문 포트에서 «우리 관문» 이 답하는지
read -r PORT GPORT LIVE < <(trap - ERR; python3 -I - "$BOARD" "${BOARD_AUTH_DIR:-$BOARD/secrets}" <<'PY'
import hashlib, hmac, json, os, sys, urllib.request
try: c = json.load(open(os.path.join(sys.argv[1], 'config.json'), encoding='utf-8'))
except Exception: c = {}
p = int(c.get('port') or 8800); g = int(c.get('gatePort') or p + 1); live = 'no'
try:
    key = open(os.path.join(sys.argv[2], 'gate-key')).read().strip(); n = os.urandom(16).hex()
    op = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    j = json.load(op.open(f'http://127.0.0.1:{g}/__gate/version?n={n}', timeout=5))
    if len(key) >= 32 and hmac.compare_digest(hmac.new(key.encode(), f"gate-version|{n}|{j['hash']}".encode(), hashlib.sha256).hexdigest(), str(j['mac'])): live = 'yes'
except Exception: pass
print(p, g, live)
PY
)
[[ "$PORT" =~ ^[0-9]+$ && "$GPORT" =~ ^[0-9]+$ ]]
HTTPD=no; if grep -Eq '^[[:space:]]*include[[:space:]]+(/etc/nginx/)?conf\.d/\*\.conf;' "$ROOT/etc/nginx/nginx.conf" 2>/dev/null; then HTTPD=yes; fi
put() { mkdir -p "$(dirname "$2")"; sed -e "s/127\.0\.0\.1:8801/127.0.0.1:$GPORT/g; s/127\.0\.0\.1:8800/127.0.0.1:$PORT/g; s/localhost:8800/localhost:$PORT/g" "$1" > "$2.gatetmp"; chmod 644 "$2.gatetmp"; mv -f "$2.gatetmp" "$2"; }
if [ "$LIVE" = yes ] && [ "$HTTPD" = yes ]; then
  put "$HERE/nginx-board-gate-upstream.conf" "$UP"; put "$HERE/nginx-board-gate-split.conf" "$GC"
  echo "✔ 관문 프로그램(127.0.0.1:$GPORT)에 먼저 묻고, 꺼져 있으면 상황판($PORT)이 대신"
else
  put "$HERE/nginx-board-gate.conf" "$GC"; rm -f "$UP"
  echo "· 상황판($PORT)에 바로 묻는 조각을 넣음 — $([ "$LIVE" = yes ] && echo "nginx.conf 에 conf.d/*.conf include 가 없음" || echo "관문 프로그램(dev-gate)이 127.0.0.1:$GPORT 에서 답하지 않음")"
fi
for s in "${SITES[@]}"; do
  f="${s%%:*}"; name="${s#*:}"
  if grep -q 'board-gate/gate.conf' "$f"; then echo "· 이미 있음: $f"; continue; fi
  awk -v n="$name" -v l="$LINE" '{print} $0 ~ "^[[:space:]]*server_name[[:space:]]+" n ";" {print l}' "$f" > "$f.gatetmp" && cat "$f.gatetmp" > "$f" && rm -f "$f.gatetmp"
  n=$(grep -c 'board-gate/gate.conf' "$f" || true)
  if [ "$n" -eq 0 ]; then
    echo "✘ 못 넣음: $f — «server_name $name;» 꼴의 줄을 찾지 못했습니다(이름이 여럿이면 그 줄에 맞춰 직접 넣으세요: $LINE). 바꾼 것을 모두 되돌립니다"
    trap - ERR; restore; exit 1
  fi
  echo "✔ 넣음: $f (${n}곳)"
done
trap - ERR
if [ -n "$ROOT" ] && [ "$NGINX_T" = "nginx -t" ]; then echo "(시험 — nginx -t/reload 건너뜀)"; exit 0; fi
if $NGINX_T; then
  if $RELOAD; then echo "✔ 끝 — 상황판 ⚙ 팀·권한 ④ 에서 솔루션마다 켜면 적용됩니다"; else echo "✘ nginx 다시 읽기 실패 — 설정은 들어갔습니다. systemctl status nginx 를 보세요"; exit 1; fi
else
  echo "✘ nginx 설정 검사 실패 — 방금 바꾼 것을 모두 되돌립니다"
  restore
  $NGINX_T && echo "↩ 되돌림 끝(nginx 는 다시 읽지 않았으니 사이트는 그대로)"; exit 1
fi
