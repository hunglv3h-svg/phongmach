# Launcher cho Vite dev của worktree này (cổng riêng 5390, proxy /api -> BFF 8130).
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..\..")
$env:BFF_URL = 'http://127.0.0.1:8130'
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', "pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5390 --strictPort *> '$PSScriptRoot\web.log'" -WindowStyle Hidden -PassThru
"WEB_WRAPPER_PID=$($p.Id)" | Tee-Object -FilePath "$PSScriptRoot\web.pid"
