# Bộ kiểm thử đầy đủ trên đầu PR #34 (OFF-8-R3), 13/12/2026

Worktree `D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify`, HEAD tách rời `9a3bb3ffcd6d8fec6ff41d4020fb5eaf79eb8906` (= `origin/fix/off-8-r3`).

Kiểm trước khi chạy: `git status --porcelain` chỉ có `?? .agents/tasks/off-8-r3-verify-2026-12-11/` (thư mục bằng chứng chưa theo dõi). Bước đột biến trước đã khôi phục cây (xem `mutation.md`), nên không phải khôi phục gì thêm. Sau khi chạy xong, `git status` vẫn như vậy. Không sửa mã, không bỏ qua hay tắt bài kiểm thử nào.

Stack riêng (xem `stack.md`): Medplum `http://localhost:8303` (compose `phongmach-medplum-e2es1`), BFF `127.0.0.1:8130`. Không dùng stack chung 8103. Không gặp HTTP 429 ở lần chạy nào.

## Kết quả

| # | Lệnh | Mã thoát | Đạt | Trượt | Bỏ qua | Log |
|---|---|---|---|---|---|---|
| 1 | `pnpm typecheck` | 0 | 8/8 gói `tsc` xong, 0 `error TS` | 0 | 0 | `full-typecheck.log` |
| 2 | `pnpm test` | 0 | 720 (node:test 7; vitest 713) | 0 | 0 | `full-test.log` |
| 3 | `pnpm --filter @phongmach/bff test:integration` (`MEDPLUM_URL=http://localhost:8303`) | 0 | 105 (6 tệp) | 0 | 0 | `full-integration.log` |
| 4 | `pnpm e2e` trên bản build (`vite preview`), `E2E_URL=http://127.0.0.1:4390` | 0 | 72 bước (13 + 29 + 16 + 14) | 0 | 0 | `full-e2e-run1.log` |

### Chi tiết `pnpm test`

| Phần | Đạt |
|---|---|
| `node --test scripts/*.test.mjs infra/medplum/*.test.mjs` | 7 (skipped 0, todo 0, cancelled 0) |
| `packages/fhir-vn-model` | 54 |
| `packages/catalogs` | 16 |
| `packages/rules` | 28 |
| `packages/clinical` | 144 |
| `packages/print` | 4 |
| `packages/trial` | 13 |
| `apps/clinic-web` | 251 (20 tệp) |
| `services/bff` (`test/unit`) | 203 (16 tệp) |

### Chi tiết `pnpm e2e`

| Bài | Đạt |
|---|---|
| `e2e` (`smoke.mjs`) | 13/13 |
| `e2e:visit` (`visit.mjs`) | 29/29 |
| `e2e:offline` (`offline-sign.mjs`) | 16/16 |
| `e2e:conflict` (`offline-conflict.mjs`) | 14/14, gồm bước 13 "401 đúng lúc ký (OFF-8)" |

Tổng thời gian `pnpm e2e`: 123 s. Trong log có 72 dòng `✓` và 0 dòng `✗`.

## Cách chạy

### 3. Kiểm thử tích hợp

```powershell
# Tài khoản siêu quản trị đọc từ infra/medplum/.stack-e2es1/.env (không in ra). admin-credentials.mjs không tự tìm tệp này.
$env:MEDPLUM_ADMIN_EMAIL = '<từ .stack-e2es1/.env>'; $env:MEDPLUM_ADMIN_PASSWORD = '<từ .stack-e2es1/.env>'
$env:MEDPLUM_URL = 'http://localhost:8303'
pnpm --filter @phongmach/bff test:integration
```

### 4. e2e trên bản build, theo job `e2e` của `.github/workflows/ci.yml`

CI làm: `pnpm --filter @phongmach/clinic-web build`, chạy BFF (`AUTH_MODE=demo DEMO_AUTH=1 OUTBOX_BASE_MS=500 OUTBOX_CAP_MS=2000 pnpm start`) và `pnpm preview`, rồi lần lượt `e2e`, `e2e:visit`, `e2e:offline`, `e2e:conflict`. Đây đúng là bốn lệnh mà `pnpm e2e` gọi. Ở máy này đổi cổng để tránh stack chung:

1. Dừng BFF cũ (wrapper 40484) và khởi động BFF mới từ cây sạch: `logs/start-bff.ps1 -Tag full`. Wrapper PID 42540, `AUDIT_FILE=services/bff/.data/audit-e2e-20261213103710.ndjson`, `/api/health` trả 200 sau 1 s. Script dùng `AUTH_MODE=demo`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`, `MEDPLUM_URL=http://localhost:8303`, `PORT=8130`. Script không đặt `DEMO_AUTH=1`. Theo `services/bff/src/config.ts`, `AUTH_MODE=demo` thay cho biến cũ này.
2. `pnpm --filter @phongmach/clinic-web build`: mã thoát 0 (`full-web-build.log`).
3. `logs/start-preview.ps1 -Tag preview-full`: chạy `vite preview --host 127.0.0.1 --strictPort` với `PREVIEW_PORT=4390` và `BFF_URL=http://127.0.0.1:8130`. `/` trả 200 và `/api/health` qua proxy trả `{"ok":true}`.
4. `$env:E2E_URL='http://127.0.0.1:4390'; $env:MEDPLUM_URL='http://localhost:8303'` (cùng tài khoản siêu quản trị như ở bước 3), rồi `pnpm e2e`.

Bài `pnpm e2e:cycles` và `pnpm demo:rehearsal` của CI không nằm trong `pnpm e2e`, nên không chạy ở đây. Hai bài này tự dựng BFF và bản build ở các cổng cố định 8111/4174 và 8114/4175.

## Trạng thái sau khi chạy

- Đã dừng `vite preview` 4390 (`taskkill /T /F /PID 22548`). Cổng 4390 đã trống.
- BFF 8130 (wrapper **42540**, thay cho 40484 trong `stack.md`) và Medplum 8303 vẫn chạy. Tắt BFF bằng `taskkill /T /F /PID 42540`, Medplum theo `stack.md`.
