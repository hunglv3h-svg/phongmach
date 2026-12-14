# Launcher BFF riêng ở 8130 (AUTH_MODE=demo) trỏ Medplum riêng 8303, dùng cho bước S1 (khởi động lại sau khi tạm gỡ/khôi phục bản sửa).
# Đối số: hậu tố tên log (ví dụ s1-red, s1-green).
param([string]$Tag = 'bff')
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..\..")
$env:MEDPLUM_URL = 'http://localhost:8303'
$env:AUTH_MODE = 'demo'; $env:PORT = '8130'; $env:OUTBOX_BASE_MS = '500'; $env:OUTBOX_CAP_MS = '2000'
$env:AUDIT_FILE = "$PWD\services\bff\.data\audit-e2e-$(Get-Date -Format yyyyMMddHHmmss).ndjson"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', "pnpm --filter @phongmach/bff start *> '$PSScriptRoot\bff-$Tag.log'" -WindowStyle Hidden -PassThru
"BFF_WRAPPER_PID=$($p.Id)" | Tee-Object -FilePath "$PSScriptRoot\bff-$Tag.pid"
