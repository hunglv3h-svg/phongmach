# BFF riêng ở 8130 (AUTH_MODE=demo, DEMO_AUTH=1, thử lại hộp thư đi nhanh như CI), trỏ Medplum riêng 8303.
# AUDIT_FILE mới mỗi lần khởi động: bài e2e đọc 50 dòng nhật ký gần nhất.
param([string]$Tag = 'bff')
$Root = (Resolve-Path "$PSScriptRoot\..\..\..\..").Path
Set-Location $Root
if (Get-NetTCPConnection -State Listen -LocalPort 8130 -ErrorAction SilentlyContinue) { throw 'cổng 8130 đang bận' }
$env:MEDPLUM_URL = 'http://localhost:8303'
$env:AUTH_MODE = 'demo'; $env:DEMO_AUTH = '1'; $env:PORT = '8130'; $env:OUTBOX_BASE_MS = '500'; $env:OUTBOX_CAP_MS = '2000'
New-Item -ItemType Directory -Force services\bff\.data | Out-Null
$env:AUDIT_FILE = "$Root\services\bff\.data\audit-e2e-$(Get-Date -Format yyyyMMddHHmmss).ndjson"
$cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/bff start *> '$PSScriptRoot\bff-$Tag.log'"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', $cmd -WorkingDirectory $Root -WindowStyle Hidden -PassThru
"BFF_WRAPPER_PID=$($p.Id)" | Tee-Object -FilePath "$PSScriptRoot\bff-$Tag.pid"
for ($i = 0; $i -lt 60; $i++) {
  try { if ((Invoke-WebRequest 'http://127.0.0.1:8130/api/health' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { 'BFF=200'; return } } catch {}
  Start-Sleep 1
}
throw "BFF không lên trong 60 s, xem $PSScriptRoot\bff-$Tag.log"
