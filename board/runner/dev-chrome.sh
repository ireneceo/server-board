#!/bin/bash
# dev-chrome.sh — «💻 내 컴퓨터 크롬 실행기» (맥·리눅스 · 윈도우는 dev-chrome.ps1)
#   상황판의 «내 컴퓨터 크롬 일» 중 내 일을 하나씩 받아 와서 이 컴퓨터의 Claude Code + 크롬 확장(로그인된 크롬)으로 한다.
#   연결(한 번 · 상황판 💻 칸 «이 컴퓨터 연결» 이 코드와 함께 이 줄을 채워 보여 줌):
#     curl -fsSL <상황판 주소>/runner/dev-chrome.sh -o ~/dev-chrome && bash ~/dev-chrome --url <상황판 주소> --pair ABCD-EFGH
#   붙여 넣은 뒤로는 터미널에서 할 것 없음:
#     연결 → (맥) 백그라운드 서비스부터 깖 → Claude Code 없으면 저절로 깔기 → 로그인 주소를 상황판 💻 칸 «Claude 로그인 열기» 단추로 → 창 끝
#     창을 일찍 닫아도 서비스가 설치·로그인·일 받기를 이어감 · 못 보낸 까닭은 다음에 닿을 때 상황판 💻 칸에 보임 (12-11 «다시 연결해도 다시 깨져»)
#     맥: 로그인할 때마다 저절로 켜짐(LaunchAgent · 스스로 새 판으로 바꾸지 않음 — 상황판 파일을 쓸 수 있는 누구나 맥에서 명령을 돌리게 되므로, Fable ②) · 창 없이 돌 땐 상황판에서 허락된 일만 받음(내가 보낸 일 · «▶ 실행 허락» 누른 AI 일)
#     리눅스: 이 창에서 돎 · 일마다 y
#   지키는 것: 컴퓨터가 끌어감(상황판이 컴퓨터로 들어오는 길 없음) · 열쇠는 ~/.dev-chrome/<서버>/auth (600) · 열쇠를 보내기 전에 그 주소가 같은 상황판인지 확인
#             · 일마다 승인(창: y / 서비스: 상황판 허락) · 크롬 도구만(명령·파일 쓰기 없음) · 빈 폴더 · 한 번에 하나 · 25분
set +u   # 12-11: 맥(bash 3.2)이 연결 직후 끝 코드 1 로 조용히 끝남 — 빈 값 하나로 창 전체가 멈추지 않게(값마다 기본값을 둠)
umask 077
LIMIT="${DEV_CHROME_LIMIT:-1500}"
LABEL="kr.devboard.devchrome"
ROOT="$HOME/.dev-chrome"; mkdir -p "$ROOT"; chmod 700 "$ROOT"
URL=""; PAIR=""; ONCE=0; SVC=0
while [ $# -gt 0 ]; do
  case "$1" in
    --url) URL="${2:-}"; shift 2 ;;
    --pair) PAIR="${2:-}"; shift 2 ;;
    --once) ONCE=1; shift ;;
    --service) SVC=1; shift ;;
    *) echo "모르는 값: $1"; exit 2 ;;
  esac
done
case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) PATH="$HOME/.local/bin:$PATH"; export PATH ;; esac
[ -z "$URL" ] && [ -f "$ROOT/default" ] && URL="$(cat "$ROOT/default")"
case "$URL" in http://localhost:[0-9]*|http://127.0.0.1:[0-9]*|https://*) ;; *) echo "상황판 주소가 없어요 — 상황판 💻 칸 «이 컴퓨터 연결» 의 줄을 그대로 붙여 넣어 주세요"; exit 2 ;; esac
URL="${URL%/}"
DIR="$ROOT/$(printf '%s' "$URL" | sed 's#^[a-z]*://##; s#[^A-Za-z0-9.-]#_#g')"; mkdir -p "$DIR"
LOG="$DIR/dev-chrome.log"; [ -d "$HOME/Library/Logs" ] && LOG="$HOME/Library/Logs/dev-chrome.log"
log() { echo "$(date '+%F %T') $*" >> "$LOG"; }
say() { if [ $SVC = 1 ]; then log "$*"; else echo "$*"; [ -n "$*" ] && trace "$*"; fi; }
ping_name() { curl -fsS --max-time 15 "$URL/api/ping" 2>/dev/null | sed -n 's/.*"serverName":"\([^"]*\)".*/\1/p'; }
post() {   # post <경로> <JSON 본문 파일> — 열쇠는 머리글 파일로(명령 줄·ps 에 안 보이게) + 몸통 key 로도(머리글이 안 닿는 맥 대비 · 12-11)
  local f="$2" k=""
  [ -n "$AUTH" ] && [ -f "$AUTH" ] && k="$(sed -n 's/^Authorization: Bearer //p' "$AUTH" | tr -cd 'A-Za-z0-9_-')"
  if [ -n "$k" ]; then
    local b; b="$(cat "$2")"; f="$2.k"
    case "$b" in '{}') printf '{"key":"%s"}' "$k" > "$f" ;; '{'*) printf '{"key":"%s",%s' "$k" "${b#\{}" > "$f" ;; *) cp "$2" "$f" ;; esac
  fi
  curl -sS --max-time 30 -X POST -H 'Content-Type: application/json' ${AUTH:+-H @"$AUTH"} --data-binary @"$f" "$URL$1"
  local rc=$?; [ "$f" != "$2" ] && rm -f "$f"; return $rc
}
# 연결하던 창의 진행 글 — 연결 코드로 상황판 💻 칸에(열쇠 머리글 없이 · 그 창에서 무슨 일이 나는지 터미널을 안 봐도 보이게 · 12-11)
trace() {
  [ -n "$PAIR" ] || return 0
  printf '{"code":"%s","line":"%s"}' "$(printf '%s' "$PAIR" | tr -cd 'A-Za-z0-9-')" "$(jstr "$(date '+%H:%M:%S') $*" 300)" > "$DIR/tr.json" 2>/dev/null || return 0
  curl -s --max-time 10 -X POST -H 'Content-Type: application/json' --data-binary @"$DIR/tr.json" "$URL/api/runner/trace" >/dev/null 2>&1; rm -f "$DIR/tr.json"
}
jstr() { printf '%s' "$1" | tr -d '\000-\037"\\' | cut -c1-"${2:-300}"; }
AUTH=""
if [ -n "$PAIR" ]; then
  # 붙여 넣은 창이 어디서 끝나든 상황판에 남김(12-11 — 연결 뒤 아무것도 안 닿던 까닭을 보려고)
  # 오류 글도 상황판에 — 맥 창에 뜬 오류(마지막 3줄)와 마지막으로 지난 단계를 «창이 끝남» 줄에 실음(12-11 17:29 연결 1초 뒤 끝 코드 1 · 까닭 안 보임)
  ERRF="$DIR/stderr.txt"; : > "$ERRF"; exec 2> >(tee -a "$ERRF" >&2); STEP="시작"
  trap 'rc=$?; sleep 1; trace "창이 끝남(끝 코드 $rc · 마지막 단계: $STEP) 오류: $(tail -n 3 "$ERRF" 2>/dev/null | tr "\n" " " | cut -c1-200)"' EXIT
  trap 'trace "창이 닫힘/끊김(신호)"; exit 129' HUP INT TERM
  trace "시작 · $(uname -sr 2>/dev/null) · bash $BASH_VERSION · $(curl --version 2>/dev/null | head -1 | cut -c1-40) · LANG=${LANG:-} · claude=$(command -v claude >/dev/null 2>&1 && echo 있음 || echo 없음)"
  name="$(ping_name)"; [ -z "$name" ] && { trace "상황판 이름 확인 실패"; echo "상황판($URL)에 닿지 않아요 — 상황판 접속 통로가 켜져 있는지 보세요"; exit 1; }
  host="$(hostname 2>/dev/null | cut -c1-30)"
  printf '{"code":"%s","name":"%s"}' "$(printf '%s' "$PAIR" | tr -cd 'A-Za-z0-9-')" "$(printf '%s' "$host" | tr -cd 'A-Za-z0-9 ._-')" > "$DIR/pair.json"
  STEP="연결 묻기"; key=""; for w in 0 3 8; do   # 답이 못 오면 같은 코드로 다시 물음 — 상황판이 3분 안엔 같은 열쇠를 다시 줌(12-11)
    sleep "$w"; out="$(post /api/runner/pair "$DIR/pair.json" 2>&1)"; prc=$?
    key="$(printf '%s\n' "$out" | sed -n 's/^KEY //p' | tr -d '\r')"; [ -n "$key" ] && break
    trace "연결 답 못 받음(curl $prc): $(printf '%s' "$out" | tr '\n' ' ' | head -c 160)"
    case "$out" in ERR*) break ;; esac
  done; rm -f "$DIR/pair.json"
  [ -z "$key" ] && { trace "연결 답에서 열쇠를 못 읽음: $(printf '%s' "$out" | tr '\n' ' ' | head -c 200)"; echo "연결 못 함: $out"; exit 1; }
  STEP="열쇠 저장"; printf 'Authorization: Bearer %s\n' "$key" > "$DIR/auth"; chmod 600 "$DIR/auth"; STEP="열쇠 저장 뒤"
  printf '%s\n' "$name" > "$DIR/server"; printf '%s\n' "$URL" > "$ROOT/default"
  echo "✅ 이 컴퓨터를 상황판 «$name» 에 연결했어요 ($(printf '%s\n' "$out" | sed -n 's/^WHO //p'))"
  echo "   «✅ 다 됐어요» 가 나올 때까지 이 창을 열어 두세요(1~3분) — 그다음은 상황판 💻 칸만 보면 돼요."
  STEP="기록 쓰기"; log "paired $URL"; STEP="연결함 알림"
  trace "연결함(열쇠 받음 · $(wc -c < "$DIR/auth" | tr -d ' ')바이트)"
fi
# 못 보낸 까닭 — 이 컴퓨터에 몇 줄 모아 두었다가 다음에 닿는 알림에 실어 상황판 💻 칸에 보임(터미널을 보게 하지 않음 · 12-11 )
errnote() { { echo "$(date '+%H:%M') $*" | tr -d '\000-\037"\\' | cut -c1-160; } >> "$DIR/errs"; tail -n 6 "$DIR/errs" > "$DIR/errs.t" 2>/dev/null && mv "$DIR/errs.t" "$DIR/errs"; log "ERR $*"; }
hello() {   # hello <단계> [로그인 주소|메모] — 상황판 💻 칸에 지금 단계를 알림 · 닿으면 0
  [ -f "$DIR/auth" ] || return 1
  local sv=false; [ $SVC = 1 ] && sv=true
  local er=""; [ -s "$DIR/errs" ] && er="$(tr '\n' '|' < "$DIR/errs")"
  printf '{"stage":"%s","svc":%s,"url":"%s","note":"%s","errs":"%s"}' "$1" "$sv" "$(jstr "${2:-}" 1600)" "$(jstr "${3:-}" 300)" "$(jstr "$er" 1000)" > "$DIR/hello.json"
  local a; a="$(AUTH="$DIR/auth" post /api/runner/hello "$DIR/hello.json" 2>&1)"; local hrc=$?; rm -f "$DIR/hello.json"
  case "$a" in
    OK*) rm -f "$DIR/errs"; return 0 ;;
    *) errnote "알림($1) 실패(curl $hrc): $(printf '%s' "$a" | tr '\n' ' ' | head -c 120)"; trace "알림($1) 실패 curl=$hrc 답=$(printf '%s' "$a" | tr '\n' ' ' | head -c 150)"; [ $SVC = 0 ] && echo "⚠ 상황판에 알리지 못했어요($1): $(printf '%s' "$a" | head -c 200)"; return 1 ;;   # 조용히 넘기지 않음
  esac
}
if [ -n "$PAIR" ]; then   # 받은 열쇠로 바로 한 번 닿아 보기 — 안 닿으면 몇 번 더(12-11 맥: 연결 직후 알림이 한 번도 안 닿았음)
  STEP="첫 알림"; ok=0; for w in 0 2 5 10; do sleep "$w"; hello paired && { ok=1; break; }; done
  [ $ok = 1 ] && trace "열쇠로 상황판에 닿음" || trace "열쇠로 4번 다 못 닿음"
  [ $ok = 1 ] && echo "   상황판에 닿는 것까지 확인했어요." || echo "   ⚠ 연결은 됐는데 받은 열쇠로 상황판에 닿지 않아요 — 계속 시도하고, 닿으면 까닭을 상황판 💻 칸에 보여요."
fi
if [ ! -f "$DIR/auth" ]; then
  say "이 컴퓨터가 아직 연결 안 됐어요 — 상황판 💻 칸 «이 컴퓨터 연결» 의 줄을 붙여 넣어 주세요"
  [ $SVC = 1 ] && launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null   # 열쇠 없는 서비스가 30초마다 헛돌지 않게
  exit 2
fi
KEYSUM="$(cksum < "$DIR/auth")"   # 이 실행이 쓰는 열쇠 — GONE 때 «더 새 열쇠» 를 지우지 않게
logged_in() { claude auth status </dev/null 2>/dev/null | grep -q '"loggedIn": *true'; }

# ── 맥: 연결하자마자 백그라운드 서비스부터 깖 — 창을 일찍 닫아도 설치·로그인·일 받기를 서비스가 이어감 (12-11 )
#    창이 열려 있는 동안은 서비스가 조용히 기다림(fg.pid) · 창이 끝나면 서비스가 이어받음
svc_install() {
  cp "$0" "$ROOT/dev-chrome.sh.new" 2>/dev/null || curl -fsSL "$URL/runner/dev-chrome.sh" -o "$ROOT/dev-chrome.sh.new"
  chmod 700 "$ROOT/dev-chrome.sh.new"; mv -f "$ROOT/dev-chrome.sh.new" "$ROOT/dev-chrome.sh"
  PL="$HOME/Library/LaunchAgents/$LABEL.plist"; mkdir -p "$HOME/Library/LaunchAgents"
  cat > "$PL" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>$LABEL</string>
  <key>ProgramArguments</key><array><string>/bin/bash</string><string>$ROOT/dev-chrome.sh</string><string>--service</string><string>--url</string><string>$URL</string></array>
  <key>EnvironmentVariables</key><dict><key>PATH</key><string>$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin</string></dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ThrottleInterval</key><integer>30</integer>
  <key>StandardOutPath</key><string>$HOME/Library/Logs/dev-chrome.out</string>
  <key>StandardErrorPath</key><string>$HOME/Library/Logs/dev-chrome.out</string>
</dict></plist>
PLIST
  launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null; sleep 2
  launchctl bootstrap "gui/$(id -u)" "$PL" 2>/dev/null || { sleep 2; launchctl bootstrap "gui/$(id -u)" "$PL" 2>/dev/null; } || launchctl load -w "$PL" 2>/dev/null
  sleep 1
  launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1   # 정말 올라갔는지(load 는 실패해도 0 · Fable ⑥)
}
MAC=0; [ "$(uname -s)" = "Darwin" ] && [ $ONCE = 0 ] && MAC=1
SVCOK=0
if [ $SVC = 0 ]; then
  echo $$ > "$DIR/fg.pid"; trap 'rc=$?; rm -f "$DIR/fg.pid"; sleep 1; trace "창 끝남(끝 코드 $rc · 마지막 단계: ${STEP:-}) 오류: $(tail -n 3 "${ERRF:-/dev/null}" 2>/dev/null | tr "\n" " " | cut -c1-200)"' EXIT
  if [ $MAC = 1 ]; then
    if svc_install; then SVCOK=1; log "service installed (early)"; trace "맥 백그라운드 서비스 켬"; else trace "맥 백그라운드 서비스 못 켬";  errnote "맥 백그라운드 서비스를 켜지 못함(launchctl) — 이 창에서 돎"; fi
  fi
else
  # 서비스: 붙여 넣은 창이 아직 일하는 중이면 끝날 때까지 조용히 기다림(같은 일을 두 곳에서 하지 않게)
  while [ -n "$(find "$DIR/fg.pid" -mmin -30 2>/dev/null)" ] && kill -0 "$(cat "$DIR/fg.pid" 2>/dev/null)" 2>/dev/null; do sleep 20; done   # 30분 넘은 표시는 무시(번호 재사용)
fi

# ── Claude Code 준비 (묻지 않음 — 상황판 줄을 붙여 넣은 것이 곧 허락 · 창을 닫았으면 서비스가 이어서) ──
if ! command -v claude >/dev/null 2>&1; then
  hello need-claude
  say ""; say "Claude Code 를 깔고 있어요(1~3분) — 공식 설치 줄: curl -fsSL https://claude.ai/install.sh | bash"
  ( curl -fsSL https://claude.ai/install.sh | bash </dev/null >> "$LOG" 2>&1 ) & ip=$!
  k=0; while kill -0 "$ip" 2>/dev/null; do sleep 5; k=$((k+1)); [ $((k % 12)) = 0 ] && hello need-claude; done   # 1분마다 «까는 중» 다시 알림(상황판은 3분 넘은 알림을 꺼짐으로 봄)
  if ! wait "$ip"; then
    hello install-fail "" "설치 줄이 실패했어요(인터넷·디스크 공간 확인)"; say "❌ 설치가 안 됐어요 — 상황판 💻 칸에 알렸어요"; [ $SVC = 1 ] && sleep 600; exit 1
  fi
  case ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) PATH="$HOME/.local/bin:$PATH"; export PATH ;; esac
  command -v claude >/dev/null 2>&1 || { hello install-fail "" "깔았는데 claude 명령을 못 찾아요"; say "❌ 깔았는데 claude 명령을 못 찾아요"; [ $SVC = 1 ] && sleep 600; exit 1; }
  say "✅ Claude Code 를 깔았어요"; trace "Claude Code 깔음"
fi
logged_in() { claude auth status </dev/null 2>/dev/null | grep -q '"loggedIn": *true'; }
if ! logged_in; then
  # 로그인 — 같은 주소를 상황판 💻 칸 «🔑 Claude 로그인 열기» 단추로 보냄. 로그인하면 저절로 이어감(최대 20분)
  #   서비스는 30분에 한 번만 시도(브라우저 창을 자꾸 띄우지 않게)
  if [ $SVC = 1 ] && [ -f "$DIR/login.at" ] && [ $(( $(date +%s) - $(cat "$DIR/login.at" 2>/dev/null || echo 0) )) -lt 1800 ]; then
    for i in 1 2 3 4 5; do hello need-login; sleep 60; logged_in && break; done
    logged_in || exit 0   # launchd 가 다시 켬
  else
    date +%s > "$DIR/login.at"
    say ""; say "Claude 로그인 — 브라우저에 열린 창에서 로그인해 주세요(상황판 💻 칸 «🔑 Claude 로그인 열기» 단추도 같아요)."
    claude auth login </dev/null > "$DIR/login.txt" 2>&1 & lp=$!
    lu=""; n=0
    while kill -0 "$lp" 2>/dev/null && [ $n -lt 240 ]; do
      if [ -z "$lu" ]; then
        lu="$(grep -o 'https://claude\.ai/oauth/authorize?[A-Za-z0-9_=&%.~+-]*' "$DIR/login.txt" 2>/dev/null | head -1)"
        [ -n "$lu" ] && hello need-login "$lu"
      fi
      [ $((n % 12)) = 11 ] && hello need-login "$lu"   # 1분마다 다시(단추가 사라지지 않게 · Fable ④)
      logged_in && break
      sleep 5; n=$((n+1))
    done
    kill "$lp" 2>/dev/null; wait "$lp" 2>/dev/null; rm -f "$DIR/login.txt"
    logged_in || { hello need-login; say "❌ 로그인이 끝나지 않았어요 — 상황판 💻 칸 «🔑 Claude 로그인 열기» 로 다시 해 주세요"; exit 1; }
    say "✅ 로그인했어요"; trace "Claude 로그인함"
  fi
fi

# ── 맥 창: 서비스가 이어받고 이 창은 끝 (로그인할 때마다 저절로 켜짐 · 창 닫아도 됨) ──
if [ $SVC = 0 ] && [ $SVCOK = 1 ]; then
  rm -f "$DIR/fg.pid"
  echo
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  echo " ✅ 다 됐어요 — 이 창은 닫아도 돼요"
  echo "    상황판 💻 칸이 «🟢 연결됨» 으로 바뀌어요(1분 안)"
  echo "    맥이 켜질 때마다 저절로 켜지고, 크롬만 켜 두면 돼요"
  echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
  log "foreground done — service takes over"; trace "창 끝 — 서비스가 이어받음"; exit 0
fi
[ $MAC = 1 ] && [ $SVC = 0 ] && echo "(백그라운드로 켜지 못해 이 창에서 돌아요 — 창을 닫지 마세요)"

AUTH="$DIR/auth"; WANT="$(cat "$DIR/server" 2>/dev/null)"
echo '{}' > "$DIR/empty.json"; echo '{"auto":true}' > "$DIR/auto.json"
NEXTB="$DIR/empty.json"; [ $SVC = 1 ] && NEXTB="$DIR/auto.json"
hello ready
[ $SVC = 0 ] && trap 'hello stopped; echo; echo "실행기를 껐어요"; exit 0' INT TERM
[ $SVC = 0 ] && { echo; echo " ✅ 연결 완료 — 상황판 «$WANT» 💻 칸이 «🟢 연결됨» 이에요 · 이 창은 닫지 마세요(끄기: Ctrl+C) · 일이 오면 여기서 y"; }
log "runner start $URL svc=$SVC"
while :; do
  now="$(ping_name)"
  if [ "$now" != "$WANT" ]; then say "상황판 «$WANT» 에 닿지 않아요(지금 답: ${now:-없음}) — 1분 뒤 다시"; errnote "상황판에 닿지 않음(답: ${now:-없음} · 통로 꺼짐?)"; [ $ONCE = 1 ] && exit 1; sleep 60; continue; fi
  out="$(post /api/runner/next "$NEXTB")"
  case "$out" in
    OFF*)  [ $ONCE = 1 ] && { echo "상황판에서 내 컴퓨터 크롬이 꺼져 있어요"; exit 0; }; sleep 120; continue ;;
    NONE*) [ $ONCE = 1 ] && { echo "기다리는 내 일이 없어요"; exit 0; }; sleep 60; continue ;;
    GONE*) if [ "$(cksum < "$DIR/auth" 2>/dev/null)" != "$KEYSUM" ]; then log "key changed (reconnected) — restart"; exit 0; fi   # 다시 연결해 새 열쇠가 들어옴 — 새 열쇠를 지우지 않음(12-11)
           say "이 컴퓨터 연결이 끊겼어요(상황판에서 끊음·만료)"; rm -f "$DIR/auth"
           [ $SVC = 1 ] && { rm -f "$HOME/Library/LaunchAgents/$LABEL.plist"; launchctl bootout "gui/$(id -u)/$LABEL" 2>/dev/null; }; exit 2 ;;
    JOB*)  ;;
    *)     say "상황판 답: $(printf '%s' "$out" | head -c 200) — 1분 뒤 다시"; errnote "일 받기 실패: $(printf '%s' "$out" | tr '\n' ' ' | head -c 120)"; [ $ONCE = 1 ] && exit 1; sleep 60; [ -s "$DIR/errs" ] && hello ready; continue ;;
  esac
  mid="$(printf '%s\n' "$out" | sed -n '1s/^JOB //p' | tr -cd 'a-z0-9')"
  title="$(printf '%s\n' "$out" | sed -n 's/^TITLE //p' | head -1)"
  sites="$(printf '%s\n' "$out" | sed -n 's/^SITES //p' | head -1)"
  from="$(printf '%s\n' "$out" | sed -n 's/^FROM //p' | head -1)"
  plan="$(printf '%s\n' "$out" | sed -n '1,/^---$/s/^PLAN /     /p')"
  prompt="$(printf '%s\n' "$out" | sed '1,/^---$/d')"
  job="$DIR/$mid"; mkdir -p "$job"
  finish() {   # finish <state> <결과 파일>
    printf '{"mid":"%s","state":"%s","b64":"%s"}' "$mid" "$1" "$(head -c 12000 "$2" | base64 | tr -d '\n')" > "$job/done.json"
    post /api/runner/done "$job/done.json" >/dev/null; rm -f "$job/done.json"
  }
  if [ $SVC = 0 ]; then
    echo; echo "━━ 새 일: $title"; echo "   올린 곳: ${from:--}"; echo "   열 사이트: $sites"; echo "   할 순서:"; printf '%s\n' "$plan"
    printf "   이 컴퓨터의 크롬으로 지금 할까요? [y 실행 / n 미룸] "
    yn=""; read -r yn </dev/tty 2>/dev/null || yn=""
    if [ "$yn" != "y" ] && [ "$yn" != "Y" ]; then
      echo "⏸ 내 컴퓨터에서 미룸" > "$job/send.txt"; finish held "$job/send.txt"; log "held $mid"
      echo "   미뤘어요(상황판 카드에서 «다시 보내기» 로 다시 받을 수 있어요)"; [ $ONCE = 1 ] && exit 0; continue
    fi
  fi
  cd "$job" || exit 1
  log "start $mid $title"; say "   하는 중… $title (최대 $((LIMIT/60))분 · 크롬 확장이 사이트 허락을 물으면 크롬에서 눌러 주세요)"
  printf '%s' "$prompt" | claude --chrome -p --allowedTools "mcp__claude-in-chrome" --disallowedTools "Bash,Write,Edit,NotebookEdit,WebFetch" > "$job/result.txt" 2> "$job/err.txt" &
  pid=$!
  ( sleep "$LIMIT"; kill "$pid" 2>/dev/null ) & wd=$!
  wait "$pid"; rc=$?
  kill "$wd" 2>/dev/null; wait "$wd" 2>/dev/null
  first="$(grep -m1 -v '^[[:space:]]*$' "$job/result.txt" 2>/dev/null)"
  if [ $rc -ne 0 ] || [ ! -s "$job/result.txt" ]; then
    state=fail; { echo "❌ 내 컴퓨터에서 실행 실패(끝 코드 $rc)"; tail -c 1500 "$job/err.txt"; } > "$job/send.txt"
  else
    case "$first" in *⏸*) state=held ;; *❌*) state=fail ;; *) state=done ;; esac
    cp "$job/result.txt" "$job/send.txt"
  fi
  finish "$state" "$job/send.txt"
  log "end $mid $state rc=$rc"
  say "   끝: $state — $(head -n 1 "$job/send.txt" | head -c 200)"
  cd "$ROOT" || exit 1
  [ $ONCE = 1 ] && exit 0
done
