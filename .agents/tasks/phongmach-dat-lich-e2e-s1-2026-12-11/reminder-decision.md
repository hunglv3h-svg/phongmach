# Quyết định nhắc giờ chờ (finding L1): `reminder-send` chưa có đường phát

> **Trạng thái: ĐÃ DUYỆT PHƯƠNG ÁN 2 (chủ dự án, 11/12/2026).** Không nối worker. Đã thêm chú thích một dòng ở `services/bff/src/audit.ts` (mục 3.2) và cập nhật `trang-thai-chuc-nang.md` (mục 3.3).
> Nhánh: `test/dat-lich-e2e-s1` (HEAD `d0e2d11`), worktree `.worktrees/dat-lich-e2e-s1`.
> Ghi chú nguồn: đường `.worktrees/dat-lich-nhac-gio/...` không còn trên đĩa, nên tôi đọc `design.md`, `review.json`, `verification.md`, `plan.md` của tính năng từ bản nằm trong nhánh này: `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/`. Mọi dẫn chứng `file:dòng` dưới đây lấy từ worktree này.

## 1. Hiện trạng (đọc từ mã)

| Điều | Bằng chứng |
|---|---|
| `reminder-send` có trong union `AuditAction` | `services/bff/src/audit.ts:20` (cạnh `reminder-preview` ở dòng 19) |
| Web đã có nhãn tiếng Việt cho action này (nên finding #16 của báo cáo review đa mô hình đã lỗi thời) | `apps/clinic-web/src/format.ts:21`; `ACTION_LABEL` là `Record<string, string>` (`format.ts:7`), nên bỏ hay giữ thành viên union đều không làm vỡ kiểu ở web |
| Không chỗ nào trong `services/` hay `apps/` ghi action `reminder-send` | `git grep reminder-send -- services apps` chỉ ra `audit.ts:20` và `format.ts:21` |
| `applyReminder` (hàm ghi trạng thái nhắc lên Encounter) không có người gọi trong mã chạy thật | định nghĩa ở `packages/clinical/src/reminder.ts:213`; `git grep applyReminder -- services apps` không có kết quả |
| `decideReminder`/`selectMilestone` chỉ được gọi ở route xem trước, chạy thử, không ghi | `services/bff/src/routes/clinical.ts:249-253` (trả `wouldSend`, `reason`); route ở `clinical.ts:235` |
| Xem trước là đường demo duy nhất, luôn `simulated: true` | `clinical.ts:260`, `266`, `269` |
| **Không có cờ cấu hình nào cho worker nhắc giờ.** "Cờ tắt mặc định" trong review/verification chỉ là ý định thiết kế, chưa có trong mã | `services/bff/src/config.ts:35-36` chỉ có `SIMULATE_GATEWAY`, `OUTBOX_POLL_MS`…; không có `REMINDER_WORKER`. Ý định nằm ở `design.md:404` và `plan.md:209` |
| Worker duy nhất được khởi động là hộp thư đi đơn thuốc | `services/bff/src/server.ts:52-57` (`startOutboxWorker`), khuôn ở `services/bff/src/outbox.ts:26-71` |
| Hệ quả phụ: cờ cảnh báo "lệch > 15 phút" (`etaWarn`) không bao giờ bật ngoài đời, vì không ai ghi `reminderLastEtaAt` | BFF tính ở `clinical.ts:140`; đọc ở `packages/clinical/src/queue.ts:82`; web tự ghi chú ở `apps/clinic-web/src/components/Queue.tsx:91` |
| Mọi nơi người dùng thấy đều đã ghi "chỉ xem trước" | `DemoBanner.tsx:16,20`, `Scope.tsx:21`, `README.md:240,242`, `docs/ke-hoach-trien-khai.md:470` |
| Kịch bản trình diễn 10 phút không có nhịp nhắc giờ | `git grep -i "nhắc\|reminder" -- docs/kich-ban-trinh-dien.md` không có kết quả |
| Review gốc coi L1 là thông tin, không chặn, "có thể để lại cho PR worker/M1" | `review.json:6-10`; `verification.md:34`, mục 8 (`verification.md:216-218`) |
| Thiết kế: M0 chỉ bắt buộc đường xem trước; worker là tùy chọn, tắt trong demo để tránh tin "tự chạy" làm rối kịch bản | `design.md:398`, `design.md:404` |
| Hạn M0 | `docs/ke-hoach-trien-khai.md:323` (MVP trình nhà đầu tư 13/11/2026); M1 nối thật Zalo/SMS (`ke-hoach-trien-khai.md:324`, `:1528` T-ZALO) |

Tóm lại: đường **gửi** hoàn toàn chưa có (không worker, không cờ, không lời ghi trạng thái). Chỉ có đường **xem trước** chạy thử. Thành viên union `reminder-send` và nhãn web là phần chuẩn bị trước, chưa ai dùng.

## 2. Phương án 1: nối `reminder-send` với worker T5 (mô phỏng, sau cờ tắt)

### Đường mã cụ thể

1. **Store**: thêm vào `ClinicStore` (`services/bff/src/store.ts`, cạnh `reminderContext` ở dòng 173) một method `recordReminder(encounterId, decision, etaAt, now)`. Cài ở `services/bff/src/medplum.ts` theo khuôn `markNoShow` (`medplum.ts:301-311`): đọc Encounter, `applyReminder(...)` (`reminder.ts:213`), `updateResource(..., ifMatch(enc))` (`medplum.ts:77`), 412 thì bỏ qua vòng này. Thêm vào `FakeStore` của test unit.
2. **Worker**: file mới `services/bff/src/reminderWorker.ts` sao khuôn `runOutboxOnce`/`startOutboxWorker` (`outbox.ts:26-71`): mỗi vòng, mỗi tenant `listQueue(vnDay)` một lần → `sortQueue` → `plannableVisits` → `peopleAhead` + `enrichEta` (hiện là hàm cục bộ trong `routes/clinical.ts:~130-141`, phải tách ra module dùng chung) → `decideReminder`. Nếu `send`: không gọi gì ra ngoài, gọi `recordReminder`, rồi ghi audit `{ role: 'system', action: 'reminder-send', outcome: 'ok', resourceIds: [patientId, encounterId] }` theo khuôn entry ở `outbox.ts:34`, không ghi nội dung tin/SĐT/tên.
3. **Cấu hình**: thêm `REMINDER_WORKER: z.enum(['0','1']).default('0')` và `REMINDER_POLL_MS` (ví dụ 60 000) vào `services/bff/src/config.ts` cạnh dòng 35-36; nối trong `server.ts` sau dòng 57 và dừng trong `shutdown` (`server.ts:72`).
4. **Kiểm thử**: unit với `FakeStore` (một vòng ghi đúng `reminderSentCount`/mốc; vòng hai không gửi trùng; 412 không ném; nhật ký không có PII; tenant A không chạm Encounter tenant B); integration Medplum thật một vòng; đỏ-khi-gỡ cho idempotency và cô lập tenant.
5. **Nhãn**: nếu bật worker trong demo thì phải sửa `DemoBanner.tsx:16,20`, `Scope.tsx:21`, `README.md:240,242` (hiện ghi "chỉ xem trước"), và e2e `visit.mjs` vốn khẳng định đúng câu chữ đó.

### Công sức

Khoảng 1–1,5 ngày công cho một người, gồm cả review và bằng chứng đỏ-khi-gỡ: khoảng 150 dòng mã + 200 dòng test, cộng một vòng integration với Medplum thật (vốn bị giới hạn 5 lần đăng nhập/phút/IP, mỗi vòng chạy lại mất thêm thời gian).

### Rủi ro

- **Zalo/SMS vẫn mô phỏng.** Worker chỉ đổi trạng thái trên Encounter và ghi nhật ký; khách không nhận gì. Giá trị trình diễn thêm vào là gần như bằng 0 so với nút xem trước, trong khi phải giải thích thêm một thứ "tự chạy mà không gửi".
- **Lập lịch.** `setInterval` + `unref` không chạy chồng trong một tiến trình (`outbox.ts:56-63`), nhưng hai tiến trình BFF (ví dụ máy dự phòng M0-6 trỏ cùng Medplum) sẽ chạy hai worker. Mỗi vòng thêm một `listQueue` và một truy vấn `doctorP50` nặng cho mỗi tenant; review đa mô hình đã nêu truy vấn số đo này đắt và chưa cache. Phải tính lại theo trần 50 000 điểm/phút (`design.md` mục 6).
- **Idempotency.** Trạng thái nằm trên Encounter và `decideReminder` không gửi lại cùng mốc, nên ở M0 (gửi là no-op) an toàn. Nhưng ghi Encounter và ghi nhật ký không nguyên tử: ghi xong Encounter mà ghi nhật ký lỗi thì mất dòng `reminder-send`. Ở M1, khi gửi là thật, thứ tự "gửi rồi mới ghi" sẽ gửi trùng nếu tiến trình chết giữa chừng; cần khóa idempotency theo `(encounterId, milestone)` ở `ReminderSender` (`design.md` §5.2). Làm khung bây giờ mà không có nhà cung cấp thật thì khóa này chưa kiểm được.
- **Tranh ghi với thao tác của nhân viên.** Worker ghi chính Encounter mà lễ tân/bác sĩ đang thao tác. `arriveRemote` (`medplum.ts:293`), `markNoShow` (`medplum.ts:311`) và mở hồ sơ (`medplum.ts:353`) đều dùng `If-Match`. Nếu worker ghi xen giữa, thao tác của nhân viên nhận 412 → 409, tức lễ tân bấm "Check-in" bị lỗi giữa buổi trình diễn. Đây là thay đổi hành vi người dùng thấy được, và là rủi ro lớn nhất của phương án này.
- **Cô lập tenant.** Khuôn outbox lấy store theo từng tenant (`outbox.ts:29-31`, `store.ts:193`), nên cô lập được nếu làm đúng khuôn. Rủi ro còn lại: tên phòng khám, nhật ký và lỗi phải gắn đúng tenant của vòng lặp; lỗi một tenant không được dừng tenant khác (`outbox.ts:48-51`). Cần thêm test đỏ-khi-gỡ, chưa có sẵn.
- **Hạn M0.** Theo `ke-hoach-trien-khai.md:323`, M0 là cột mốc trình nhà đầu tư, kết nối ngoài mô phỏng có ghi rõ. Worker không nằm trong tiêu chí M0, không có trong kịch bản trình diễn, và thiết kế tự khuyên tắt nó khi trình diễn (`design.md:404`). Thêm nó tốn thời gian review/integration mà M0 không cần.

## 3. Phương án 2: giữ mô phỏng, không có worker, ghi rõ giới hạn

### Nội dung

1. **Không thêm cờ.** Không có worker thì cờ `REMINDER_WORKER` không có gì để bật/tắt (YAGNI). Tài liệu nên nói đúng: "M0 không có bộ gửi nhắc giờ; chỉ có bản xem trước", thay cho cụm "cờ tắt mặc định" hiện dùng trong `verification.md:34` và `review.json:10`, vốn gợi ý là có cờ.
2. **Thành viên union `reminder-send`: giữ và chú thích, không xóa.** Thêm chú thích một dòng tại `audit.ts:20`, ví dụ `// Chưa có đường phát ở M0 (chỉ có xem trước); dành cho bộ gửi nhắc giờ T5/M1.` Lý do giữ thay vì xóa: nhãn web đã có (`format.ts:21`); worker M1 sẽ cần lại đúng action này; không có dòng nhật ký cũ nào phụ thuộc; chú thích không đổi hành vi. Xóa cũng an toàn về kiểu (`ACTION_LABEL` là `Record<string,string>`) nhưng phải sửa hai nơi rồi M1 thêm lại. Việc thêm chú thích là sửa mã nguồn, nên cũng chờ duyệt.
3. **Ghi rõ giới hạn** trong `trang-thai-chuc-nang.md`: file đã có dòng 🟡 "Nhắc giờ chờ qua SMS/Zalo (bản xem trước) · M0 → M1" (do PR #37 thêm), chỉ cần cập nhật nội dung dòng đó: chỉ xem trước (`GET /api/queue/:id/reminder-preview`, chạy thử `decideReminder`, không ghi); không có bộ gửi, không có worker; action nhật ký `reminder-send` chưa được ghi; cờ "lệch > 15 phút" chưa hiện vì chưa có đường ghi `reminderLastEtaAt` (`Queue.tsx:91`). Ghi cùng nội dung vào mô tả PR.
4. Mọi nhãn người dùng thấy đã đúng sẵn ("chỉ xem trước", xem mục 1), nên không phải sửa giao diện hay e2e.

### Công sức và rủi ro

Dưới 1 giờ (một dòng chú thích + một dòng bảng + đoạn mô tả PR). Không đổi hành vi, không tranh ghi Encounter, không tốn thêm hạn mức FHIR. Rủi ro còn lại: logic `decideReminder`/`applyReminder` đã test kỹ ở unit nhưng chưa chạy trong một vòng lặp thật; lỗi tích hợp (tranh `If-Match`, chi phí truy vấn) để M1 phát hiện. Rủi ro này nhỏ vì M1 dù sao cũng phải làm lại phần gửi với nhà cung cấp thật.

## 4. So sánh nhanh

| Tiêu chí | Phương án 1 (worker mô phỏng) | Phương án 2 (giữ xem trước) |
|---|---|---|
| Khách nhận tin ở M0 | Không | Không |
| Thay đổi hành vi | Có: ghi Encounter định kỳ, có thể làm check-in/no-show nhận 409 | Không |
| Công sức | ~1–1,5 ngày + integration | < 1 giờ |
| Tải FHIR | Thêm `listQueue` + `doctorP50` mỗi tenant mỗi vòng | Không đổi |
| Bật cờ `etaWarn` | Có (sau khi worker ghi `reminderLastEtaAt`) | Không, ghi rõ là giới hạn |
| Giá trị cho M1 | Khung worker, nhưng khóa idempotency gửi thật chưa kiểm được | Logic thuần đã sẵn, M1 nối một lần cùng nhà cung cấp thật |
| Đảo ngược | Phải gỡ worker, cờ, nhãn | Chỉ xóa chú thích |

## 5. Khuyến nghị cho M0 (chủ dự án đã duyệt 11/12/2026)

**Chọn Phương án 2.** Lý do:

1. Worker mô phỏng không gửi gì cho khách, nên không thêm gì mà nhà đầu tư thấy được ngoài nút xem trước đã có; kịch bản trình diễn cũng không có nhịp này.
2. Nó thêm một thay đổi hành vi có rủi ro thật: ghi xen vào Encounter mà lễ tân/bác sĩ đang thao tác bằng `If-Match`, có thể làm check-in trả 409 giữa buổi trình diễn.
3. Thiết kế gốc (`design.md:398,404`) và review (`review.json:10`) đều xếp worker là tùy chọn, không chặn M0, để cho PR worker/M1.
4. Phần khó của bộ gửi (idempotency khi gửi thật, đồng ý nhận tin, brandname/ZNS) chỉ làm và kiểm được khi có nhà cung cấp thật ở M1. Khung làm bây giờ phải sửa lại lúc đó.

Bằng chứng ngược lại mà tôi đã tìm nhưng không thấy: không tiêu chí M0 nào trong `ke-hoach-trien-khai.md` đòi tin nhắc tự gửi; không nhãn hay e2e nào hứa có bộ gửi.

Việc cần làm nếu được duyệt (đều không đổi hành vi):
- chú thích `audit.ts:20` như mục 3.2;
- thêm dòng 🟡 vào `trang-thai-chuc-nang.md` như mục 3.3;
- đoạn "Nhắc giờ chờ: chỉ xem trước, chưa có bộ gửi" trong mô tả PR (`pr-body.md`);
- sửa cách diễn đạt "cờ tắt mặc định" thành "chưa có bộ gửi" ở các ghi chú tương lai.

Nếu chủ dự án chọn Phương án 1, làm thành PR riêng sau M0. Điều kiện kèm theo: cờ `REMINDER_WORKER` mặc định `0`; worker chỉ ghi Encounter khi lượt không đang được nhân viên thao tác, hoặc chuyển trạng thái nhắc sang một resource riêng để không tranh `If-Match` với Encounter; có test cô lập tenant đỏ-khi-gỡ.
