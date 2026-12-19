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

## Giới hạn

- BFF của e2e không tua được đồng hồ: e2e đặt lịch +7 ngày, thấy tên trong danh sách ngày đó, rồi đổi lịch về hôm nay để đi tiếp. Tua đủ 7 ngày nằm ở `services/bff/test/integration/appointment.test.ts`.
- Máy Windows hết bộ nhớ cam kết trong ngày kiểm: trên máy chỉ chạy được bài đơn vị, tích hợp của T-APPT và đột biến. Bộ đầy đủ (`pnpm typecheck`, `pnpm test`, tích hợp, `pnpm e2e`, `pnpm e2e:cycles`, `pnpm demo:rehearsal`) chạy ở CI của PR #56.
