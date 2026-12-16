# BFF riêng ở 127.0.0.1:8130 (AUTH_MODE=demo), trỏ Medplum riêng localhost:8303, chạy từ worktree PR #34 (off8-r3-verify).
# Đối số: hậu tố tên log/pid (ví dụ bff, run1). Mỗi lần khởi động dùng AUDIT_FILE mới.
param([string]$Tag = 'bff')
$Root = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify'
$Logs = "$Root\.agents\tasks\off-8-r3-verify-2026-12-11\logs"
Set-Location $Root
$env:MEDPLUM_URL = 'http://localhost:8303'
$env:AUTH_MODE = 'demo'; $env:PORT = '8130'; $env:OUTBOX_BASE_MS = '500'; $env:OUTBOX_CAP_MS = '2000'
New-Item -ItemType Directory -Force "$Root\services\bff\.data" | Out-Null
$env:AUDIT_FILE = "$Root\services\bff\.data\audit-e2e-$(Get-Date -Format yyyyMMddHHmmss).ndjson"
$cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/bff start *> '$Logs\bff-$Tag.log'"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', $cmd -WorkingDirectory $Root -WindowStyle Hidden -PassThru
"BFF_WRAPPER_PID=$($p.Id) AUDIT_FILE=$($env:AUDIT_FILE)" | Tee-Object -FilePath "$Logs\bff-$Tag.pid"
