# Medplum riêng cho SYNC-PAR: compose project phongmach-medplum-syncpar, cổng 8403, cấu hình infra/medplum/.stack-syncpar (bị .gitignore loại).
# Không đụng stack dùng chung phongmach-medplum (8103). Chép từ .agents/tasks/off-8-logout-gap-2026-12-15/logs/start-medplum.ps1 (PR #43).
#   -Down  tắt stack và xóa volume của project này (chỉ project này).
param([switch]$Down)
$Root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $Root
$Dir = "$Root\infra\medplum\.stack-syncpar"
$C = @('compose', '-p', 'phongmach-medplum-syncpar', '--project-directory', $Dir, '-f', "$Root\infra\medplum\docker-compose.yml")
if ($Down) { docker @C down -v; if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force $Dir }; return }
if (-not (Test-Path "$Dir\.env")) {
  $env:PATH = "C:\Program Files\Git\usr\bin;$env:PATH"  # openssl cho setup.mjs
  $env:MEDPLUM_PORT = '8403'
  node infra/medplum/setup.mjs --dir $Dir
}
docker @C up -d
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 600) {
  try { if ((Invoke-WebRequest http://localhost:8403/healthcheck -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { "HEALTH=200 sau $([int]((Get-Date) - $t0).TotalSeconds) s"; break } } catch {}
  Start-Sleep 5
}
