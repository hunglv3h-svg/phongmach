# Design review — Đặt lịch / đăng ký khám từ xa + nhắc giờ chờ

Reviewer: design-review subagent (đọc độc lập, không mang context tạo tài liệu).
Phạm vi: `requirements.md` + `design.md` trong `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/`.
Đã spot-check mã nguồn thực tế để xác nhận các khẳng định của thiết kế về code hiện có.

Đây là **vòng sửa** (design.md §13 đã trả lời một vòng review trước: M1/M2/M3/N1/N2). Review này đánh giá lại toàn bộ, không giả định các sửa đó đúng cho tới khi đối chiếu code.

---

## A. Verified Assumptions (đã đối chiếu code — ĐÚNG)

- **V1.** `sortQueue` + `PRIORITY_RANK` tồn tại đúng như mô tả. `queue.ts`: `PRIORITY_RANK = { urgent:0, appointment:1, normal:2 }`; `sortQueue` nhóm `in-exam`/`waiting`/khác và sắp theo priority rồi `number`. Thiết kế mở rộng (group 4 bậc + khóa `recall`/`checkedInAt`) khớp cấu trúc thật.
- **V2.** `STATUS` trong `queue.ts` ánh xạ `planned → 'waiting'` — đúng như §1.1/GĐ-2. `prefetchQueue` (`medplum.ts`) coi `planned` là active (`status === 'arrived' || 'planned' || 'in-progress'`) — đúng như §1.1.
- **V3.** `buildCheckIn` hiện hardcode `status: 'arrived'` và `extension: [queueNumber]`; `checkIn` dựng Encounter qua `buildCheckIn(input, …)`. Kế hoạch thêm `remote?: boolean` để đặt `status='planned'`/`origin` là khả thi, một điểm chạm.
- **V4.** `checkIn` có vòng `CHECK_IN_ATTEMPTS = 5`, `nextNumber`, `createResourceIfNoneExist` theo `visitCode`, idempotent theo `clientUuid`, `BusyError` → 503. Kế hoạch §2.1 (mở rộng `POST /api/queue` thay vì nhân đôi) chính xác và an toàn.
- **V5.** `cancelVisit` (`medplum.ts`) trả `'ok' | 'not-found' | 'not-waiting'` và chặn `enc.status !== 'arrived'`. Kế hoạch §2.3.1 (nới sang `planned`, giữ kiểu trả về) khớp code thật.
- **V6.** Mẫu `updateResource(..., ifMatch(enc))` + `isPreconditionFailed → 'not-waiting'` tồn tại trong `cancelVisit`. Các route mới (`arriveRemote`/`markNoShow`) tái dùng mẫu này là hợp lý.
- **V7.** `startOutboxWorker`/`runOutboxOnce` tồn tại trong `outbox.ts` với bất biến "không chạy chồng" (`running = running.then(...)`). Khuôn worker nhắc lịch §5.1 bám đúng.
- **V8.** `EXTENSIONS` trong `fhir-vn-model/identifiers.ts` là nơi tập trung URN; các URN mới (`origin`, `checkedInAt`, `noShowAt`, `reminder*`) chưa tồn tại và thiết kế đề xuất thêm — nhất quán, không mâu thuẫn code.
- **V9.** E2E `visit.mjs` thực sự có assertion (dòng 454) `missing.some(t => /đặt lịch/ && /nhắc lịch/)` và `bannerMissing` (dòng 443). Thiết kế §4.3/§8.3 xác định đúng ("~448–456") và coi việc cập nhật là bắt buộc.
- **V10.** `QueueItem` đã có trường `specialty` (dto.ts). `peopleAhead` lọc theo `item.specialty` là khả thi ở cấp DTO.
- **V11.** `toDisplayBoard` lọc `status === 'waiting'`/`'in-exam'`; `planned-remote` sẽ KHÔNG hiện trên màn hình công cộng — đúng với AC-6.4 (R1).

## B. Unverified / Wrong Assumptions (đối chiếu code — SAI hoặc chưa chứng minh)

- **W1 (dẫn tới finding HIGH-1).** Thiết kế (§1.7, §2.4, §6, bảng §9) khẳng định ETA dùng **"p50 theo chuyên khoa"** lấy từ `computeMetrics`/`VisitMetrics` (`services/bff/src/metrics.ts`). **ĐỐI CHIẾU CODE: SAI.** `computeMetrics` chỉ gom theo **bác sĩ** (`byDoctor`, khóa `doctorUserId ?? doctorName`) và một nhóm tổng `all`. `MetricsGroup`/`VisitMetrics` KHÔNG có bất kỳ phân rã theo `specialty` nào, và `FinishedVisit` không được gom theo chuyên khoa trong hàm này. Không tồn tại "p50 theo chuyên khoa" sẵn có để đọc.
- **W2 (đã xác nhận, không chặn).** §12.5/§1.6 giả định phòng khám demo chạy "một luồng/chuyên khoa" dựa trên `infra/trial.mjs`. Chưa đối chiếu `infra/trial.mjs` trong review này (file có tồn tại theo steering); thiết kế đã ghi đây là "quyết định mở cần xác nhận trước demo", nên không nâng thành finding chặn — nhưng nêu ở U-a để người hiện thực xác nhận.

---

## C. Findings

### HIGH-1 — "p50 theo chuyên khoa" không có nguồn trong `metrics.ts` (khẳng định code sai)

**Ở đâu:** design.md §1.7 ("chọn p50 theo chuyên khoa … Nguồn p50 thật: `computeMetrics`/`VisitMetrics`"), §2.4 ("chọn p50 theo **chuyên khoa** của item"), §6 ("M0 đường hàng chờ dùng p50-chuyên-khoa"), §12.4, bảng §9 ("× p50 chuyên khoa").

**Vấn đề:** Thiết kế xây toàn bộ công thức ETA trên "p50 theo chuyên khoa" và nói nguồn là `VisitMetrics`. Nhưng `computeMetrics` (đã đọc) **chỉ** tạo nhóm theo **bác sĩ** và một nhóm **tổng (`all`)** — không có trường nào cho p50 theo `noi`/`nhi`. `VisitMetrics.doctors[]` mang `name` + p50 của *bác sĩ*, không phải chuyên khoa; `VisitMetrics.all` trộn mọi chuyên khoa. Vì vậy câu "chọn p50 theo chuyên khoa" **không thực hiện được** với API hiện có — đây là khoảng trống tính đúng, không phải chi tiết nhỏ. Ngược đời hơn: §2.4 còn nói "p50 theo từng bác sĩ dùng ở worker" trong khi nguồn hiện có **chính là** theo bác sĩ, còn theo chuyên khoa thì **không** có.

Hệ quả nếu bỏ qua: người hiện thực hoặc (a) tưởng có sẵn p50-chuyên-khoa và dùng nhầm `all.p50` (trộn nhi + nội → sai lệch, đúng loại lỗi "ETA thổi phồng" mà finding M1 vòng trước muốn tránh), hoặc (b) phải tự thêm phân rã theo chuyên khoa trong `computeMetrics`/`FinishedVisit` — một thay đổi chưa được thiết kế mô tả, không nằm trong "sửa tối thiểu" §3.3, và chạm `metrics.ts` (R7 nói "không sửa `measureVisit`" nhưng không nói về `computeMetrics`).

**Fix cụ thể (chọn một, ghi vào §1.7 + §6 + §11):**
- (a) **Thêm phân rã theo chuyên khoa vào metrics**: mở rộng `FinishedVisit` để mang `specialty`, và `computeMetrics` tạo thêm `bySpecialty: Record<Specialty, MetricsGroup>` (hoặc hàm nhẹ `specialtyP50(finishedVisits): Record<Specialty, number|undefined>`). Đưa task này vào T2 (chạm BFF) và nêu rõ là thay đổi `metrics.ts`. Kèm test p50 tách theo chuyên khoa.
- (b) **Bỏ hẳn p50-chuyên-khoa ở M0**, chỉ dùng **hằng số dự phòng theo chuyên khoa** (nhi 8', nội 10') cho đường `GET /api/queue`, luôn đặt `etaRough` tùy nguồn; p50-thật (theo bác sĩ) chỉ dùng khi lượt đã gán bác sĩ (AC-2.3 lớp 1). Nếu chọn (b), **sửa** mọi câu "p50 theo chuyên khoa" thành "p50 theo bác sĩ nếu có, nếu không hằng số dự phòng theo chuyên khoa" cho khớp AC-2.3 và nguồn thật.

> Lưu ý: AC-2.3 (requirements) định nghĩa thứ tự p50-bác-sĩ → p50-chuyên-khoa → hằng số. Thiết kế §2.4 lại bỏ lớp p50-bác-sĩ khỏi đường hàng chờ và thêm lớp p50-chuyên-khoa *không có nguồn*. Hai tài liệu lệch nhau ở đúng điểm này (xem MEDIUM-2).

### MEDIUM-2 — Mâu thuẫn giữa requirements AC-2.3 và design §2.4 về nguồn p50

**Ở đâu:** requirements AC-2.3 vs design §2.4 + §12.4.

**Vấn đề:** AC-2.3 quy định ETA ưu tiên **p50 theo bác sĩ** (nếu lượt đã gán bác sĩ và đủ số liệu) → rồi **p50 theo chuyên khoa** → rồi **hằng số**. Design §2.4 quyết định đường `GET /api/queue` **bỏ p50-theo-bác-sĩ** ("p50 theo từng bác sĩ dùng ở worker, không ở đường hàng chờ") và chỉ dùng p50-chuyên-khoa + fallback. Nhưng phần lớn lượt chờ **chưa gán bác sĩ** (bác sĩ chỉ gán khi `markCalled`/mở hồ sơ), nên lớp p50-bác-sĩ của AC-2.3 gần như không áp dụng cho lượt đang chờ — điều này thực ra hợp lý, nhưng **thiết kế không nói rõ điều đó**, mà lại thay bằng một lớp (p50-chuyên-khoa) không có nguồn (HIGH-1). Người hiện thực sẽ không biết tài liệu nào thắng.

**Fix:** Trong §1.7/§2.4 ghi rõ: "lượt đang chờ thường chưa gán bác sĩ nên lớp p50-bác-sĩ của AC-2.3 hiếm khi áp dụng ở đường hàng chờ; M0 dùng [hằng số dự phòng theo chuyên khoa | p50-chuyên-khoa nếu bổ sung metrics theo HIGH-1]". Cập nhật AC-2.3 (hoặc thêm ghi chú) để requirements và design nhất quán về việc lớp nào thực sự chạy ở M0.

### MEDIUM-3 — `peopleAhead` lọc theo chuyên khoa nhưng `sortQueue` không phân vùng chuyên khoa: "ngay sau ca đang khám" nhập nhằng khi nhiều chuyên khoa song song

**Ở đâu:** design §1.5 (sortQueue + khóa `recall`/`checkedInAt`), §1.6 (`peopleAhead` lọc chuyên khoa).

**Vấn đề:** §1.6 (sửa M1) cho `peopleAhead` **lọc theo chuyên khoa**, giả định một bác sĩ/chuyên khoa. Nhưng §1.5 định nghĩa "chen ngay sau ca đang khám" bằng khóa `recall`/`checkedInAt` trên **một hàng `sortQueue` trộn mọi chuyên khoa** (hàng chờ là một dãy số chung trong ngày — đã xác nhận ở §1.6). Khi phòng khám chạy **đồng thời nhi + nội** (chính kịch bản §1.6 muốn tính ETA đúng), "ca đang khám" có thể là ca **nội**, còn người quay lại là **nhi** — "ngay sau ca đang khám" trên hàng trộn không có nghĩa rõ ràng với từng chuyên khoa. AC-3.2/AC-3.3 nói chen trong "cùng nhóm ưu tiên", nhưng không nói gì về chuyên khoa; §1.5 cũng không.

Đây là **mâu thuẫn giữa hai giả định mô hình**: §1.6 thừa nhận nhiều chuyên khoa song song (nên mới lọc), còn §1.5 ngầm giả định một hàng tuyến tính. Nếu bỏ qua, hành vi chen chỗ sau no-show khi có hai chuyên khoa song song là chưa xác định → test `sortQueue` sẽ phải tự quyết, lệch khỏi ý nghiệp vụ.

**Fix cụ thể (chọn và ghi vào §1.5):** Nêu rõ phạm vi của khóa `recall`/`checkedInAt`: "chen ngay sau ca đang khám **cùng chuyên khoa**", tức khóa `recall` chỉ so sánh giữa các lượt `waiting` **cùng `specialty`** (hoặc: thừa nhận M0 chỉ bảo đảm đúng khi một chuyên khoa hoạt động tại một thời điểm, và nêu điều này ở trang Phạm vi cùng giả định "một bác sĩ/chuyên khoa"). Bổ sung một ca test bảng `sortQueue` có hai chuyên khoa + một người quay lại để khóa ý nghĩa.

### MEDIUM-4 — `markCalled` không đổi, nhưng không có bước nào ĐẶT lại lượt N về `planned` khi bác sĩ "gọi tiếp"

**Ở đâu:** design §1.4, §2.3 (`markNoShow`), §3.3 ("`markCalled` KHÔNG đổi").

**Vấn đề:** Kịch bản no-show: tới lượt N (đăng ký từ xa, còn `planned`) mà N vắng → bác sĩ "gọi tiếp số kế". `markNoShow` chỉ áp dụng khi `status === 'planned'` và đặt `noShowAt`, **giữ `status = 'planned'`**. Nhưng "gọi tiếp số kế" nghĩa là bác sĩ mở hồ sơ **lượt kế** (gọi `markCalled` trên lượt kế → `in-progress`). Luồng này **chưa được mô tả ai gọi `markNoShow` và khi nào**: route `POST /api/queue/:id/no-show` là một hành động riêng do bác sĩ bấm (§2.3), tách khỏi `markCalled`. Vậy bác sĩ phải làm **hai thao tác** (bấm "gọi tiếp (chưa có mặt)" trên N, rồi mở lượt kế), hay một? Thiết kế không nói trình tự UI, và không nói điều gì xảy ra nếu bác sĩ mở thẳng lượt kế mà **quên** đánh dấu N (khi đó N vẫn `planned`, vẫn lọt `plannableVisits` như lượt chờ bình thường, ETA vẫn đếm... thực ra không đếm vì `planned-remote` bị loại khỏi `peopleAhead`). Chưa rõ ràng là một khoảng trống luồng.

**Fix:** Thêm vào §4.2/§2.3 mô tả trình tự: nút "Gọi tiếp (chưa có mặt)" trên hàng của N gọi `POST /:id/no-show` (đặt `noShowAt`), **sau đó** bác sĩ mở lượt kế như bình thường; HOẶC quy định rõ hai thao tác độc lập và hệ quả khi chỉ làm một. Nêu rõ `markNoShow` không tự kéo theo mở lượt kế và ngược lại.

### MEDIUM-5 — `arriveRemote` xoá `noShowAt` nhưng không nêu xử lý trạng thái nhắc lịch khi quay lại; thứ tự ưu tiên `missed` có thể chặn `soon` ngay cả sau khi arrive

**Ở đâu:** design §2.2 (`arriveRemote` "bỏ noShowAt, đặt checkedInAt"), §3.1 bước 3 + §3.2.1.

**Vấn đề:** `decideReminder` bước 3 ("nếu `noShow` … nếu đã `sentMissed` → không gửi"). Sau khi `arrive`, `noShow` thành false (route xoá `noShowAt`), nên bước 3 không còn chặn — đúng. NHƯNG: khi `arrive`, lượt quay lại nhánh `waiting`, `ahead` nhỏ (được chen ngay sau ca đang khám) → rất dễ `ahead <= soonAhead`. Nếu trước đó đã gửi `missed` thì `sentCount` đã tăng và `lastSentAt` gần → bước 1/2 (cap/quiet) có thể chặn `soon` một cách hợp lý. Điều này ổn, nhưng thiết kế **không nói** liệu sau `arrive` còn muốn một tin "sắp tới lượt" nữa không, hay chủ ý im. AC-4.8 nói "tin ETA tiếp tục bình thường" sau check-in — nhưng không nói `soon` có được coi là tin ETA và có bị `sentSoon` cũ chặn không. `sentSoon` có thể đã true (nếu từng gần tới lượt trước no-show) → sau arrive sẽ **không** có `soon` nữa dù khách vừa quay lại. Chưa rõ chủ ý.

**Fix:** Ghi rõ trong §3.1/§3.2.1: khi `arrive` sau no-show, có reset `sentSoon` để phát lại một tin "sắp tới lượt" không, hay giữ nguyên (im). Khuyến nghị nêu một quy tắc dứt khoát (ví dụ: giữ `sentSoon`, không phát lại — khách vừa tới quầy rồi, không cần nhắc "sắp tới lượt") và thêm test giờ-ảo cho chuyển no-show→arrive với `sentSoon=true` từ trước.

### NIT-6 — `CheckInInput.priority` là trường bắt buộc, mâu thuẫn câu "mặc định appointment nếu caller không truyền"

**Ở đâu:** design §1.1/§2.1 ("mặc định `priority = 'appointment'` nếu caller không truyền").

**Vấn đề:** `CheckInInput.priority: QueuePriority` là **bắt buộc** (queue.ts, đã đọc). "Nếu caller không truyền" chỉ áp dụng ở lớp Zod/route (`checkInBody`), không ở `buildCheckIn`. Câu chữ dễ khiến người hiện thực thêm default sai chỗ.

**Fix:** Đổi câu thành: "route `POST /api/queue` đặt `priority = 'appointment'` khi `remote===true` và client không gửi `priority`, trước khi dựng `CheckInInput`". Để `buildCheckIn`/`CheckInInput` giữ `priority` bắt buộc như hiện tại.

### NIT-7 — Giả định "một bác sĩ/chuyên khoa" dựa trên `infra/trial.mjs` chưa đối chiếu trong tài liệu

**Ở đâu:** design §1.6, §12.5, U-a.

**Vấn đề:** Giả định mô hình ETA phụ thuộc việc seed/kịch bản demo chạy một luồng/chuyên khoa; thiết kế viện dẫn `infra/trial.mjs` nhưng để ngỏ ("cần xác nhận trước demo"). Không chặn T1 (domain thuần) nhưng là rủi ro trình diễn nếu seed demo lại có hai bác sĩ cùng chuyên khoa.

**Fix:** Trước T4/demo, đối chiếu seed phòng khám demo thực tế (không chỉ `trial.mjs`) để chắc chắn mỗi chuyên khoa đang hoạt động chỉ một bác sĩ; nếu không, hạ kỳ vọng ETA hoặc ghi nhãn Phạm vi tương ứng.

### NIT-8 — Thay đổi chỉ số `group` trong `sortQueue` (2→3 cho done/cancelled) cần quét toàn repo giá trị tuyệt đối

**Ở đâu:** design §1.5 ("done/cancelled đổi 2 → 3").

**Vấn đề:** Thiết kế tự nhận "mọi nơi dựa vào `group` chỉ để sắp xếp" nhưng chưa chứng minh bằng grep. Đây đúng là rủi ro R1 đã nêu.

**Fix:** Trong T1, grep `group(` và các so sánh số thứ tự trạng thái; khẳng định không nơi nào so sánh giá trị tuyệt đối của `group`. (Đã là một bước giảm thiểu R1; nâng thành việc bắt buộc trong checklist T1.)

---

## D. Đánh giá các mục bắt buộc của brief (1–8)

1. **Cấp số từ xa dùng `Encounter.status='planned'`, không thêm Appointment/Slot/Schedule, tái dùng cấp số:** ĐẠT (§1.1, §2.1; xác nhận V3/V4). Out-of-scope §5 ghi rõ không dùng Appointment.
2. **Vãng lai nhận số cuối hàng, chỉ bác sĩ đẩy `urgent`:** ĐẠT (AC-1.2, AC-3.3; walk-in = không `remote` giữ `arrived`/`normal`, nhận số kế tiếp qua `nextNumber`).
3. **Giữ chỗ nhẹ + ảnh hưởng `sortQueue`/`PRIORITY_RANK`:** PHẦN LỚN ĐẠT nhưng còn MEDIUM-3 (chen "sau ca đang khám" nhập nhằng khi nhiều chuyên khoa) và MEDIUM-4 (trình tự no-show chưa rõ).
4. **Idempotent (clientUuid + ifNoneExist, điểm chốt, failedEntries):** ĐẠT cho đăng ký (tái dùng `checkIn`, V4). Các route một-update (`arriveRemote`/`markNoShow`/cancel) dùng `If-Match` một bản ghi — không phải bundle nhiều mục nên "failedEntries" không áp dụng; thiết kế nêu đúng (§2.2 "chỉ 1 update nên an toàn").
5. **Nhắc giờ theo luật chống spam + "15 phút" chỉ là cờ cảnh báo + test giờ ảo + đỏ-khi-gỡ:** ĐẠT (§3.1 decideReminder, AC-4.2/4.3, §8.1). Ngữ nghĩa `delayed` khi `now` trôi (M3) đã xử lý rõ.
6. **SMS chính/Zalo phụ, M0 mô phỏng có nhãn, không PII sức khỏe, nhãn + trang Phạm vi:** ĐẠT (§3.1 `pickChannel`, AC-5.*, §4.3 Scope/DemoBanner, §8.3 cập nhật e2e).
7. **BFF lớp duy nhất gọi Medplum; web không import @medplum; tenant từ phiên; log fail-closed không PII; chi phí FHIR:** ĐẠT (NFR-1..5, §6, §2 dùng `ctx.guard`/`ctx.record`). Lưu ý HIGH-1 ảnh hưởng "chi phí FHIR" nếu phải thêm truy vấn metrics theo chuyên khoa.
8. **Phân tách M0/M1 rõ + tách spec tasks:** ĐẠT (bảng §9, §11 T1–T5). T2 cần bổ sung công việc metrics-theo-chuyên-khoa nếu chọn fix (a) của HIGH-1.

---

## E. Kết luận

Thiết kế vững ở phần tái dùng cơ chế cấp số/idempotent/worker và phần chống spam (đã xử lý tốt M1/M2/M3 vòng trước). Tuy nhiên còn **1 HIGH** (khẳng định sai về nguồn "p50 theo chuyên khoa" — không tồn tại trong `metrics.ts`) và **4 MEDIUM** (mâu thuẫn requirements/design về nguồn p50; nhập nhằng "chen sau ca đang khám" khi nhiều chuyên khoa; trình tự no-show chưa rõ; xử lý trạng thái nhắc lịch khi arrive sau no-show). Theo quy tắc máy móc (>0 HIGH/MEDIUM ⇒ CHANGES_REQUESTED).

**Verdict: CHANGES_REQUESTED.**
