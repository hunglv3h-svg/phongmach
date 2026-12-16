# Khe đăng xuất chủ động và nhánh token cũ của bộ xử lý 401 (hai điểm LOW còn lại của review PR #34)

Nhánh `fix/off-8-logout-gap` từ `origin/main` = `a29a82e`. Ngày chạy 15/12/2026, Windows, pnpm 12.8.1, vitest 5.0.3.

## Lỗi

`App.logout()` chờ `api.logout(token)` rồi mới `update(undefined)`, còn `engine.stop()` chỉ chạy khi `OfflineProvider` gỡ.
Trong khe đó máy chủ đã thu hồi token, một lượt gửi (hoặc lần tải hàng chờ) nhận 401, và bộ xử lý 401 thấy token còn khớp
nên đặt `expired` sau khi `logout` đã xóa nó: màn hình đăng nhập báo "Phiên đã hết hạn" sau một lần đăng xuất chủ động.
Dữ liệu không hỏng (bộ máy tự tạm dừng khi gặp 401, không đụng tới mục nào).

## Sửa

`logout()` ghi token vào `revoking` trước khi gọi `api.logout`; bộ xử lý 401 bỏ qua token đó (`fix.diff`). Sửa ở bộ xử lý
vì mọi 401 (bộ máy đồng bộ, hàng chờ, nạp trước) đều đi qua nó; chỉ dừng bộ máy thì 401 từ lần tải hàng chờ vẫn lọt qua.

## Bài kiểm

`apps/clinic-web/src/App.test.tsx` render `App` thật với `fetch` giả; kho trên máy, `OfflineProvider` và `Shell` là bản rỗng.
401 đi đúng đường `api.ts` → `setUnauthorizedHandler` → bộ xử lý của App.

| Bài | Trước khi sửa (`a29a82e` + bài kiểm) | Sau khi sửa | Đột biến: bỏ dòng so token |
|---|---|---|---|
| 1. Bỏ qua 401 mang token cũ; đối chứng: 401 token hiện tại thì báo hết phiên | ✓ (nhánh đã có từ #34) | ✓ | ✗ |
| 2. Đăng xuất chủ động: 401 của token đang thu hồi không báo hết phiên | ✗ `session-expired` hiện | ✓ | ✗ |

Tệp: `unit-red.txt` (1 đỏ, 1 xanh), `unit-green.txt` (2/2), `unit-mutation-token-guard.txt` (0/2: bài 1 bắt được khi bỏ
`if (a?.token !== token) return;`).

## Bộ đầy đủ

| Lệnh | Kết quả | Tệp |
|---|---|---|
| `pnpm typecheck` | exit 0 | `typecheck.txt` |
| `pnpm test` | exit 0: node:test 7/7; clinic-web 22 tệp, 293/293; bff unit 18 tệp, 215/215; các gói 54 + 16 + 28 + 145 + 4 + 13 | `test.txt` |

## e2e trên Medplum thật (16/12/2026, HEAD `4936272`)

Stack riêng, dựng bằng `logs/start-medplum.ps1 -Seed`: compose project `phongmach-medplum-e2es1`, Medplum `localhost:8303`
(hạn mức đăng nhập mặc định 5 lần/phút/IP, healthy sau 284 s), seed `SEED_PATIENTS=5` (exit 0). BFF `127.0.0.1:8130`
(`logs/start-bff.ps1`: `AUTH_MODE=demo`, `DEMO_AUTH=1`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`, `AUDIT_FILE` mới).
Không đụng `phongmach-medplum` (8103), `ttchgis-*`, `gs5log-*`, `runner-*`. Không gặp HTTP 429 lần nào.

`e2e:conflict` trên Vite dev (`logs/run-dev-e2e.ps1`: Vite dev mới ở 5390 mỗi lượt, dừng cả cây sau lượt, cách nhau 60 s):

| Lượt | Kết quả | Bước 13 (401 đúng lúc ký) | Thời gian | Tệp |
|---|---|---|---|---|
| 1 | Đạt 14/14, exit 0 | ✓ | 32 s | `dev-conflict-run1.txt` |
| 2 | Đạt 14/14, exit 0 | ✓ | 34 s | `dev-conflict-run2.txt` |
| 3 | Đạt 14/14, exit 0 | ✓ | 27 s | `dev-conflict-run3.txt` |
| 4 | Đạt 14/14, exit 0 | ✓ | 27 s | `dev-conflict-run4.txt` |
| 5 | Đạt 14/14, exit 0 | ✓ | 31 s | `dev-conflict-run5.txt` |

`pnpm e2e` trên bản build như CI (`vite build` rồi `vite preview` ở 5391, `logs/run-build-e2e.ps1`): exit 0, **75/75**
(smoke 13/13, visit 30/30, offline 18/18, conflict 14/14), 134 s. Tệp: `build-e2e.txt`.

Stack đã tắt và xóa volume sau khi chạy (`logs/start-medplum.ps1 -Down`).
