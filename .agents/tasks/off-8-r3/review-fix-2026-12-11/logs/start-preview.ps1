# Bản build (vite preview) của worktree PR #34 ở 127.0.0.1:4390 (--strictPort), proxy /api -> BFF 127.0.0.1:8130. Như bước e2e của CI.
param([string]$Tag = 'preview')
$Root = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix'
$Logs = "$Root\.agents\tasks\off-8-r3\review-fix-2026-12-11\logs"
Set-Location $Root
$env:BFF_URL = 'http://127.0.0.1:8130'
$env:PREVIEW_PORT = '4390'
$cmd = "[Console]::OutputEncoding=[Text.Encoding]::UTF8; pnpm --filter @phongmach/clinic-web preview --host 127.0.0.1 --strictPort *> '$Logs\web-$Tag.log'"
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', $cmd -WorkingDirectory $Root -WindowStyle Hidden -PassThru
"WEB_WRAPPER_PID=$($p.Id)" | Tee-Object -FilePath "$Logs\web-$Tag.pid"

