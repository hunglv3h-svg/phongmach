# pnpm e2e (smoke, visit, offline, conflict) trên bản build như CI: vite preview 5391 (dist đã build), proxy /api -> BFF 8130.
param([Parameter(Mandatory)][string]$Out)
$ErrorActionPreference = 'Stop'
$Root = (Resolve-Path "$PSScriptRoot\..\..\..\..").Path
if (Get-NetTCPConnection -State Listen -LocalPort 5391 -ErrorAction SilentlyContinue) { throw 'cổng 5391 đang bận' }
$env:BFF_URL = 'http://127.0.0.1:8130'; $env:PREVIEW_PORT = '5391'
$cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/clinic-web preview --host 127.0.0.1 --strictPort *> '$PSScriptRoot\preview.log'"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', $cmd -WorkingDirectory $Root -WindowStyle Hidden -PassThru
"PREVIEW_WRAPPER_PID=$($p.Id)" | Set-Content "$PSScriptRoot\preview.pid"
$up = $false
for ($i = 0; $i -lt 60; $i++) {
  try { if ((Invoke-WebRequest 'http://127.0.0.1:5391/' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { $up = $true; break } } catch {}
  Start-Sleep 1
}
$code = -1
try {
  if (-not $up) { throw 'vite preview không lên trong 60 s' }
  Set-Location $Root
  $env:E2E_URL = 'http://127.0.0.1:5391'
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  $start = Get-Date
  "# HEAD=$(git -C $Root rev-parse HEAD) E2E_URL=$env:E2E_URL START=$($start.ToString('s'))" | Set-Content $Out -Encoding utf8
  pnpm e2e *>> $Out
  $code = $LASTEXITCODE
  "# E2E_EXIT=$code END=$((Get-Date).ToString('s')) DURATION_S=$([int]((Get-Date) - $start).TotalSeconds)" | Add-Content $Out -Encoding utf8
} finally {
  taskkill /T /F /PID $p.Id | Out-Null
  "E2E_EXIT=$code"
}
