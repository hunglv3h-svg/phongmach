# Một lượt e2e:conflict trên Vite dev (5390) của worktree cho trước, BFF 8130 + Medplum 8303 dùng chung (stack.md).
# Khởi động dev server mới, chờ 200, chạy e2e, dừng dev server (cả cây), kiểm cổng 5390 đã trống.
param([Parameter(Mandatory)][string]$Root, [Parameter(Mandatory)][string]$Log, [string]$Tag = 'run')
$ErrorActionPreference = 'Stop'
$Logs = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix\.agents\tasks\off-8-r3\review-fix-2026-12-11\logs'
if (Get-NetTCPConnection -State Listen -LocalPort 5390 -ErrorAction SilentlyContinue) { throw 'cổng 5390 đang bận' }
$env:BFF_URL = 'http://127.0.0.1:8130'
$cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5390 --strictPort *> '$Logs\web-$Tag.log'"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', $cmd -WorkingDirectory $Root -WindowStyle Hidden -PassThru
"WEB_WRAPPER_PID=$($p.Id) ROOT=$Root" | Set-Content "$Logs\web-$Tag.pid"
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
  $start = Get-Date
  "# ROOT=$Root HEAD=$(git -C $Root rev-parse HEAD) E2E_URL=$env:E2E_URL START=$($start.ToString('s'))" | Set-Content $Log -Encoding utf8
  pnpm --filter @phongmach/clinic-web e2e:conflict *>> $Log
  $code = $LASTEXITCODE
  "# E2E_EXIT=$code END=$((Get-Date).ToString('s')) DURATION_S=$([int]((Get-Date) - $start).TotalSeconds)" | Add-Content $Log -Encoding utf8
} finally {
  taskkill /T /F /PID $p.Id | Out-Null
  for ($i = 0; $i -lt 20 -and (Get-NetTCPConnection -State Listen -LocalPort 5390 -ErrorAction SilentlyContinue); $i++) { Start-Sleep 1 }
  $busy = [bool](Get-NetTCPConnection -State Listen -LocalPort 5390 -ErrorAction SilentlyContinue)
  "E2E_EXIT=$code PORT5390_STILL_BUSY=$busy"
}

