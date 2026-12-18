# Chạy pnpm e2e trên bản build: BFF 8122 (Medplum dùng chung 8103, phòng khám demo của checkout gốc), vite preview 4185. Tự dừng đúng hai tiến trình mình mở.
$Root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $Root
foreach ($port in 8122, 4185) { if (Get-NetTCPConnection -State Listen -LocalPort $port -ErrorAction SilentlyContinue) { throw "cổng $port đang bận" } }
New-Item -ItemType Directory -Force services\bff\.data | Out-Null
$env:AUTH_MODE = 'demo'; $env:DEMO_AUTH = '1'; $env:PORT = '8122'; $env:OUTBOX_BASE_MS = '500'; $env:OUTBOX_CAP_MS = '2000'
$env:AUDIT_FILE = "$Root\services\bff\.data\audit-e2e-$(Get-Date -Format yyyyMMddHHmmss).ndjson"
$bff = Start-Process node -ArgumentList '--import', 'tsx', 'src/server.ts' -WorkingDirectory "$Root\services\bff" -RedirectStandardOutput "$Root\services\bff\.data\bff-e2e.log" -RedirectStandardError "$Root\services\bff\.data\bff-e2e.err" -WindowStyle Hidden -PassThru
$env:BFF_URL = 'http://127.0.0.1:8122'
$web = Start-Process node -ArgumentList 'node_modules\vite\bin\vite.js', 'preview', '--host', '127.0.0.1', '--port', '4185', '--strictPort' -WorkingDirectory "$Root\apps\clinic-web" -RedirectStandardOutput "$Root\services\bff\.data\web-e2e.log" -WindowStyle Hidden -PassThru
try {
  for ($i = 0; $i -lt 60; $i++) { try { if ((Invoke-WebRequest 'http://127.0.0.1:8122/api/health' -UseBasicParsing -TimeoutSec 3).StatusCode -eq 200) { break } } catch {}; Start-Sleep 1 }
  $env:E2E_URL = 'http://127.0.0.1:4185'
  pnpm e2e
  "exit=$LASTEXITCODE"
} finally {
  Stop-Process -Id $bff.Id, $web.Id -Force -ErrorAction SilentlyContinue
}
