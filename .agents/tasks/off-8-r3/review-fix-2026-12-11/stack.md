# Stack riêng cho phần sửa review PR #34 (OFF-8-R3)

Dựng 13/12/2026 khoảng 22:40 từ worktree `D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix` (nhánh `fix/off-8-r3-review`).
Không đụng: `phongmach-medplum` (8103), `ttchgis-*`, `runner-*`, `d61-redis`, worktree `.claude/worktrees/magical-kirch-214226`, `.worktrees/off8-r3-verify`, `.worktrees/dat-lich-e2e-s1`.

## Kiểm trước
- `docker ps -a`: không có container `phongmach-medplum-e2es1-*`; chỉ còn volume `phongmach-medplum-e2es1_{medplum-data,postgres-data}`.
- `Get-NetTCPConnection -State Listen -LocalPort 8303,8130,5390,4390,8111,4174`: trống.

## Thông số
| Thành phần | Giá trị |
|---|---|
| Medplum | `http://localhost:8303`, compose project `phongmach-medplum-e2es1`, cấu hình `infra/medplum/.stack-e2es1/` chép từ `.worktrees/off8-r3-verify` (gitignored, `infra/medplum/.gitignore:2`). Giới hạn đăng nhập mặc định (5/phút/IP) |
| Container | `phongmach-medplum-e2es1-medplum-server-1` (acdcdfb46a22), `-postgres-1` (6fdae00611a9), `-redis-1` (7166a6930766) |
| Seed | Không seed lại: dùng volume cũ và `services/bff/.demo-tenants.json` chép từ `off8-r3-verify` (gitignored, `.gitignore:8`). `SEED_PATIENTS=5` |
| BFF | `http://127.0.0.1:8130`, `AUTH_MODE=demo`, `MEDPLUM_URL=http://localhost:8303`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`. Wrapper pwsh **25384** (`logs/bff-bff.pid`), node nghe 8130: PID 35584. Log `logs/bff-bff.log` |
| Web dev | `http://127.0.0.1:5390` (`--strictPort`), mỗi lượt `run-dev-e2e.ps1` tự bật rồi tắt |
| Web preview | `http://127.0.0.1:4390` (`start-preview.ps1`), bật cho `pnpm e2e` rồi tắt |

## Kiểm sức khỏe
- `GET http://localhost:8303/healthcheck` → 200.
- `GET http://127.0.0.1:8130/api/health` → 200 `{"ok":true}`.
- `POST /api/session {"tenant":"noi-tong-quat","userId":"noi-doctor"}` → 200, role `doctor`.

## Lệnh
```powershell
$T = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix\.agents\tasks\off-8-r3\review-fix-2026-12-11\logs'
& "$T\start-medplum.ps1"                     # up + chờ healthcheck
& "$T\start-bff.ps1" -Tag bff                # BFF 8130
& "$T\run-dev-e2e.ps1" -Root 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix' -Log <log> -Tag <tag>
& "$T\start-preview.ps1" -Tag preview        # bản build 4390
```

## Tắt (chỉ những gì phiên này bật; để lại cho các lượt sau theo yêu cầu)
```powershell
taskkill /T /F /PID 25384                    # BFF
$R = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix'
docker compose -p phongmach-medplum-e2es1 --project-directory "$R\infra\medplum\.stack-e2es1" -f "$R\infra\medplum\docker-compose.yml" down   # giữ volume
```
