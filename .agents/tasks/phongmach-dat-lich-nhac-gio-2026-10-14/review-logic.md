# Review logic — Đặt lịch / đăng ký khám từ xa + nhắc giờ chờ ("Bốc số từ xa")

Nhánh `feat/dat-lich-nhac-gio` so với `main`, worktree `.worktrees/dat-lich-nhac-gio`. Góc độ review: **tính đúng logic + bám sát thiết kế + văn hóa mutation testing**. Mọi khẳng định dưới đây đối chiếu bằng cách đọc file thật trong worktree (`eta.ts`, `reminder.ts`, `queue.ts`, `dto.ts`, `identifiers.ts`, `routes/clinical.ts`, `store.ts`, diff `medplum.ts`/`audit.ts`, ba file test unit `eta`/`reminder`/`queue.remote`, và file integration `remote.test.ts`) rồi đối chiếu `requirements.md` + `design.md` + `verification.md`.

Tính năng thêm đăng ký từ xa (Encounter `planned` + `priority=appointment` cưỡng chế ở BFF + extension `origin=remote`), ETA hai lớp tính tại BFF, giữ chỗ nhẹ (no-show tạm → chen ngay sau ca đang khám cùng chuyên khoa), và nhắc giờ mô phỏng có nhãn với logic chống spam thuần. Đăng ký từ xa tái dùng `checkIn`/`createResourceIfNoneExist` nên idempotent và giữ nguyên cơ chế cấp số. Các bất biến kiến trúc (BFF là lớp duy nhất gọi Medplum, tenant từ phiên JWT, nhật ký fail-closed không PII, mô phỏng có nhãn) được giữ nguyên.

Watch for:
- (confirmed) `reminder-send` được thêm vào `AuditAction` nhưng worker nền (T5) chưa nối — đúng chủ ý "cờ tắt mặc định" cho M0; là một action chưa có đường phát, không phải khiếm khuyết logic. Không chặn.

**Verdict**: APPROVED

## High-level view

ETA hai lớp cài đúng đặc tả. `estimateEta` chỉ dùng `p50Seconds` khi có và `> 0` (Lớp 1 — p50 theo bác sĩ), ngược lại dùng `fallbackSeconds` theo chuyên khoa và đặt `rough=true` (Lớp 2). BFF chọn `p50Seconds` từ `doctorP50()` — map `{doctorUserId → p50}` tính trực tiếp theo userId, loại phiên `client-invalid`/quá dài, và **không bao giờ** đọc `all.p50`. `peopleAhead` lọc `i.specialty === target.specialty` trước khi đếm nên ETA không bị thổi phồng khi hai chuyên khoa chạy song song. Hằng số dự phòng nhi=480s (8 phút), nội=600s (10 phút) đúng chốt, cấu hình được.

`decideReminder` theo đúng thứ tự thiết kế: cap → quiet → missed → soon → delayed, mỗi lần phát một mốc. `DEFAULT_SPAM_POLICY = {deltaMinutes:20, quietMinutes:15, maxPerVisit:4, soonAhead:2}` khớp đặc tả và truyền được qua tham số `policy` nên cấu hình được. Nhánh no-show chỉ phát `missed` rồi dừng, không xét ETA; khi arrive lại `sentSoon`/`sentMissed` được giữ nên không phát lại `soon`/`missed`.

`sortQueue` dùng `statusGroup` 4 bậc (in-exam 0, waiting 1, planned-remote 2, done/cancelled 3) và chỉ lấy dấu của hiệu, nên đổi done/cancelled 2→3 an toàn (grep trong `verification.md` khẳng định không nơi nào so sánh giá trị tuyệt đối của nhóm). Khóa `recall`/`checkedInAt` chỉ so sánh giữa hai lượt `waiting` cùng `specialty` và sau `PRIORITY_RANK`, nên người quay lại chen ngay sau ca đang khám cùng chuyên khoa mà không vượt mặt `urgent` và không bị ca chuyên khoa khác kéo.

Store/route: `arriveRemote` chỉ nhận `planned`, bỏ `noShowAt`, đặt `checkedInAt`, không đụng `ReminderState`/`origin`/`period.start`. `markNoShow` chỉ nhận `planned` (đã arrived → `not-waiting`, AC-3.4). `cancelVisit` nới sang `arrived || planned`, còn `in-progress`/`finished`/`cancelled` vẫn `not-waiting` → 409. Mọi route là một `updateResource` + `If-Match`, 412 → trả trạng thái từ chối, không bịa rollback. Đăng ký từ xa cưỡng chế `priority='appointment'` ngay ở route (không tin client) và tái dùng `checkIn` nên idempotent theo `clientUuid` + `visitCode` (`createResourceIfNoneExist`), không PUT theo id. Preview chỉ đọc `reminderContext` tối thiểu (Encounter + tên/SĐT) và chặn qua `plannableVisits` → 409 cho lượt không còn chờ.

Mutation testing: mỗi biện pháp an toàn trong phạm vi review đều có test với assertion sẽ đỏ nếu gỡ biện pháp, và `verification.md` (mục 3, gồm hai dòng `zaloField`/`maskPhone` bổ sung ở vòng review 2) tabulat hóa từng đột biến đã chứng minh đỏ rồi khôi phục.

<details>
<summary>Issues (1)</summary>

1. **`reminder-send` action chưa có đường phát** — AuditAction `reminder-send` được thêm nhưng worker nền (T5) chưa nối; đúng chủ ý "cờ tắt mặc định" cho M0 (xem verification.md L1). Không hành động bắt buộc; có thể để lại action đó cho PR worker/M1.

</details>

<details>
<summary>Details</summary>

### (a) ETA hai lớp — đúng, tuyệt đối không dùng all.p50

`estimateEta` (`packages/clinical/src/eta.ts`): `useP50 = p50Seconds !== undefined && p50Seconds > 0`; nếu đúng thì `at = now + ahead*p50Seconds`, `rough=false`; nếu không thì dùng `fallbackSeconds`, `rough=true`. Đúng hai lớp của AC-2.3/§1.7. Test `eta.test.ts` phủ cả `p50 <= 0 → rough` (coi như không có), và ca "hai lớp đúng — KHÔNG dùng all.p50" khẳng định nhi (480s) ≠ nội (600s) cho cùng `ahead` — đột biến thay fallback theo chuyên khoa bằng một hằng trộn làm `nhi.at === noi.at` → đỏ.

Việc chọn p50 nằm ở BFF, không ở `estimateEta`. `doctorP50` (diff `medplum.ts`) dựng map từ `finishedVisits`, bỏ `!v.doctorUserId`, `seconds === undefined`, `source === 'client-invalid'`, `seconds > MAX_COUNTED_SECONDS`, rồi lấy `percentile(sorted, 50)` theo từng userId. Không có đường nào đọc `all.p50` (grep `all\.p50` toàn vùng code mới: không khớp). `enrichEta` chỉ truyền `p50Seconds` khi `item.doctorUserId` có trong map; ngược lại rơi về `DEFAULT_FALLBACK_SECONDS[item.specialty]`. Vì lượt chờ thường chưa gán bác sĩ, phần lớn ETA chờ là Lớp 2 — đúng chủ ý. Integration `remote.test.ts` khẳng định lượt chờ chưa gán bác sĩ cho `etaRough:true`.

`peopleAhead` lọc `i.specialty !== target.specialty → continue`, chỉ đếm `in-exam`/`waiting` đứng trước, dừng ở `i.id === target.id`. Ca "M1 — chỉ đếm cùng chuyên khoa" (nhi sau 4 nội + 1 nhi → ahead=1) đỏ khi gỡ bộ lọc (ra 5). Bám sát R8/§1.6.

### (b) decideReminder — thứ tự ưu tiên và hằng số

`DEFAULT_SPAM_POLICY = { deltaMinutes: 20, quietMinutes: 15, maxPerVisit: 4, soonAhead: 2 }` khớp đặc tả; `decideReminder` nhận `policy` qua tham số nên cấu hình được; route dùng `DEFAULT_SPAM_POLICY.soonAhead` làm `SOON_AHEAD` (một nguồn). Thứ tự kiểm: (1) `sentCount >= maxPerVisit → cap`; (2) `now - lastSentAt < quietMinutes → quiet`; (3) `noShow` → `missed` nếu chưa `sentMissed`, ngược lại `missed-sent` (không xét soon/delayed); (4) `ahead <= soonAhead && !sentSoon → soon`; (5) `|etaAt - lastNotifiedEtaAt| >= deltaMinutes → delayed`; (6) `no-change`. Phần chọn mốc theo đúng missed > soon > delayed.

Các ca đỏ-khi-gỡ: cap, quiet, soon-một-lần, delta-ngưỡng (ca "atThreshold" dùng đúng `>=`). Ca M3 "hàng kẹt, now trôi" chạy 240 vòng và khẳng định tổng tin `<= maxPerVisit` — chứng minh ETA trôi theo `now` không gây spam vì cap/quiet chặn. Ca "ưu tiên missed > soon > delayed" khẳng định no-show chọn missed, soon trước delayed. Ca M5 (no-show→arrive với `sentSoon=true` từ trước, ahead nhỏ) khẳng định KHÔNG phát lại soon — đỏ nếu code đặt lại `sentSoon=false` lúc arrive.

`applyReminder` giữ `sentSoon`/`sentMissed`/`lastNotifiedEtaAt` cũ, chỉ cập nhật theo mốc mới, ghi đè sạch extension nhắc (test "không để lại extension trùng" khẳng định chỉ một `reminderSentCount`). `arriveRemote` không đụng nhóm extension nhắc nên chống spam liên tục qua ranh giới no-show→arrive — nhất quán AC-4.8/§3.2.1.

### (c) sortQueue / peopleAhead — nhóm 4 bậc + recall giới hạn chuyên khoa

`statusGroup` trả 0/1/2/3 và chỉ dùng trong `statusGroup(a) - statusGroup(b)`. `verification.md` mục 2 ghi bằng chứng grep: `group(` chỉ xuất hiện ở `queue.ts` (trong hiệu sort) và một closure cục bộ khác tên ở `metrics.ts` không liên quan `QueueStatus`; không nơi nào so sánh giá trị tuyệt đối của nhóm. Vì vậy đổi done/cancelled 2→3 và chèn planned-remote=2 an toàn.

Khóa `recall` (`checkedInAt ? 0 : 1`) chỉ áp dụng trong khối `a.status==='waiting' && b.status==='waiting'`, sau `PRIORITY_RANK`, và chỉ khi `a.specialty === b.specialty`. Ca "chen sau ca đang khám" (in-exam, waiting số 5 chưa lỡ, waiting số 9 có checkedInAt → 1,9,5) đỏ khi vô hiệu recall. Ca "không vượt mặt urgent" khẳng định người quay lại normal vẫn sau urgent. Ca M3b (nội quay lại số 9 KHÔNG chen trước nhi chờ số 5 → `[5,9]`) đỏ khi đổi `a.specialty===b.specialty` thành `true` — đây là test bắt đột biến mà M3 ban đầu không bắt được, verification.md ghi rõ đã bổ sung (văn hóa mutation trung thực). Cùng recall=0 thì so `checkedInAt` tăng dần. Khớp §1.5/R2/MEDIUM-3.

### (d) No-show tạm + chen ngay sau ca đang khám cùng chuyên khoa

`markNoShow` (diff `medplum.ts`) chỉ nhận `status==='planned'`, đặt `noShowAt`, giữ `planned`, `If-Match`; đã arrived/in-progress → `not-waiting` (AC-3.4). `arriveRemote` chỉ nhận `planned`, lọc bỏ cả `noShowAt` lẫn `checkedInAt` cũ rồi đặt `checkedInAt=now`, chuyển `arrived`; không đụng `reminder*`/`period.start`/`origin`. Hai route độc lập — `markNoShow` không tự mở lượt kế, `markCalled` giữ nguyên (đúng MEDIUM-4/§2.3). Integration: phụ tá không được no-show (403, CLINICAL_ROLES), bác sĩ no-show → `planned` + `noShowAt`, sau check-in no-show → 409. E2E bước 27 khẳng định N chen `order[0]===n.id` sau khi check-in trở lại.

### (e) Không hủy được lượt in-progress / finished

`cancelVisit` nới điều kiện thành `enc.status !== 'arrived' && enc.status !== 'planned' → not-waiting`. Lượt `in-progress`/`finished`/`cancelled` vẫn trả `not-waiting` → route 409. Integration ca "hủy" khẳng định hủy được `planned` (đỏ khi revert điều kiện) và mở hồ sơ rồi cancel → 409. Giữ bất biến "không hủy ca đang/đã khám".

### (f) Idempotent cấp số từ xa + cưỡng chế priority

Route `POST /api/queue` tái dùng `store.checkIn(...)` với cờ `remote`, không thêm đường ghi mới. `checkIn` dùng `createResourceIfNoneExist` theo `visitCode` — không PUT theo id. `buildCheckIn` khi `remote` đặt `status='planned'` và extension `origin=remote` lúc tạo. `priority = remote ? 'appointment' : body.priority` — BFF **cưỡng chế** `appointment` cho mọi đăng ký từ xa, không tin `priority` client gửi (chống phụ tá gửi `remote:true, priority:'urgent'` để chen hàng — §1/AC-1.2). `CheckInInput.priority` vẫn bắt buộc (NIT-6). Integration khẳng định gửi lại cùng `clientUuid` → `created:false`, cùng `id`/`number`, và phụ tá gửi `urgent` vẫn bị ép `appointment` (đỏ khi khôi phục nhánh tin client).

Phản hồi đăng ký từ xa làm giàu ETA ngay (tải lại hàng chờ + `doctorP50` + `enrichEta`) để màn xác nhận có giờ ước tính (AC-5.2) — cùng nguồn ETA với `GET /api/queue`. Ca "đăng ký từ xa trả ETA ngay" đỏ khi gỡ nhánh enrich.

### (g) Mutation testing — mỗi biện pháp một test đỏ-khi-gỡ

`verification.md` mục 3 tabulat hóa từng đột biến đã chứng minh đỏ rồi khôi phục: lọc chuyên khoa của `peopleAhead`; ETA hai lớp không-all.p50; cap/quiet/delta/soon; recall + giới hạn chuyên khoa (gồm M3b bổ sung); lọc tên `zaloField`; che SĐT `maskPhone`; (integration) hủy được planned; không-PII nhật ký; ETA trong phản hồi đăng ký; chặn plannableVisits; cưỡng chế priority appointment. Đọc các file test tương ứng, assertion thực sự khớp mục tiêu đột biến (delta dùng `>=` với cả ca dưới ngưỡng và tại ngưỡng; M3b khẳng định thứ tự `[5,9]` đổi khi so recall xuyên chuyên khoa; recipient `091****678` + JSON không chứa SĐT đầy đủ cho `maskPhone`; tên bị cắt xuống dòng cho `zaloField`). Logic hẹn giờ test bằng `now` tiêm vào, không `sleep` — đúng NFR-7. Ca review-vòng-2 L2 (`zaloField`/`maskPhone`) nay đã có dòng riêng trong bảng mục 3, khép lại điểm bằng-chứng-mềm của vòng review trước.

### Bất biến kiến trúc & an toàn

Web `Queue.tsx`/`RemoteRegister.tsx` chỉ import *type* từ `@phongmach/*`; nhãn hiển thị + logic tuổi lấy từ module web-local `queue/labels.ts` (0 import `@medplum/*`, verification.md mục 7 + finding #2). Route mới dùng `ctx.guard`/`ctx.record` với tenant từ `req.session`. Nhật ký ghi trước khi trả, chỉ `resourceIds` (id) — ca no-PII khẳng định không chứa SĐT/họ/"Kính gửi"/"số thứ tự". `reminderContext` chỉ đọc Encounter + tên/SĐT, không dị ứng/tiền sử/lượt trước (finding #3). Mô phỏng SMS/Zalo có badge "MÔ PHỎNG" và liệt kê ở trang "Phạm vi"/DemoBanner, e2e bước 24–25 khẳng định.

Lưu ý nhỏ (không chặn, không nằm trong phạm vi tính đúng logic): `QUEUE_STATUS_LABEL` tồn tại hai bản — `dto.ts` (done:'Xong', cancelled:'Hủy') và web-local `labels.ts` (done:'Đã xong', cancelled:'Đã hủy'). Hai bản cố ý khác chữ (web giữ từ ngữ cũ cho e2e); bản `dto.ts` nay không được web dùng nữa. Rủi ro trôi lệch nhãn trong tương lai, nhưng không ảnh hưởng hành vi M0.

</details>

<details>
<summary>File map</summary>

- `packages/clinical/src/eta.ts` — `peopleAhead` (lọc chuyên khoa) + `estimateEta` (hai lớp) + `DEFAULT_FALLBACK_SECONDS`.
- `packages/clinical/src/reminder.ts` — mẫu tin, `pickChannel`, `decideReminder`, `plannableVisits`, `readReminderState`/`applyReminder`.
- `packages/clinical/src/queue.ts` — `buildCheckIn` remote, `toQueueItem` map planned-remote/remote/noShow/checkedInAt, `sortQueue` 4 nhóm + recall theo chuyên khoa.
- `packages/clinical/src/dto.ts` — `QueueStatus` + `planned-remote`, `QUEUE_STATUS_LABEL`, trường mới của `QueueItem`.
- `packages/fhir-vn-model/src/identifiers.ts` — extension URN mới (origin, checkedInAt, noShowAt, reminder*).
- `services/bff/src/medplum.ts` — `arriveRemote`, `markNoShow`, `doctorP50`, `reminderContext`, nới `cancelVisit`.
- `services/bff/src/store.ts` — type `ReminderContext` + hợp đồng method mới.
- `services/bff/src/audit.ts` — AuditAction remote-*/reminder-* (gồm `reminder-send` chưa nối worker).
- `services/bff/src/routes/clinical.ts` — `enrichEta`, mở rộng `POST`/`GET /api/queue` (cưỡng chế priority + enrich ETA), route checkin/no-show/reminder-preview, nới cancel.
- `packages/clinical/test/{eta,reminder,queue.remote}.test.ts` — unit mutation-first (thời gian ảo).
- `services/bff/test/integration/remote.test.ts` — integration Medplum thật (10 ca).
- Web (`api.ts`, `queue/*.tsx`, `queue/labels.ts`, `Queue.tsx`, `format.ts`, `PatientDetail.tsx`), nhãn (`Scope.tsx`, `DemoBanner.tsx`), tài liệu, `e2e/visit.mjs`.

Diff đầy đủ: `git -C .worktrees/dat-lich-nhac-gio diff main...feat/dat-lich-nhac-gio`.

</details>
