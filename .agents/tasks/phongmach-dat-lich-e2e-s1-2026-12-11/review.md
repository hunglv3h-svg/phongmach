# Ca âm e2e S1 và bằng chứng kiểm chứng đặt lịch/nhắc giờ trên main

Nhánh `test/dat-lich-e2e-s1` thêm một bước e2e (bước 28 của `e2e:visit`): phụ tá gọi `POST /api/queue` với `remote: true, priority: 'urgent'`, và bước này khẳng định server giữ `appointment`. Nhánh cũng thêm tài liệu bằng chứng (verification, đỏ/xanh S1, đề xuất nhắc giờ L1, mô tả PR) và sửa ba dòng có sẵn trong `trang-thai-chuc-nang.md`. Diff không đổi gì trong `services/`, `packages/` hay `infra/`. Ca âm có bằng chứng ĐỎ khi tạm gỡ `aa83069` (cả integration lẫn e2e nhận `'urgent'`) và XANH khi khôi phục. Số liệu 73/73, 105/105 và 719/719 khớp với log trên đĩa.

Watch for: `reminder-decision.md` mục 3 vẫn viết rằng `trang-thai-chuc-nang.md` "chưa có dòng nào cho nhắc giờ chờ M0", trong khi PR #37 đã thêm dòng đó (confirmed, nit). Các tệp `.pid` theo máy được commit vào repo (confirmed, nit).

**Verdict**: APPROVED

## High-level view

Ca âm e2e gọi thẳng BFF bằng phiên `noi-assistant`, không qua giao diện. Đây là đúng lớp cần kiểm, vì lỗ S1 nằm ở route chứ không ở UI. Bước này kiểm hai chỗ: `item.priority` trong phản hồi 201 và giá trị đọc lại từ `GET /api/queue`. Bằng chứng đỏ (`s1-red.txt`) có kèm `git diff` của hunk đã gỡ. Hunk đó khôi phục đúng logic cũ `remote && !clientSentPriority`, và cả hai lớp đều hỏng với `actual 'urgent'`. Vì vậy ca âm có tác dụng thật: nó bắt được đúng lỗi S1.

Số liệu tài liệu khớp với log. `e2e-build-final.log` có `Đạt 13/13`, `30/30`, `16/16`, `14/14`, bước 28 xanh. `integration.log` có 105 passed trên 6 tệp. Các dòng của `test.log` cộng lại được 719. `e2e-build.log` (lần đầu) có visit 29/29. Không có `.skip`, `.only` hay bài bị tắt. Lỗi OFF-8 trên Vite dev được ghi là lỗi đã biết, có lần chạy đối chứng ở `cd12c7f`, và bài kiểm không bị nới.

Phần sửa `trang-thai-chuc-nang.md` gói gọn trong ba dòng có sẵn, không thêm dòng mới và không đổi ký hiệu trạng thái. `.docx` được sinh lại và có `check-docx-sync.py` xác nhận khớp. Quyết định nhắc giờ được ghi là "đề xuất, chờ chủ dự án duyệt" ở cả bốn nơi: `trang-thai-chuc-nang.md`, `verification.md`, `pr-body.md` và `reminder-decision.md`. Chưa có mã nào bị sửa cho L1.

<details>
<summary>Issues (2)</summary>

1. **Mục 3 của reminder-decision.md đã cũ** — câu "hiện file chưa có dòng nào cho nhắc giờ chờ M0… đề xuất thêm một dòng" sai từ khi PR #37 thêm dòng "Nhắc giờ chờ qua SMS/Zalo". Sửa thành "đã có dòng (PR #37), chỉ cập nhật nội dung". Không chặn merge.
2. **Commit tệp PID theo máy** — các tệp `logs/*.pid` chỉ có ý nghĩa trong phiên đã chạy. Nên bỏ khỏi commit hoặc thêm vào `.gitignore`, giữ lại script `start-*.ps1`. Không chặn merge.

</details>

<details><summary>Details</summary>

### Ca âm S1 ở lớp e2e có tác dụng thật

Bước mới tạo phiên riêng `noi-assistant` qua `/api/session` rồi gửi đúng payload tấn công. Nó khẳng định ba điều: status 201 (route bỏ qua priority chứ không từ chối), `status = planned-remote` và `priority = appointment`. Sau đó nó đọc lại từ `GET /api/queue`. Lần chạy ĐỎ hỏng ở `visit.mjs:563`, tức đúng dòng khẳng định priority, chứ không hỏng ở bước dựng dữ liệu. Integration hỏng ở `remote.test.ts:102` với cùng giá trị nhận được. Hunk được gỡ để tạo ĐỎ dựng lại đúng điều kiện lỗi ban đầu (client gửi priority thì được tin), nên lần đỏ này mô phỏng đúng lỗi thật. `s1-green.txt` ghi `git diff --stat -- services/bff/src` rỗng sau khi khôi phục, và route hiện tại ở `clinical.ts:172` vẫn là `remote ? 'appointment' : body.priority`.

### Tài liệu: một đoạn cũ và tệp phiên được commit

`reminder-decision.md` được viết trước khi gộp PR #37. Mục 3 đề xuất "thêm một dòng 🟡" mà dòng đó đã có trên main và nhánh này chỉ sửa nó (confirmed). Mục 5 và các tài liệu khác thì đúng. Chỉ đoạn này mâu thuẫn với `pr-body.md` ("Không thêm dòng hay mục mới").

`logs/*.pid` (sáu tệp) chứa PID của tiến trình đã tắt (confirmed). Chúng không giúp tái lập lần chạy. Script `start-*.ps1` thì đủ để tái lập.

</details>

<details>
<summary>File map</summary>

- `apps/clinic-web/e2e/visit.mjs`: bước 28, ca âm S1 qua API với phiên phụ tá.
- `trang-thai-chuc-nang.md` / `.docx`: cập nhật dòng DAT-LICH, "Đăng ký khám từ xa", "Nhắc giờ chờ qua SMS/Zalo".
- `.agents/tasks/phongmach-dat-lich-e2e-s1-2026-12-11/verification.md`: bảng lệnh, exit code, đỏ/xanh S1, OFF-8, tắt stack.
- `.../pr-body.md`: mô tả PR.
- `.../reminder-decision.md`: hai phương án cho L1, khuyến nghị phương án 2, chờ duyệt.
- `.../s1-red.txt`, `s1-green.txt`: output đỏ/xanh.
- `.../env-plan.md`, `logs/*.ps1`, `logs/*.pid`, `logs/FAILED-*.png`: môi trường riêng và bằng chứng OFF-8.

Diff đầy đủ: `git diff origin/main...HEAD`.

</details>
