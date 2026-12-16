# Vite dev của worktree PR #34 (off8-r3-verify) ở 127.0.0.1:5390 (--strictPort), proxy /api -> BFF 127.0.0.1:8130.
# Đối số: hậu tố tên log/pid (ví dụ web, run1).
param([string]$Tag = 'web')
$Root = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify'
$Logs = "$Root\.agents\tasks\off-8-r3-verify-2026-12-11\logs"
Set-Location $Root
$env:BFF_URL = 'http://127.0.0.1:8130'
$cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5390 --strictPort *> '$Logs\web-$Tag.log'"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', $cmd -WorkingDirectory $Root -WindowStyle Hidden -PassThru
"WEB_WRAPPER_PID=$($p.Id)" | Tee-Object -FilePath "$Logs\web-$Tag.pid"
