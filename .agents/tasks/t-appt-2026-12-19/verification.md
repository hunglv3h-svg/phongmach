# T-APPT (lịch hẹn tái khám): bằng chứng (19/12/2026)

Stack Medplum riêng `phongmach-medplum-appt`, cổng 9203 (`stack.sh`, gỡ bằng `stack.sh down`); không đụng 8103.

## Thiết kế

- Lịch hẹn là FHIR `Appointment` (`booked`/`cancelled`), giờ lưu kèm `+07:00`. `end` = `start` + 15 phút chỉ vì FHIR bắt buộc (app-2, app-3).
- "Đã tới" suy ra từ `Encounter.appointment`, không ghi vào lịch hẹn: không có hai nơi để lệch. Một lịch ưu tiên một lượt; hủy lượt thì dùng lại được.
- BFF tự gắn ưu tiên khi cấp số, theo ngày Việt Nam của giờ ĐẾN (`arrivedAt`), nên lượt cấp lúc mất mạng cũng đúng. Cấp cứu giữ nguyên mức.
- Đổi sang giờ khác thì mất dấu "đã nhắc". Sửa lịch dùng `If-Match`, đụng nhau trả 409.
- Phòng khám cấp trước T-APPT chưa có quyền `Appointment`: vẫn cấp số mức thường; chạy lại `pnpm tenant create` để dùng lịch hẹn.

## Đột biến (gỡ chốt thì bài phải đỏ, `mutate.py`, khôi phục từng cái)

| Tệp | Nội dung | Kết quả |
|---|---|---|
| `mutations-unit.txt` | 6 đột biến: nhật ký trước dữ liệu (2), PII trong nhật ký, chỉ bắt 403 (2), "hôm nay" theo giờ VN | 6/6 đỏ; gốc và sau khôi phục 9/9 xanh |
| `mutations-int.txt` | 9 đột biến trên Medplum thật: tạo có điều kiện, cách ly, If-Match, một lịch một lượt, đã tới thì khóa, múi giờ (2), ngày đến, liên kết lượt khám | 9/9 đỏ; gốc và sau khôi phục 8/8 xanh |

## Kiểm thử

| Tệp / nguồn | Nội dung | Kết quả |
|---|---|---|
| `e2e-full.txt` (`e2e-dev.sh`) | `pnpm e2e` ở `413db6b` trên Medplum 9203 | 13/13, 34/34, 18/18, 14/14, exit 0 |
| `e2e-appt-list.txt` | Màn "Lịch hẹn" có dữ liệu, điện thoại 390 px và máy bàn, trình duyệt ở múi giờ New York | không tràn ngang; axe chỉ còn lỗi `region` của dải nhãn demo, có ở mọi màn |
| `e2e-a11y.txt` | `e2e:a11y` mọi màn | exit 1: 30 lỗi ở hai chỗ có sẵn (dải nhãn demo; chữ nhỏ ở hàng chờ), không sửa ở việc này |
| CI PR #56 | `pnpm typecheck`, `pnpm test`, tích hợp, e2e, `e2e:cycles`, `demo:rehearsal` | xanh ở `413db6b` ([lần chạy 50475431810](https://github.com/hunglv3h-svg/phongmach/actions/runs/50475431810)): 817 bài đơn vị, 114 bài tích hợp, e2e 13/34/18/14, 20 chu kỳ hạt giống `2129981680` 0 mất 0 trùng, diễn tập 25/25 |

## Giới hạn

- BFF của e2e không tua được đồng hồ: e2e đặt lịch +7 ngày, thấy tên trong danh sách ngày đó, rồi đổi lịch về hôm nay để đi tiếp. Tua đủ 7 ngày nằm ở `services/bff/test/integration/appointment.test.ts`.
- Máy Windows hết bộ nhớ cam kết trong ngày kiểm: trên máy chạy bài đơn vị của web, tích hợp của T-APPT, đột biến và `pnpm e2e`; phần còn lại chạy ở CI của PR #56.
