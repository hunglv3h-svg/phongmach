# Launcher cho bản build (giống CI: vite build + preview) ở cổng riêng 5391, proxy /api -> BFF 8130.
Set-Location (Resolve-Path "$PSScriptRoot\..\..\..\..")
$env:BFF_URL = 'http://127.0.0.1:8130'
$env:PREVIEW_PORT = '5391'
$p = Start-Process pwsh -ArgumentList '-NoProfile', '-Command', "pnpm --filter @phongmach/clinic-web preview --host 127.0.0.1 --strictPort *> '$PSScriptRoot\preview.log'" -WindowStyle Hidden -PassThru
"PREVIEW_WRAPPER_PID=$($p.Id)" | Tee-Object -FilePath "$PSScriptRoot\preview.pid"
