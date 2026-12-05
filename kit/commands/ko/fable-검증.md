# /fable-검증 — Fable 독립 검증 게이트 (kit 공용판)

> 값: `{이름}` 은 이 솔루션 `CLAUDE.md` «개발 명령 설정» 절의 같은 이름 칸에서 읽는다(`{프로젝트폴더}` = 이 솔루션 폴더). 칸이 없거나 «없음» 이면 그 단계는 건너뛰고 보고에 «건너뜀 — 설정 없음» 한 줄.
> Fable: 설정 «Fable» 이 «없음»(이 서버 Claude 계정에서 Fable 모델을 못 씀)이면 아래 Fable 단계는 **자체 검증 숫자 + «Fable 미검증(자체 검증)»** 으로 대신하고, 되돌리기 어려운 변경의 운영 배포 전에는 {{OWNER}} 에게 «자체 검증만으로 배포할까요?» 를 묻는다. 풀릴 일이 없으니 Fable 대기 목록에는 올리지 않는다.
> 기준 정본: `~/.claude/CLAUDE.md` «Fable 사용 기준». 솔루션 규칙은 «무엇이 되돌리기 어려운가» 예시만 더한다.

**언제** — 되돌리기 어려운 변경(돈·운영 DB·권한·로그인 없이 열리는 주소·외부 발송·삭제·보호 영역)의 완료 검증 · 계산·통계 · 검증 설계 · 새 화면/핵심 흐름 UX 점검.
**안 부를 때** — 화면 다듬기·작은 버그·문구 → 자체 검증 숫자 + «Fable 미검증(자체 검증)».

---

## 1단계 — Fable 하위 에이전트로 독립 검증

Agent 도구를 `model: "fable"` 로 부른다. 한 사안 최대 2번(설계 1 + 검증 1), 후속 수정은 묶어 한 번.
**사실만 짧게** 넘긴다 — «무엇을 보라» 는 체크리스트를 내려보내지 않는다:

> 너는 {솔루션} 독립 검증관(Fable)이다. 아래 변경이 운영에 나가도 되는지 **실제 실행·호출로** 판정하라. 통과를 남발하지 말고 의심되면 실패로 판정하라.
> - 요청 원문(신고·지시):
> - 변경 범위: 커밋 `<마지막 통과 커밋>..HEAD` + 미커밋
> - 설계 문서:
> - 내 자체 검증 숫자:
> - 쓸 수 있는 검사 도구: {검사명령} · 개발 서버 실HTTP(임시 스크립트는 반드시 삭제)
>
> 출력: 판정 근거(실제 명령 출력·응답 발췌) · 차단/비차단 지적 · 마지막 줄 정확히 `VERDICT: PASS` 또는 `VERDICT: FAIL`.

## 2단계 — 판정 처리

### PASS → 통과 표식(마커) 기록

```bash
REPO={프로젝트폴더}
GATE_PATHS=({게이트경로목록})
# ★ 지문은 정지 훅과 «정확히 같은 방식» 으로 낸다(printf, 같은 구분자). 다르면 표식을 남겨도 게이트가 영영 안 열린다.
CHANGED=$(git -C "$REPO" status --porcelain -- "${GATE_PATHS[@]}")
HEADC=$(git -C "$REPO" rev-parse HEAD)
FP=$(printf '%s\n%s' "$CHANGED" "" | sha256sum | cut -d' ' -f1)
printf '{"fingerprint":"%s","commit":"%s","ts":%s,"by":"fable"}\n' "$FP" "$HEADC" "$(date +%s)" > "$REPO/.claude/.fable-gate.json"
```
- `commit` 을 꼭 남긴다 — 다음 판정의 기준점. 빠지면 «커밋하면 조용해지는» 구멍이 다시 열린다.

### Fable 을 못 띄움(한도·사용량 초과·과부하) → 대기 목록

그 밖의 오류는 한 번 다시 시도. 귀찮아서·오래 걸려서는 해당 없다.
1. 자체 검증을 **실제로 돌려 숫자로** 남긴다. Fable 몫을 «통과» 로 쓰지 않는다.
2. 대기 목록에 올린다(상황판이 있으면):
   ```bash
   curl -s -X POST -H 'Content-Type: application/json' -H 'Origin: http://localhost:{{PORT}}' --data-binary @- http://127.0.0.1:{{PORT}}/api/fable-wait <<EOF
   {"room":"<방 번호>","kind":"gate","title":"한 줄 제목","need":"커밋 범위·바뀐 파일·설계 문서·자체 검증 숫자·못 가른 지점","resetAt":"풀리는 시각(있으면)"}
   EOF
   ```
3. `{작업기록파일}` 에 `### 나중에 — Fable 대기: 무엇 · 한도가 풀리면 · 그때 할 일`.
4. 표식을 `by:"unavailable"` 로 남긴다 — 훅은 통과시키되 «검증됨» 과 구별된다:
   ```bash
   LAST=$(jq -r '.commit // empty' "$REPO/.claude/.fable-gate.json" 2>/dev/null)
   if [ -n "$LAST" ] && git -C "$REPO" cat-file -e "${LAST}^{commit}" 2>/dev/null; then
     COMMITTED=$(git -C "$REPO" log --format=%H "${LAST}..HEAD" -- "${GATE_PATHS[@]}"); else COMMITTED=""; fi
   FP=$(printf '%s\n%s' "$CHANGED" "$COMMITTED" | sha256sum | cut -d' ' -f1)
   printf '{"fingerprint":"%s","commit":"%s","ts":%s,"by":"unavailable"}\n' "$FP" "$HEADC" "$(date +%s)" > "$REPO/.claude/.fable-gate.json"
   ```
5. 보고 첫 줄 `🕓 나중에 — Fable 대기: …` · 본문 «Fable 미검증(자체 검증)» · **운영 배포는 Fable 통과 뒤로.**
6. 한도가 풀려 판정을 받으면 대기 목록에서 뺀다(`{"room":"<방>","done":true}`).

### FAIL → 표식 쓰지 않음

- Fable 지적을 그대로 보고 → 고친 뒤 다시 `/fable-검증`. «코드상 맞다» 로 통과 처리 금지.

---

## 주의

- Fable 대상 변경을 이 명령 없이 «검증 완료» 라고 보고하면 위반.
- 작업 모델이 스스로 검사를 돌려 `by:"fable"` 표식을 쓰는 것도 위반.
- 표식은 **지금 변경 상태의 지문**에 묶인다. 더 고치면 지문이 바뀌어 게이트가 다시 열린다 — 정상.
- 강제 통과 스위치(`.fable-gate-skip`)를 두면 **24시간 자동 만료**로. 무기한 스위치는 잊힌 채 몇 주씩 켜져 있게 된다.
- 훅은 **미커밋 + 마지막 통과 이후 소스 커밋**을 함께 본다. **커밋은 검증이 아니다.**
