# Launcher cho bản đối chứng cd12c7f (origin/main trước PR #35) trong worktree tạm ..\pre35-dev:
# BFF 8131 + Vite dev 5392, cùng Medplum riêng 8303 và cùng tệp phòng khám (đã chép).
$root = Resolve-Path "$PSScriptRoot\..\..\..\..\..\pre35-dev"
Set-Location $root
$env:MEDPLUM_URL = 'http://localhost:8303'
$env:AUTH_MODE = 'demo'; $env:PORT = '8131'; $env:OUTBOX_BASE_MS = '500'; $env:OUTBOX_CAP_MS = '2000'
New-Item -ItemType Directory -Force services\bff\.data | Out-Null
$env:AUDIT_FILE = "$root\services\bff\.data\audit-pre35-$(Get-Date -Format yyyyMMddHHmmss).ndjson"
$b = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', "pnpm --filter @phongmach/bff start *> '$PSScriptRoot\pre35-bff.log'" -WindowStyle Hidden -PassThru
$env:BFF_URL = 'http://127.0.0.1:8131'
$w = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', "pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5392 --strictPort *> '$PSScriptRoot\pre35-web.log'" -WindowStyle Hidden -PassThru
"PRE35_BFF_WRAPPER_PID=$($b.Id) PRE35_WEB_WRAPPER_PID=$($w.Id)" | Tee-Object -FilePath "$PSScriptRoot\pre35.pid"
