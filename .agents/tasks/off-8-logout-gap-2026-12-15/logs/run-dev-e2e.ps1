# Một lượt e2e:conflict trên Vite dev (5390) của worktree này, BFF 8130 + Medplum 8303.
# Khởi động Vite dev mới, chờ 200, chạy e2e, dừng cả cây tiến trình Vite, kiểm cổng 5390 đã trống.
param([Parameter(Mandatory)][string]$Out, [string]$Tag = 'run')
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path "$PSScriptRoot\..\..\..\..").Path
if (Get-NetTCPConnection -State Listen -LocalPort 5390 -ErrorAction SilentlyContinue) { throw 'cổng 5390 đang bận' }
$env:BFF_URL = 'http://127.0.0.1:8130'
$cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5390 --strictPort *> '$PSScriptRoot\web-$Tag.log'"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', $cmd -WorkingDirectory $Root -WindowStyle Hidden -PassThru
"WEB_WRAPPER_PID=$($p.Id)" | Set-Content "$PSScriptRoot\web-$Tag.pid"
$up = $false
for ($i = 0; $i -lt 90; $i++) {
  try { if ((Invoke-WebRequest 'http://127.0.0.1:5390/' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $up = $true; break } } catch {}
  Start-Sleep 1
}
$code = -1
try {
  if (-not $up) { throw 'Vite dev không lên trong 90 s' }
  Set-Location $Root
  $env:E2E_URL = 'http://127.0.0.1:5390'
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  $start = Get-Date
  "# HEAD=$(git -C $Root rev-parse HEAD) E2E_URL=$env:E2E_URL START=$($start.ToString('s'))" | Set-Content $Out -Encoding utf8
  pnpm --filter @phongmach/clinic-web e2e:conflict *>> $Out
  $code = $LASTEXITCODE
  "# E2E_EXIT=$code END=$((Get-Date).ToString('s')) DURATION_S=$([int]((Get-Date) - $start).TotalSeconds)" | Add-Content $Out -Encoding utf8
} finally {
  taskkill /T /F /PID $p.Id | Out-Null
  for ($i = 0; $i -lt 20 -and (Get-NetTCPConnection -State Listen -LocalPort 5390 -ErrorAction SilentlyContinue); $i++) { Start-Sleep 1 }
  $busy = [bool](Get-NetTCPConnection -State Listen -LocalPort 5390 -ErrorAction SilentlyContinue)
  "E2E_EXIT=$code PORT5390_STILL_BUSY=$busy"
}
