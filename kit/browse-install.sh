#!/usr/bin/env bash
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
if [ -x "$HERE/bin/browse" ]; then ROOT="$HERE"; else ROOT="$(cd "$HERE/.." && pwd)"; fi   # 공개판 = kit/ · 원본 서버 = 저장소 맨 위
TOOL="$ROOT/tools/browse"
[ -f "$TOOL/package.json" ] || { echo "✋ $TOOL/package.json 이 없어요 — 상황판을 새 판으로 받은 뒤 다시"; exit 1; }
command -v npm >/dev/null || { echo "✋ npm 이 없어요 (node 와 같이 설치됨)"; exit 1; }
chmod +x "$ROOT/bin/browse" 2>/dev/null || true

echo "① playwright-core 설치 — $TOOL"
(cd "$TOOL" && npm install --omit=dev --no-audit --no-fund --loglevel=error)

echo "② 크롬(머리 없는 판) 내려받기 — 약 300MB · 몇 분"
(cd "$TOOL" && node node_modules/playwright-core/cli.js install chromium)

echo "③ 크롬 띄워 보기"
if (cd "$TOOL" && node -e "require('playwright-core').chromium.launch({channel:'chromium'}).catch(()=>require('playwright-core').chromium.launch()).then(b=>b.close()).then(()=>process.exit(0),e=>{console.error(String(e.message||e).split('\n').slice(0,6).join('\n'));process.exit(1)})"); then
  echo "✅ 준비됨 — 상황판 솔루션 카드에 «AI 테스트» 줄이 1분 안에 나와요"
  exit 0
fi
echo
echo "✋ 크롬이 안 떠요 — 시스템 라이브러리가 빠졌을 수 있어요."
BIN="$(ls -d "$HOME"/.cache/ms-playwright/chromium*/chrome-linux*/chrome 2>/dev/null | head -1 || true)"
[ -n "$BIN" ] && { echo "빠진 라이브러리:"; ldd "$BIN" 2>/dev/null | awk '/not found/{print "   " $1}' | sort -u; }
echo "서버 관리자가 한 번 (sudo):"
if command -v apt-get >/dev/null; then
  echo "   sudo env \"PATH=$PATH\" node $TOOL/node_modules/playwright-core/cli.js install-deps chromium"
elif command -v dnf >/dev/null || command -v yum >/dev/null; then
  echo "   sudo dnf install -y nss nspr atk at-spi2-atk at-spi2-core cups-libs libdrm libxkbcommon libXcomposite libXdamage libXfixes libXrandr libxshmfence mesa-libgbm pango cairo alsa-lib"
else
  echo "   (이 배포판의 패키지 관리자로 위 라이브러리를 설치)"
fi
echo "그다음 이 명령을 다시: bash $0"
exit 2
