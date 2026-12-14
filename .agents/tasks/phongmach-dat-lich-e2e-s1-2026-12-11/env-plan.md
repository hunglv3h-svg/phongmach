# Kế hoạch môi trường: e2e + integration cho đặt lịch/nhắc giờ (S1)

Worktree: `.worktrees/dat-lich-e2e-s1`, nhánh `test/dat-lich-e2e-s1` từ `origin/main` (`8053a29`, đã gồm merge PR #35 `feat/dat-lich-nhac-gio`).

## Hiện trạng máy (11/12/2026, trước khi dựng)

| Đang chạy (KHÔNG đụng) | Cổng |
|---|---|
| `phongmach-medplum` (stack dev dùng chung, dựng từ checkout gốc + worktree `dat-lich-nhac-gio`) | 8103 |
| `ttchgis-demo` | 5000, 5173–5177, 6379, 5432, 8080, 8090, 8093–8095, 8888, 9000–9001, 11434 |
| `ttchgis-bn-anh` | 5100, 5273, 5275, 5276, 5532, 6479, 8180, 8190, 8988, 9100–9101 |
| `runner` (CI runner) | không mở cổng |

Hậu quả: cổng mặc định của e2e (`5173`) và Medplum (`8103`) đều đã bị chiếm. 8110 (BFF mặc định) đang trống nhưng là cổng mặc định của `dev-up.sh` cho mọi worktree, và 8120 từng được một phiên trước dùng, nên không chọn hai cổng này.

## Repo hỗ trợ ghi đè

- Medplum: `docker compose -p <tên>` + `--project-directory <thư mục>` + `MEDPLUM_PORT` (trong `.env` do `setup.mjs --dir` sinh). Cùng mẫu với `infra/medplum/experiments/stack-do.mjs`.
- BFF: `PORT`, `MEDPLUM_URL`, `TENANTS_FILE`, `AUDIT_FILE`, `AUTH_MODE` (`services/bff/src/config.ts`).
- Web: `vite --port <p> --strictPort`, `BFF_URL` cho proxy `/api` (`apps/clinic-web/vite.config.ts`).
- e2e: `E2E_URL`. Integration + seed: `MEDPLUM_URL`, `MEDPLUM_ADMIN_EMAIL`/`MEDPLUM_ADMIN_PASSWORD`.

## Stack riêng (ĐÃ DỰNG, healthy)

| Thành phần | Giá trị |
|---|---|
| Compose project | `phongmach-medplum-e2es1` (volume `phongmach-medplum-e2es1_*`, mạng riêng) |
| Thư mục cấu hình | `infra/medplum/.stack-e2es1/` (`.env` + `config/medplum.config.json`, đã gitignore qua `infra/medplum/.gitignore`) |
| Medplum | `http://localhost:8303` (container vẫn nghe 8103 bên trong). Hạn mức đăng nhập GIỮ MẶC ĐỊNH (5 lần/phút/IP), không dùng `--no-rate-limits` |
| BFF | `http://127.0.0.1:8130`, `AUTH_MODE=demo` |
| Web (Vite dev) | `http://127.0.0.1:5390` (`--strictPort`) |
| Tệp phòng khám | `services/bff/.demo-tenants.json` của worktree này (mặc định, chỉ worktree này đọc) |
| Nhật ký truy cập | `AUDIT_FILE` mới mỗi lần chạy e2e (bài kiểm 50 dòng gần nhất bị nhiễu nếu dùng lại) |

Các cổng 8303, 8130, 5390 đã kiểm trống bằng `Get-NetTCPConnection -State Listen` và không nằm trong danh sách "bad ports" của chuẩn Fetch (undici chặn, ví dụ 4190).

Tài khoản siêu quản trị: `admin-credentials.mjs` chỉ tự tìm `infra/medplum/.env` và `experiments/.stack-do/.env`, nên phải truyền qua biến môi trường đọc từ `infra/medplum/.stack-e2es1/.env`. Cố ý KHÔNG đặt cấu hình ở `infra/medplum/.env` của worktree: nếu ai đó chạy `infra/dev-up.sh` hoặc `pnpm stack:up` ở đây, compose sẽ dùng tên project mặc định `phongmach-medplum` và tạo lại container của stack dùng chung.

## Lệnh (PowerShell, chạy ở gốc worktree)

```powershell
# Biến dùng chung cho mọi bước
$env:PATH = "C:\Program Files\Git\usr\bin;$env:PATH"        # openssl cho setup.mjs
$stackEnv = Get-Content infra/medplum/.stack-e2es1/.env | ConvertFrom-StringData
$env:MEDPLUM_URL = 'http://localhost:8303'
$env:MEDPLUM_ADMIN_EMAIL = $stackEnv.MEDPLUM_ADMIN_EMAIL
$env:MEDPLUM_ADMIN_PASSWORD = $stackEnv.MEDPLUM_ADMIN_PASSWORD
$C = @('compose','-p','phongmach-medplum-e2es1','--project-directory','infra/medplum/.stack-e2es1','-f','infra/medplum/docker-compose.yml')

# Dựng (đã làm): sinh cấu hình một lần rồi bật
#   $env:MEDPLUM_PORT='8303'; node infra/medplum/setup.mjs --dir infra/medplum/.stack-e2es1
docker @C up -d                                          # chờ http://localhost:8303/healthcheck = 200 (lần đầu ~4 phút)

# Dữ liệu demo cho e2e (hai phòng khám, 5 bệnh nhân mỗi phòng)
$env:SEED_PATIENTS = '5'; pnpm seed

# BFF (nền) và web (nền)
$env:AUTH_MODE='demo'; $env:PORT='8130'; $env:OUTBOX_BASE_MS='500'; $env:OUTBOX_CAP_MS='2000'
$env:AUDIT_FILE = "$PWD\services\bff\.data\audit-e2e-$(Get-Date -Format yyyyMMddHHmmss).ndjson"
pnpm --filter @phongmach/bff start                       # run_in_background
$env:BFF_URL = 'http://127.0.0.1:8130'
pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5390 --strictPort   # run_in_background

# Kiểm thử
pnpm typecheck; pnpm test
pnpm --filter @phongmach/bff test:integration            # dùng MEDPLUM_URL + admin env ở trên
$env:E2E_URL = 'http://127.0.0.1:5390'; pnpm e2e

# Tắt: CHỈ project của mình. Dừng BFF/web theo PID đã ghi khi khởi động (không pkill theo tên).
docker @C down                                           # giữ volume
docker @C down -v; Remove-Item -Recurse infra/medplum/.stack-e2es1   # xóa hẳn (chỉ khi xong việc)
```

## Lưu ý

- 429 từ Medplum (5 lần đăng nhập/phút/IP): chờ khoảng 65 giây rồi chạy lại suite bị ảnh hưởng, không sửa mã. Integration đăng nhập siêu quản trị một lần qua `global-setup.ts`, nhưng mỗi file còn đăng nhập tài khoản máy của tenant.
- Hạn mức tính theo IP của máy, nên các phiên khác gọi stack 8103 không dùng chung bộ đếm của stack 8303 (Redis riêng).
- Chromium: `%LOCALAPPDATA%\ms-playwright\chromium_headless_shell-1243` có sẵn; `e2e/browser.mjs` tự tìm.
- Không bao giờ chạy `docker compose down` không kèm `-p phongmach-medplum-e2es1`.
