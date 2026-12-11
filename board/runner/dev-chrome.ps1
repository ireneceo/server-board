# dev-chrome.ps1 — «💻 내 컴퓨터 크롬 실행기» (윈도우 · 맥·리눅스는 dev-chrome.sh)
#   상황판의 «내 컴퓨터 크롬 일» 중 내 일을 하나씩 받아 와서, «y» 를 누르면 이 PC 의 Claude Code + 크롬 확장(로그인된 크롬)으로 한다.
#   연결(한 번 · 상황판 💻 칸 «이 컴퓨터 연결» 이 코드와 함께 이 줄을 채워 보여 줌 · PowerShell):
#     irm <상황판 주소>/runner/dev-chrome.ps1 -OutFile $HOME\dev-chrome.ps1; powershell -ExecutionPolicy Bypass -File $HOME\dev-chrome.ps1 -Url <상황판 주소> -Pair ABCD-EFGH
#   다음부터: powershell -ExecutionPolicy Bypass -File $HOME\dev-chrome.ps1      한 번만: … -Once      끝내기: Ctrl+C
#   지키는 것: PC 가 끌어감 · 열쇠는 $HOME\.dev-chrome\<서버>\auth (나만 읽게) · 열쇠를 보내기 전에 같은 상황판인지 확인 · 일마다 승인 · 크롬 도구만 · 빈 폴더 · 25분
param([string]$Url = '', [string]$Pair = '', [switch]$Once)
$ErrorActionPreference = 'Continue'
$utf8 = New-Object System.Text.UTF8Encoding $false
$OutputEncoding = $utf8; [Console]::OutputEncoding = $utf8; [Console]::InputEncoding = $utf8
$Limit = if ($env:DEV_CHROME_LIMIT) { [int]$env:DEV_CHROME_LIMIT } else { 1500 }
$Root = Join-Path $HOME '.dev-chrome'; New-Item -ItemType Directory -Force -Path $Root | Out-Null
$defF = Join-Path $Root 'default'
if (-not $Url -and (Test-Path $defF)) { $Url = (Get-Content $defF -Raw).Trim() }
if ($Url -notmatch '^(http://(localhost|127\.0\.0\.1):\d+|https://[^\s/]+)') { Write-Host '상황판 주소가 없어요 — 상황판 💻 칸 «이 컴퓨터 연결» 의 줄을 그대로 붙여 넣어 주세요'; exit 2 }
$Url = $Url.TrimEnd('/')
$Dir = Join-Path $Root (($Url -replace '^[a-z]+://', '') -replace '[^A-Za-z0-9.-]', '_'); New-Item -ItemType Directory -Force -Path $Dir | Out-Null
$Log = Join-Path $Dir 'dev-chrome.log'
function Log($m) { Add-Content -Path $Log -Encoding UTF8 -Value ("{0} {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m) }
function Lock($f) { try { $acl = Get-Acl $f; $acl.SetAccessRuleProtection($true, $false); $acl.Access | ForEach-Object { [void]$acl.RemoveAccessRule($_) }; $me = [System.Security.Principal.WindowsIdentity]::GetCurrent().Name; $acl.AddAccessRule((New-Object System.Security.AccessControl.FileSystemAccessRule($me, 'FullControl', 'Allow'))); Set-Acl $f $acl } catch {} }
function PingName { try { (Invoke-RestMethod -Uri "$Url/api/ping" -TimeoutSec 15).serverName } catch { '' } }
$authF = Join-Path $Dir 'auth'
function Post([string]$p, $obj) {
  $h = @{}
  if (Test-Path $authF) { $h['Authorization'] = 'Bearer ' + (Get-Content $authF -Raw).Trim() }
  $b = [Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Compress))
  try { $r = Invoke-WebRequest -Uri ($Url + $p) -Method Post -Headers $h -ContentType 'application/json' -Body $b -TimeoutSec 30 -UseBasicParsing; return [Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray()) }
  catch { $s = $_.Exception.Response; if ($s) { try { return (New-Object IO.StreamReader($s.GetResponseStream(), $utf8)).ReadToEnd() } catch {} }; return 'ERR ' + $_.Exception.Message }
}
if ($Pair) {
  $name = PingName; if (-not $name) { Write-Host "상황판($Url)에 닿지 않아요 — 상황판 접속 통로가 켜져 있는지 보세요"; exit 1 }
  if (Test-Path $authF) { Remove-Item $authF -Force }
  $out = Post '/api/runner/pair' @{ code = ($Pair -replace '[^A-Za-z0-9-]', ''); name = ($env:COMPUTERNAME -replace '[^A-Za-z0-9 ._-]', '') }
  $key = (($out -split "`n") | Where-Object { $_ -like 'KEY *' } | Select-Object -First 1) -replace '^KEY ', ''
  if (-not $key) { Write-Host "연결 못 함: $out"; exit 1 }
  [IO.File]::WriteAllText($authF, '', $utf8); Lock $authF; [IO.File]::WriteAllText($authF, $key, $utf8)   # 잠근 뒤 열쇠를 씀
  [IO.File]::WriteAllText((Join-Path $Dir 'server'), $name, $utf8); [IO.File]::WriteAllText($defF, $Url, $utf8)
  Write-Host "✅ 이 PC 를 상황판 «$name» 에 연결했어요"; Log "paired $Url"
}
function Hello($st) { if (Test-Path $authF) { Post '/api/runner/hello' @{ stage = $st } | Out-Null } }   # 상황판 💻 칸에 지금 단계를 알림
if ($Pair) { Hello 'paired' }
if (-not (Test-Path $authF)) { Write-Host '이 PC 가 아직 연결 안 됐어요 — 상황판 💻 칸 «이 컴퓨터 연결» 의 줄을 붙여 넣어 주세요'; exit 2 }
# Claude Code 준비 — 연결(코드는 10분·한 번)을 먼저 끝낸 뒤라, 깔고 로그인하는 데 시간이 걸려도 코드가 버려지지 않음
$lb = Join-Path $HOME '.local\bin'
function AddLb { if ((Test-Path (Join-Path $lb 'claude.exe')) -and ($env:Path -notlike "*$lb*")) { $env:Path = "$lb;$env:Path" } }
AddLb
if (-not (Get-Command claude -ErrorAction SilentlyContinue)) {
  Hello 'need-claude'
  Write-Host ''; Write-Host '이 PC 에 Claude Code(claude 명령)가 아직 없어요 — 크롬 일을 하려면 필요해요.'
  $yn = Read-Host '   지금 깔까요? (공식 설치 줄: irm https://claude.ai/install.ps1 | iex) [Y/n]'
  if ($yn -eq 'n' -or $yn -eq 'N') { Write-Host '   나중에 깔고 다시 같은 줄로 실행'; exit 1 }
  try { Invoke-RestMethod https://claude.ai/install.ps1 | Invoke-Expression } catch { Write-Host "❌ 설치가 안 됐어요: $($_.Exception.Message)"; exit 1 }
  AddLb
  if (-not (Get-Command claude -ErrorAction SilentlyContinue)) { Write-Host '❌ 깔았는데 claude 명령을 못 찾아요 — 새 PowerShell 창에서 다시 실행'; exit 1 }
  Write-Host '✅ Claude Code 를 깔았어요'
}
function LoggedIn { try { ((& claude auth status 2>$null) -join "`n") -match '"loggedIn":\s*true' } catch { $false } }
if (-not (LoggedIn)) {
  Hello 'need-login'
  Write-Host ''; Write-Host 'Claude Code 로그인이 필요해요 — 브라우저가 열리면 Claude 계정으로 로그인해 주세요(크롬 확장과 같은 계정).'
  & claude auth login
  if (-not (LoggedIn)) { Write-Host '❌ 로그인이 안 됐어요 — 다시 실행해 주세요'; exit 1 }
  Write-Host '✅ 로그인했어요'
}
$Want = (Get-Content (Join-Path $Dir 'server') -Raw).Trim()
Hello 'ready'
Write-Host ''; Write-Host '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'
Write-Host " ✅ 연결 완료 — 상황판 «$Want» 맨 위 «내 컴퓨터 크롬» 칸이"
Write-Host '    «🟢 연결됨 · 일 기다리는 중» 으로 바뀌어요'
Write-Host ' • 이 창은 닫지 마세요 (닫으면 일을 못 받아요 · 끄기: Ctrl+C)'
Write-Host ' • 크롬은 켜 두세요 · 일이 오면 여기서 y 를 눌러야 시작해요'
Write-Host '━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━'
Log "runner start $Url"
while ($true) {
  $now = PingName
  if ($now -ne $Want) { Write-Host "상황판 «$Want» 에 닿지 않아요 — 통로가 꺼졌는지 보세요 · 1분 뒤 다시"; if ($Once) { exit 1 }; Start-Sleep 60; continue }
  $out = Post '/api/runner/next' @{}
  if ($out.StartsWith('OFF')) { if ($Once) { Write-Host '상황판에서 내 컴퓨터 크롬이 꺼져 있어요'; exit 0 }; Start-Sleep 120; continue }
  if ($out.StartsWith('NONE')) { if ($Once) { Write-Host '기다리는 내 일이 없어요'; exit 0 }; Start-Sleep 60; continue }
  if ($out.StartsWith('GONE')) { Write-Host '이 PC 연결이 끊겼어요 — 다시 연결하려면 상황판 💻 칸 «이 컴퓨터 연결»'; Remove-Item $authF -Force; exit 2 }
  if (-not $out.StartsWith('JOB ')) { Write-Host ("상황판 답: " + $out.Substring(0, [Math]::Min(200, $out.Length)) + " — 1분 뒤 다시"); if ($Once) { exit 1 }; Start-Sleep 60; continue }
  $lines = $out -split "`n"; $sep = [Array]::IndexOf($lines, '---')
  if ($sep -lt 0) { Write-Host '받은 일 모양이 이상해요 — 1분 뒤 다시'; Start-Sleep 60; continue }
  $head = $lines[0..($sep - 1)]; $prompt = ($lines[($sep + 1)..($lines.Length - 1)]) -join "`n"
  $mid = ($head[0] -replace '^JOB ', '').Trim()
  if ($mid -notmatch '^mac[0-9a-z]+$') { Write-Host '일 번호가 이상해요 — 건너뜀'; Start-Sleep 60; continue }
  $title = ($head | Where-Object { $_ -like 'TITLE *' } | Select-Object -First 1) -replace '^TITLE ', ''
  $sites = ($head | Where-Object { $_ -like 'SITES *' } | Select-Object -First 1) -replace '^SITES ', ''
  $from = ($head | Where-Object { $_ -like 'FROM *' } | Select-Object -First 1) -replace '^FROM ', ''
  Write-Host ''; Write-Host "━━ 새 일: $title"; Write-Host "   올린 곳: $from"; Write-Host "   열 사이트: $sites"; Write-Host '   할 순서:'
  $head | Where-Object { $_ -like 'PLAN *' } | ForEach-Object { Write-Host ('     ' + ($_ -replace '^PLAN ', '')) }
  $yn = Read-Host '   이 PC 의 크롬으로 지금 할까요? [y 실행 / n 미룸]'
  $job = Join-Path $Dir $mid; New-Item -ItemType Directory -Force -Path $job | Out-Null
  function Finish($state, [string]$text) { if ($text.Length -gt 12000) { $text = $text.Substring(0, 12000) }; Post '/api/runner/done' @{ mid = $mid; state = $state; b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($text)) } | Out-Null }
  if ($yn -ne 'y' -and $yn -ne 'Y') { Finish 'held' '⏸ 내 컴퓨터에서 미룸'; Log "held $mid"; Write-Host '   미뤘어요(상황판 카드에서 «다시 보내기» 로 다시 받을 수 있어요)'; if ($Once) { exit 0 }; continue }
  $pf = Join-Path $job 'prompt.txt'; [IO.File]::WriteAllText($pf, $prompt, $utf8)
  $res = Join-Path $job 'result.txt'; $err = Join-Path $job 'err.txt'
  Log "start $mid"; Write-Host "   하는 중… (최대 $([int]($Limit/60))분 · 크롬 확장이 사이트 허락을 물으면 크롬에서 눌러 주세요)"
  $p = Start-Process -FilePath 'cmd.exe' -WorkingDirectory $job -NoNewWindow -PassThru -RedirectStandardInput $pf -RedirectStandardOutput $res -RedirectStandardError $err `
    -ArgumentList '/c', 'claude --chrome -p --allowedTools "mcp__claude-in-chrome" --disallowedTools "Bash,Write,Edit,NotebookEdit,WebFetch,PowerShell"'
  if (-not $p.WaitForExit($Limit * 1000)) { try { & taskkill /PID $p.Id /T /F | Out-Null } catch {} }
  $rc = $p.ExitCode
  $body = if (Test-Path $res) { [IO.File]::ReadAllText($res, $utf8) } else { '' }
  $first = (($body -split "`n") | Where-Object { $_.Trim() } | Select-Object -First 1)
  if ($rc -ne 0 -or -not $body.Trim()) {
    $state = 'fail'; $e = if (Test-Path $err) { [IO.File]::ReadAllText($err, $utf8) } else { '' }
    $send = "❌ 내 컴퓨터에서 실행 실패(끝 코드 $rc)`n" + $(if ($e.Length -gt 1500) { $e.Substring($e.Length - 1500) } else { $e })
  } else { $state = if ($first -match '⏸') { 'held' } elseif ($first -match '❌') { 'fail' } else { 'done' }; $send = $body }
  Finish $state $send
  Log "end $mid $state rc=$rc"; Write-Host "   끝: $state — $first"
  if ($Once) { exit 0 }
}
