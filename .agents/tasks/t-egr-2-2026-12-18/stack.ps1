# Medplum riêng cho T-EGR-2 (18/12/2026): compose project phongmach-medplum-egr2, cổng 8603, cấu hình ở
# infra/medplum/.stack-egr2 (.env và config/ bị .gitignore loại). Không đụng stack dùng chung 8103 hay stack của phiên khác.
#   -Down  tắt stack và xóa volume của project này (chỉ project này).
#   -Compose <tệp>  dùng tệp compose khác (bản đột biến); mặc định infra/medplum/docker-compose.yml.
#   -EgressDir <thư mục>  thư mục squid.conf + allowlist.txt (bản đột biến); mặc định infra/medplum/egress.
param([switch]$Down, [string]$Compose, [string]$EgressDir)
$Root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $Root
$Dir = "$Root\infra\medplum\.stack-egr2"
if (-not $Compose) { $Compose = "$Root\infra\medplum\docker-compose.yml" }
$env:MEDPLUM_EGRESS_DIR = if ($EgressDir) { $EgressDir } else { "$Root\infra\medplum\egress" }
$C = @('compose', '-p', 'phongmach-medplum-egr2', '--project-directory', $Dir, '-f', $Compose)
if ($Down) { docker @C down -v; if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force $Dir }; return }
if (-not (Test-Path "$Dir\.env")) {
  $env:PATH = "C:\Program Files\Git\usr\bin;$env:PATH"  # openssl cho setup.mjs
  $env:MEDPLUM_PORT = '8603'
  node infra/medplum/setup.mjs --dir $Dir
}
docker @C up -d --force-recreate --remove-orphans 2>&1 | Select-Object -Last 3
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 480) {
  try { if ((Invoke-WebRequest http://localhost:8603/healthcheck -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { "HEALTH=200 sau $([int]((Get-Date) - $t0).TotalSeconds) s"; break } } catch {}
  Start-Sleep 5
}
