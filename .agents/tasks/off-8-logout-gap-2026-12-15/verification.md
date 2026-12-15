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
