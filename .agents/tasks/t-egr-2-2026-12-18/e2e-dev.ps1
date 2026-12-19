# (T-EGR-2: bản của t-egr-2026-12-17, đổi cổng) Chạy `pnpm e2e` (smoke, visit, offline, conflict) N lần trên bản dev của worktree này: BFF 8630 (AUTH_MODE=demo, DEMO_AUTH=1,
# thử lại hộp thư đi nhanh như CI) + Vite dev 5690, trỏ Medplum riêng 8603 (stack.ps1, đã `pnpm seed`). Chỉ dừng cây tiến trình
# do chính script chạy. Kết quả mỗi lần ở e2e-<Tag>-<i>.txt.
param([int]$Runs = 3, [string]$Tag = 'run')
$Root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $Root
foreach ($port in 8630, 5690) { if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "cổng $port đang bận" } }
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$env:MEDPLUM_URL = 'http://localhost:8603'
$env:AUTH_MODE = 'demo'; $env:DEMO_AUTH = '1'; $env:PORT = '8630'; $env:OUTBOX_BASE_MS = '500'; $env:OUTBOX_CAP_MS = '2000'
New-Item -ItemType Directory -Force services\bff\.data | Out-Null
$env:AUDIT_FILE = "$Root\services\bff\.data\audit-e2e-$(Get-Date -Format yyyyMMddHHmmss).ndjson"
$bff = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/bff start *> '$PSScriptRoot\bff-$Tag.log.txt'" -WorkingDirectory $Root -WindowStyle Hidden -PassThru
$env:BFF_URL = 'http://127.0.0.1:8630'
$web = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5690 --strictPort *> '$PSScriptRoot\web-$Tag.log.txt'" -WorkingDirectory $Root -WindowStyle Hidden -PassThru
try {
  $ok = $false
  for ($i = 0; $i -lt 120; $i++) {
    try { if ((Invoke-WebRequest 'http://127.0.0.1:8630/api/health' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200 -and (Invoke-WebRequest 'http://127.0.0.1:5690/' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $ok = $true; break } } catch {}
    Start-Sleep 1
  }
  if (-not $ok) { throw 'BFF 8630 hoặc Vite 5690 không lên trong 120 s' }
  $env:E2E_URL = 'http://127.0.0.1:5690'
  for ($n = 1; $n -le $Runs; $n++) {
    $out = "$PSScriptRoot\e2e-$Tag-$n.txt"
    "# HEAD=$(git rev-parse HEAD) E2E_URL=$env:E2E_URL MEDPLUM_URL=$env:MEDPLUM_URL START=$((Get-Date).ToString('s'))" | Set-Content $out -Encoding utf8
    pnpm e2e 2>&1 | Out-File -Append -Encoding utf8 $out
    $code = $LASTEXITCODE
    "# E2E_EXIT=$code END=$((Get-Date).ToString('s'))" | Add-Content $out -Encoding utf8
    "lần $n E2E_EXIT=$code"
    Start-Sleep 15
  }
} finally {
  foreach ($p in $bff, $web) { taskkill /T /F /PID $p.Id 2>&1 | Out-Null }
}
