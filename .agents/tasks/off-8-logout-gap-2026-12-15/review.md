# Review độc lập PR #43 (16/12/2026, `/code-review high 43` trên `a192418`)

7 phát hiện: 1 important, 1 có từ trước (pre_existing), 5 nit.

| # | Mức | Phát hiện | Xử lý |
|---|---|---|---|
| 1 | important | `api.logout` không có thời hạn. Nếu máy chủ đã thu hồi phiên mà phản hồi bị mất, mọi 401 của token đó bị bỏ qua (do bản sửa) và người dùng kẹt ở màn hình chính. Trước PR, 401 đầu tiên còn đưa người dùng ra màn hình đăng nhập | **Đã sửa**: `api.logout` hủy sau `LOGOUT_TIMEOUT_MS` = 5 s (`AbortController` + `setTimeout`, để bài kiểm điều khiển được đồng hồ; `AbortSignal.timeout` không bị vitest giả). Bài mới "máy chủ không trả lời lệnh thu hồi phiên": ĐỎ trước khi nối thời hạn (`review-fix-red.txt`), XANH sau (`review-fix-green.txt`) |
| 2 | nit | Chú thích trong `logout()` nói chế độ demo không có route logout; thật ra route có, chỉ trả `ok`, không thu hồi | **Đã sửa** chú thích |
| 3 | nit | Khe đăng xuất chỉ có ở chế độ real (demo không thu hồi token), nên e2e (cục bộ và CI, đều demo) không đi qua nó; bài đơn vị chỉ thử `keep=false` | **Đã sửa một phần**: bài 2 chạy cả `keep=false` và `keep=true`. Chưa có e2e chế độ real: ghi nhận là giới hạn |
| 4 | pre_existing | `store.destroy()` chạy khi `OfflineProvider` còn gắn, không chờ khóa đồng bộ như `closeAfterSync` | **Không sửa ở PR này** (có từ trước; `keep=false` chỉ có khi không còn mục chờ) |
| 5 | nit | `start-medplum.ps1 -Down` xóa cấu hình dù `compose down -v` hỏng | **Đã sửa**: chỉ xóa khi exit 0 |
| 6 | nit | `start-bff.ps1` im lặng khi BFF không lên | **Đã sửa**: `throw` sau 60 s |
| 7 | nit | Báo cáo `off-8-r3-verify-2026-12-11` dẫn tới đường dẫn worktree cũ và các tệp `.log` không có trong git | **Không sửa**: báo cáo của phiên khác, giữ nguyên; mô tả PR đã ghi rõ |

Sau khi sửa: `pnpm typecheck` exit 0 (`review-fix-typecheck.txt`); `pnpm test` exit 0, clinic-web 22 tệp 295/295,
bff unit 215/215, node:test 7/7, các gói còn lại 260/260 (`review-fix-test.txt`).

e2e không chạy lại cục bộ: thay đổi chỉ thêm thời hạn 5 s cho `POST /api/session/logout`, mà ở chế độ demo route này trả
ngay. Các đường đăng xuất có e2e (`e2e:offline` nút `logout-keep`, `demo:rehearsal` đăng xuất 5 lần) chạy trên CI.
