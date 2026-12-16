# Medplum riêng cho PR #43: compose project phongmach-medplum-e2es1, cổng máy chủ 8303, cấu hình infra/medplum/.stack-e2es1
# (bị .gitignore loại). Hạn mức đăng nhập giữ mặc định (5 lần/phút/IP). Không đụng stack dùng chung phongmach-medplum (8103).
#   -Seed  chạy thêm pnpm seed (SEED_PATIENTS=5), ghi services/bff/.demo-tenants.json của worktree này.
#   -Down  tắt stack và xóa volume của project này (chỉ project này).
param([switch]$Seed, [switch]$Down)
$Root = (Resolve-Path "$PSScriptRoot\..\..\..\..").Path
Set-Location $Root
$Dir = "$Root\infra\medplum\.stack-e2es1"
$C = @('compose', '-p', 'phongmach-medplum-e2es1', '--project-directory', $Dir, '-f', "$Root\infra\medplum\docker-compose.yml")
# Chỉ xóa cấu hình (mật khẩu khớp volume) khi compose đã gỡ xong volume.
if ($Down) { docker @C down -v; if ($LASTEXITCODE -eq 0) { Remove-Item -Recurse -Force $Dir }; return }
if (-not (Test-Path "$Dir\.env")) {
  $env:PATH = "C:\Program Files\Git\usr\bin;$env:PATH"  # openssl cho setup.mjs
  $env:MEDPLUM_PORT = '8303'
  node infra/medplum/setup.mjs --dir $Dir
}
docker @C up -d
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 480) {
  try { if ((Invoke-WebRequest http://localhost:8303/healthcheck -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { "HEALTH=200 sau $([int]((Get-Date) - $t0).TotalSeconds) s"; break } } catch {}
  Start-Sleep 5
}
if ($Seed) {
  $s = Get-Content "$Dir\.env" | ConvertFrom-StringData
  $env:MEDPLUM_URL = 'http://localhost:8303'
  $env:MEDPLUM_ADMIN_EMAIL = $s.MEDPLUM_ADMIN_EMAIL; $env:MEDPLUM_ADMIN_PASSWORD = $s.MEDPLUM_ADMIN_PASSWORD
  $env:SEED_PATIENTS = '5'
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  pnpm seed 2>&1 | Out-File -Encoding utf8 "$PSScriptRoot\seed.log"
  "SEED_EXIT=$LASTEXITCODE"
}
