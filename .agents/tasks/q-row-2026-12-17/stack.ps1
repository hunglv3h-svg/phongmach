# Medplum riêng cho Q-ROW / T-IDEM-2b / T-EGR (17/12/2026): compose project phongmach-medplum-qrow, cổng 8503, cấu hình
# infra/medplum/.stack-qrow (.env và config/ bị .gitignore loại). Dựng vì stack dùng chung 8103 không trả lời (healthcheck 000)
# lúc 13:23 UTC. Không đụng phongmach-medplum (8103) hay phongmach-medplum-syncpar (8403) của phiên khác.
#   Dùng: MEDPLUM_URL=http://localhost:8503, MEDPLUM_ADMIN_EMAIL/PASSWORD đọc từ .env của thư mục trên (run.sh, không in ra).
#   -Down  tắt stack và xóa volume của project này (chỉ project này).
param([switch]$Down)
$Root = (Resolve-Path "$PSScriptRoot\..\..\..").Path
Set-Location $Root
$Dir = "$Root\infra\medplum\.stack-qrow"
$env:MEDPLUM_EGRESS_DIR = "$Root\infra\medplum\egress"  # T-EGR-2: compose có proxy egress, tệp cấu hình theo đường dẫn tuyệt đối
$C = @('compose', '-p', 'phongmach-medplum-qrow', '--project-directory', $Dir, '-f', "$Root\infra\medplum\docker-compose.yml")
if ($Down) { docker @C down -v; if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force $Dir }; return }
if (-not (Test-Path "$Dir\.env")) {
  $env:PATH = "C:\Program Files\Git\usr\bin;$env:PATH"  # openssl cho setup.mjs
  $env:MEDPLUM_PORT = '8503'
  node infra/medplum/setup.mjs --dir $Dir
}
docker @C up -d
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 480) {
  try { if ((Invoke-WebRequest http://localhost:8503/healthcheck -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { "HEALTH=200 sau $([int]((Get-Date) - $t0).TotalSeconds) s"; break } } catch {}
  Start-Sleep 5
}
