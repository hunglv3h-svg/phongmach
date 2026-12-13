# Đóng kho sau lượt đồng bộ khi 401 lúc ký, và chặn lượt gửi cũ sau đăng xuất (PR #34, OFF-8-R3)

PR #34 sửa rủi ro còn lại 3 của OFF-8: 401 đúng lúc "Ký & In" làm giao diện về màn hình đăng nhập và đóng kho trên máy trước khi bộ máy đồng bộ kịp chuyển mục sang dạng ngoại tuyến, nên bác sĩ không có tờ đơn nào. Cách sửa: `useLocalStore` là nơi duy nhất đóng kho khi phiên kết thúc, và đóng qua `closeAfterSync`, tức chờ cùng khóa đồng bộ với bộ máy. Vòng sửa sau review #34 đóng cả bốn phát hiện của lượt trước: lượt gửi kiểm lại `stopped` và phiên trước mỗi mục, bộ xử lý 401 nhận token của yêu cầu để 401 của phiên cũ không đăng xuất phiên mới, kho bị đóng cưỡng bức sau `STALL_MS` (20 s) nếu lượt gửi treo, và lời xin khóa bị từ chối vẫn đóng kho mà không để lời hứa bị bỏ rơi. Mỗi bản sửa có bài ĐỎ trước khi sửa và XANH sau khi sửa, có log; đột biến M1 (đóng kho ngay) làm đỏ cả bài unit lẫn `e2e:conflict` bước 13.

Watch for: còn một khe nhỏ có từ trước PR này, nằm giữa lúc `api.logout` thu hồi phiên và lúc bộ máy dừng, có thể làm màn hình đăng nhập báo "Phiên đã hết hạn" sau một lần đăng xuất chủ động (likely, không chặn). Nhánh "token không khớp" của bộ xử lý 401 trong `App.tsx` chưa có bài nào kiểm (confirmed, không chặn).

**Verdict**: APPROVED

## High-level view

Kho của người vừa hết phiên giờ sống tới khi lượt đồng bộ đang chạy nhả khóa. Thời gian sống dài hơn này là nguồn của các phát hiện lượt trước, và vòng sửa này chặn chúng ở cả hai phía. Phía bộ máy: `runOnce` kiểm `this.stopped` và `sameSession(s)` ngay trước mỗi lần gửi, nên sau `stop()` nhiều nhất chỉ còn đúng yêu cầu đang bay. `settleFocus` vẫn chạy sau vòng lặp, nên việc chuyển mục đang ký sang dạng ngoại tuyến (OFF-8) không đổi. Phía giao diện: `setUnauthorizedHandler` nhận token của yêu cầu bị 401, và `App` bỏ qua 401 không mang token hiện tại.

Thời gian sống của kho có trần. `closeAfterSync` chạy đua giữa lời xin khóa và một hẹn giờ 20 s, có cờ để chỉ đóng một lần, và xóa hẹn giờ khi lời xin khóa xong. Lời xin khóa bị từ chối thì `closeAfterSync` từ chối theo, và `useLocalStore` bắt lỗi rồi đóng kho. Lựa chọn không đặt thời hạn cho fetch được giải thích rõ: hủy fetch sẽ biến mục thành "cần xử lý" hoặc làm hàng rào ngày A-1 coi mục là chưa tới máy chủ. Cái giá được nêu thẳng: một yêu cầu treo quá 20 s làm lần ghi sau đó hỏng, mục nằm lại `pending` và được gửi lại cùng UUID ở lần đăng nhập sau.

Bằng chứng đủ cho cổng duyệt. Mỗi phát hiện có cặp log ĐỎ→XANH. `pnpm test` xanh 754 bài, không bài nào bị bỏ qua. Integration trên Medplum thật xanh 105/105. `e2e:conflict` trên Vite dev xanh 5/5 lần, gồm bước 13 (401 lúc ký). `pnpm e2e` trên bản build như CI xanh 74 bước. `e2e:cycles` đỏ một lần vì `ERR_NO_BUFFER_SPACE` của hệ điều hành, rồi xanh 14/14 khi chạy lại cùng hạt giống. Diff không thêm `.skip`, `.only` hay `.todo`, và không nới khẳng định nào.

<details>
<summary>Issues (2)</summary>

1. **Khe giữa thu hồi phiên và dừng bộ máy khi đăng xuất** (LOW, likely, không chặn, có từ trước PR) — `App.logout` chờ `api.logout(token)` rồi mới `update(undefined)`, nên một lượt gửi đang chạy hoặc vừa tới hẹn trong khe này mang token vừa bị thu hồi, nhận 401 và làm màn hình đăng nhập báo "Phiên đã hết hạn" sau một lần đăng xuất chủ động. Cân nhắc dừng bộ máy (hoặc bỏ qua 401 khi đang đăng xuất) trước khi gọi `api.logout`, ở một PR sau.
2. **Nhánh token không khớp của bộ xử lý 401 chưa có bài kiểm** (LOW, confirmed, không chặn) — `api.test.ts` ghim việc truyền token, nhưng không bài nào khẳng định `App` bỏ qua 401 mang token cũ, mà đó lại chính là lỗi mà bản sửa này chặn. Thêm một bài nhỏ cho bộ xử lý (tách nó ra thành hàm thuần, hoặc render `App` với `fetch` giả).

</details>

<details>
<summary>Details</summary>

## Chặn lượt gửi cũ sau `stop()` và khi phiên đổi

Lần kiểm mới nằm sau `resolveIds` và `tried.add`, ngay trước `emit({ sending })`. Vì vậy không yêu cầu nào được phát ra sau khi `OfflineProvider` gỡ và gọi `engine.stop()` (confirmed, `sync.ts` trong vòng gửi của `runOnce`). Như kế hoạch đã ghi, sau khi provider gỡ thì `authRef.current` của nó đứng yên, nên khi đăng xuất chỉ cờ `stopped` mới phát hiện được. Phần so token trong `sameSession` chỉ có tác dụng nếu một ngày nào đó token đổi trong cùng một provider. Hiện chưa có luồng nào làm vậy, vì `api.refresh` không được gọi ở đâu. Bài (b) trong `sync.test.ts` ghim hành vi đó cho tương lai: lượt đang chạy dừng, lượt sau gửi bằng token mới.

Sau `break`, `refreshCounts` và `schedule` vẫn chạy. `schedule` tự bỏ qua khi `stopped`, nên bộ máy đã dừng không hẹn lại lượt nào. Khi chỉ đổi token, lượt sau phụ thuộc vào một lần đánh thức tiếp theo. Bài (b) gọi `syncNow()` một cách tường minh để kiểm phần này.

```
đăng xuất / 401
   │
   ├─ App: update(undefined) ──► OfflineProvider gỡ ──► engine.stop()  ──► runOnce: kiểm trước mỗi mục → dừng
   │                                                                        settleFocus vẫn chuyển mục đang ký (OFF-8)
   └─ useLocalStore dọn dẹp ──► closeAfterSync ──┬─ giành khóa đồng bộ  ─► close()
                                                 ├─ 20 s (STALL_MS)     ─► close()   (lượt gửi treo)
                                                 └─ xin khóa bị từ chối ─► .catch → close()
```

## Khe đăng xuất chủ động trước khi bộ máy dừng

`logout(keep)` gọi `await api.logout(token)` trước `update(undefined)`. Ở chế độ real, máy chủ thu hồi phiên trong lúc bộ máy vẫn chạy, vì `stopped` chỉ được đặt khi provider gỡ. Một lượt gửi tới hẹn trong khe này gửi bằng token vừa bị thu hồi và nhận 401. Bộ xử lý mới thấy `authRef.current.token === token`, vì người dùng chưa rời phiên, nên gọi `setExpired(...)` sau khi `logout` đã xóa nó. Kết quả là màn hình đăng nhập báo hết phiên sau một lần đăng xuất chủ động (likely, suy ra từ thứ tự lời gọi trong `App.tsx`, chưa tái hiện). Dữ liệu không hỏng: 401 làm bộ máy tạm dừng mà không đụng tới mục nào. Thứ tự này có từ `main`, và PR không làm khe rộng hơn. Ghi lại để làm sau.

## 401 theo token

So token chỉ an toàn nếu mọi yêu cầu có `options.token` đều mang `auth.token` của phiên hiện tại. Điều này đúng: `mfaToken` và `pretenantToken` đi trong body, nên không có 401 hợp lệ nào bị bỏ qua (confirmed bằng cách đọc bảng `api`). Nhánh trùng token được `e2e:conflict` bước 13 bao phủ, vì màn hình đăng nhập phải hiện ra. Nhánh lệch token, đúng lỗi mà bản sửa chặn, chưa có bài kiểm nào. Kế hoạch đã tự nêu khe này.

## Trần thời gian sống của kho

Khi hẹn giờ thắng, lời xin khóa vẫn nằm trong hàng đợi của Web Locks. Nếu lời xin đó bị từ chối muộn thì không có unhandled rejection, vì `Promise.race` đã gắn bộ xử lý vào nó. Đóng cưỡng bức không nhả khóa: nếu cùng người đăng nhập lại trong lúc fetch còn treo, bộ máy mới vẫn chờ sau yêu cầu treo đó. Hiện tượng này có từ trước và không do PR gây ra.

</details>

<details>
<summary>File map</summary>

- `apps/clinic-web/src/local/sync.ts`: `closeAfterSync` (chờ khóa, trần `CLOSE_WAIT_MS = STALL_MS`), `syncLockName`, kiểm `stopped`/`sameSession` trước mỗi lần gửi.
- `apps/clinic-web/src/local/useLocalStore.ts`: dọn dẹp qua `closeAfterSync(...).catch(() => s.close())`.
- `apps/clinic-web/src/App.tsx`: bộ xử lý 401 bỏ qua token cũ; `logout(true)` không còn tự đóng kho.
- `apps/clinic-web/src/api.ts`: `setUnauthorizedHandler` nhận token của yêu cầu.
- `apps/clinic-web/src/api.test.ts`, `local/sync.test.ts`, `local/useLocalStore.test.tsx` (mới): bài cho các hành vi trên.
- `docs/ke-hoach-trien-khai.md`, `trang-thai-chuc-nang.md` (+ docx): cập nhật rủi ro còn lại 3.
- `.agents/tasks/off-8-r3/**`: kế hoạch, stack, log ĐỎ/XANH, đột biến, bộ đầy đủ.

Toàn bộ diff: `git -C .worktrees/off8-r3-fix diff origin/main...HEAD`.

</details>
