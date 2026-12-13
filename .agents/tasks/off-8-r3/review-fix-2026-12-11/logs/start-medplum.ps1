# Medplum riêng: compose project phongmach-medplum-e2es1, host port 8303, cấu hình infra/medplum/.stack-e2es1 (gitignored,
# chép từ worktree dat-lich-e2e-s1 để khớp mật khẩu với volume phongmach-medplum-e2es1_* đã có).
# -Seed: chạy thêm pnpm seed (SEED_PATIENTS=5), ghi services/bff/.demo-tenants.json của worktree này.
param([switch]$Seed)
$Root = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix'
$Logs = "$Root\.agents\tasks\off-8-r3\review-fix-2026-12-11\logs"
Set-Location $Root
$C = @('compose', '-p', 'phongmach-medplum-e2es1', '--project-directory', "$Root\infra\medplum\.stack-e2es1", '-f', "$Root\infra\medplum\docker-compose.yml")
docker @C up -d
$t0 = Get-Date
while (((Get-Date) - $t0).TotalSeconds -lt 360) {
  try { if ((Invoke-WebRequest http://localhost:8303/healthcheck -UseBasicParsing -TimeoutSec 5).StatusCode -eq 200) { "HEALTH=200"; break } } catch {}
  Start-Sleep 5
}
if ($Seed) {
  $s = Get-Content "$Root\infra\medplum\.stack-e2es1\.env" | ConvertFrom-StringData
  $env:MEDPLUM_URL = 'http://localhost:8303'
  $env:MEDPLUM_ADMIN_EMAIL = $s.MEDPLUM_ADMIN_EMAIL; $env:MEDPLUM_ADMIN_PASSWORD = $s.MEDPLUM_ADMIN_PASSWORD
  $env:SEED_PATIENTS = '5'
  [Console]::OutputEncoding = [Text.Encoding]::UTF8
  pnpm seed 2>&1 | Out-File -Encoding utf8 "$Logs\seed.log"
  "SEED_EXIT=$LASTEXITCODE"
}

