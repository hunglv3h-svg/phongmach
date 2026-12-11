# Kế hoạch triển khai — Đặt lịch / đăng ký khám từ xa + nhắc giờ chờ ("Bốc số từ xa")

> Worktree: `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio` (base `main`, nhánh `feat/dat-lich-nhac-gio`).
> Mọi đường dẫn dưới đây là **tuyệt đối trong worktree này**. KHÔNG dùng đường dẫn tương đối (sẽ rơi vào workspace cha).
> Nguồn sự thật: `requirements.md` + `design.md` (cùng thư mục task). Đây là kế hoạch **triển khai, không thiết kế lại** — mọi quyết định đã chốt trong design, chỉ bám sát.
>
> Môi trường: Windows + Git Bash, pnpm 12.8.1, Node ≥ 22. Lệnh kiểm thử (xác minh từ `package.json`):
> - Typecheck toàn repo: `pnpm typecheck`
> - Unit (không cần Medplum): `pnpm test` (hoặc theo gói: `pnpm --filter @phongmach/clinical test`)
> - Integration (cần stack Medplum đang chạy): `pnpm --filter @phongmach/bff test:integration`
> - E2E (cần stack + seed + BFF + web): `pnpm e2e` (bài liên quan nhất: `pnpm --filter @phongmach/clinic-web e2e:visit`)

## Giá trị mặc định đã chốt (dùng đúng, cấu hình được)

- `deltaMinutes = 20`, `quietMinutes = 15`, `maxPerVisit = 4`, `soonAhead = 2` → `DEFAULT_SPAM_POLICY`.
- ETA hằng số dự phòng theo chuyên khoa: **nhi = 8 phút/lượt (480 s)**, **nội = 10 phút/lượt (600 s)**.
- Ngưỡng cờ cảnh báo lễ tân `etaWarn`: lệch > **15 phút** so với ETA đã báo khách gần nhất.
- Giả định M0: mỗi chuyên khoa đang hoạt động có **một bác sĩ khám tuần tự**.

## Bất biến an toàn PHẢI GIỮ trong toàn bộ tính năng (kiểm lại ở mỗi T)

1. **BFF là lớp DUY NHẤT gọi Medplum.** `apps/clinic-web` KHÔNG import `@medplum/*` (giữ 0 import); web chỉ gọi `/api/...` qua `api.ts` và chỉ import *type* từ package dùng chung.
2. **Tenant lấy từ phiên JWT đã ký** (`req.session!.tenant`), KHÔNG từ tham số request. Store lấy theo `ctx.store(req)`.
3. **Nhật ký truy cập fail-closed, không PII.** Gọi `ctx.record(...)` TRƯỚC khi trả dữ liệu; ghi lỗi ⇒ request lỗi, không dữ liệu nào rời BFF. Dòng nhật ký KHÔNG chứa SĐT/tên/nội dung tin/token — chỉ `resourceIds` (id), `resultCount`, `queryKind`/`reason` (không PII).
4. **Giao dịch Medplum không nguyên tử.** Mọi ghi tạo mới dùng `createResourceIfNoneExist` theo định danh xác định (`clientUuid` + `ifNoneExist` / `visitCode`); KHÔNG `PUT` theo id client. Route một-update dùng `If-Match` (`ifMatch(enc)` đã có) và xử lý precondition 412 → trả 409 (`isPreconditionFailed(err)`), KHÔNG bịa rollback.
5. **Mọi phần mô phỏng có NHÃN trên màn hình** và liệt kê ở trang "Phạm vi" (`Scope.tsx`) + dải nhãn (`DemoBanner.tsx`). Áp dụng: nhắc giờ SMS/Zalo (chỉ xem trước, M0).
6. **Tin nhắc KHÔNG chứa dữ liệu sức khỏe** (chẩn đoán/triệu chứng/thuốc/lý do khám). Mọi trường người dùng nhập đưa vào tin phải qua `zaloField`; SĐT người nhận che bằng `maskPhone`.
7. **Quy tắc hẹn giờ/nhắc lịch test bằng thời gian ảo** (đồng hồ tiêm vào, KHÔNG `sleep`); mỗi biện pháp an toàn có test **đỏ-khi-gỡ** (mutation).
8. **Không phá hành vi hàng chờ hiện có:** luồng khám, màn hình chờ (`toDisplayBoard` chỉ hiện `in-exam`/`waiting`), số đo thời gian khám (`measureVisit`/`computeMetrics` dùng `examOpened`, KHÔNG dùng `period.start`/`checkedInAt`), và các bài e2e hiện tại.

---

## T1 — Domain thuần (`packages/clinical` + extension URN) — KHÔNG chạm Medplum

Làm trước vì không phụ thuộc Medplum; mọi hàm thuần, test bằng thời gian ảo. Hoàn thành T1 là điều kiện tiên quyết cho T2.

- [ ] 1. Thêm extension URN mới vào `EXTENSIONS` trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\packages\fhir-vn-model\src\identifiers.ts`.
      Thêm: `origin: 'urn:phongmach:ext:nguon-dang-ky'` (valueCode); `checkedInAt: 'urn:phongmach:ext:check-in-luc'` (valueDateTime); `noShowAt: 'urn:phongmach:ext:chua-co-mat'` (valueDateTime); `reminderSentCount: 'urn:phongmach:ext:nhac-so-tin'` (valueInteger); `reminderLastSentAt: 'urn:phongmach:ext:nhac-gui-luc'` (valueDateTime); `reminderLastEtaAt: 'urn:phongmach:ext:nhac-eta-da-bao'` (valueDateTime); `reminderSentSoon: 'urn:phongmach:ext:nhac-da-bao-sap-toi'` (valueBoolean); `reminderSentMissed: 'urn:phongmach:ext:nhac-da-bao-qua-luot'` (valueBoolean). Giữ nguyên các khóa cũ.
      Files: `packages/fhir-vn-model/src/identifiers.ts`
      Verify: `pnpm --filter @phongmach/fhir-vn-model typecheck` — không lỗi.

- [ ] 2. Mở rộng DTO hiển thị trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\packages\clinical\src\dto.ts`.
      Thêm `'planned-remote'` vào `QueueStatus` (cấp hiển thị, không đụng enum lưu trữ). Thêm `QUEUE_STATUS_LABEL: Record<QueueStatus, string>` (ví dụ `'planned-remote': 'Đã đăng ký · chưa tới'`, `waiting: 'Đang chờ'`, `'in-exam': 'Đang khám'`, `done: 'Xong'`, `cancelled: 'Hủy'`). Thêm vào `QueueItem` các trường tùy chọn: `remote?: boolean`, `checkedInAt?: string`, `noShow?: boolean`, `etaAt?: string`, `etaRough?: boolean`, `etaWarn?: boolean`.
      Files: `packages/clinical/src/dto.ts`
      Verify: `pnpm --filter @phongmach/clinical typecheck` — không lỗi.

- [ ] 3. Mở rộng `queue.ts` trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\packages\clinical\src\queue.ts` (sửa tối thiểu, giữ bất biến). **Trước khi đổi chỉ số nhóm `done`/`cancelled` 2→3, thực hiện CHECKLIST GREP ở mục T1-CHECKLIST bên dưới.**
      - `CheckInInput`: thêm `remote?: boolean` (giữ `priority: QueuePriority` **bắt buộc** — KHÔNG default trong `buildCheckIn`).
      - `buildCheckIn`: khi `input.remote === true` đặt `status = 'planned'` và thêm extension `{ url: EXTENSIONS.origin, valueCode: 'remote' }` (ghi ngay lúc tạo, bên cạnh `queueNumber`). Khi `remote` vắng/false: giữ nguyên hành vi hiện tại (`status = 'arrived'`, không ghi `origin`).
      - `STATUS`/`toQueueItem`: map `planned → 'planned-remote'`, `arrived → 'waiting'` (như cũ). Trong `toQueueItem` điền `remote` = có extension `origin='remote'`; `checkedInAt` = extension `checkedInAt`; `noShow` = có extension `noShowAt`. **Đọc `remote` từ extension `origin`, KHÔNG suy từ `status`** (sau check-in status='arrived' vẫn phải biết là lượt từ xa).
      - `sortQueue`: nhóm 4 bậc — `in-exam` 0, `waiting` 1, `planned-remote` 2, `done`/`cancelled` 3; `group` chỉ dùng để lấy dấu của hiệu khi sort (không so sánh giá trị tuyệt đối). Trong nhóm `waiting` cùng `PRIORITY_RANK`, thêm khóa `recall` **đứng sau `PRIORITY_RANK`, trước `number`**, và khóa này CHỈ so sánh giữa các lượt `waiting` **cùng `specialty`**: `recall = (i) => i.checkedInAt ? 0 : 1`; cùng `recall=0` sắp theo `checkedInAt` tăng dần; cùng `recall=1` sắp theo `number`. Người quay lại (có `checkedInAt`) chen ngay sau ca đang khám cùng chuyên khoa, không vượt mặt `urgent`.
      - `markCalled`: **KHÔNG đổi** (no-show là route riêng, không đi qua `markCalled`).
      Files: `packages/clinical/src/queue.ts`
      Verify: `pnpm --filter @phongmach/clinical test` — các test `queue` cũ vẫn xanh (chạy sau khi viết test mới ở mục 6).

- [ ] 4. Tạo `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\packages\clinical\src\eta.ts` — hàm thuần ETA.
      - `peopleAhead(sorted: QueueItem[], target: QueueItem): number`: trên danh sách đã `sortQueue`, đếm lượt đứng **trước** `target` còn phải khám gồm `in-exam` và `waiting`; **lọc `i.specialty === target.specialty`**; KHÔNG đếm `planned-remote`/`done`/`cancelled`.
      - `estimateEta(input: EtaInput): Eta` với `EtaInput = { now: Date; ahead: number; p50Seconds?: number; fallbackSeconds: number }` và `Eta = { at: string; rough: boolean }`: nếu `p50Seconds` có và > 0 → `at = now + ahead*p50Seconds`, `rough=false`; ngược lại → `at = now + ahead*fallbackSeconds`, `rough=true`. **KHÔNG bao giờ nhận/dùng `all.p50`.**
      - Export hằng số dự phòng theo chuyên khoa cấu hình được: `DEFAULT_FALLBACK_SECONDS: Record<Specialty, number> = { nhi: 480, noi: 600 }`.
      Files: `packages/clinical/src/eta.ts`
      Verify: `pnpm --filter @phongmach/clinical typecheck` — không lỗi.

- [ ] 5. Tạo `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\packages\clinical\src\reminder.ts` — mẫu tin + chống spam + đọc/ghi trạng thái (hàm thuần). Tái dùng `zaloField`, `maskPhone` (từ `@phongmach/fhir-vn-model`), `vnDay` (`time.ts`).
      - Type: `ReminderMilestone = 'registered' | 'soon' | 'delayed' | 'missed'`; `ReminderChannel = 'sms' | 'zalo'`; `ReminderParams`, `ReminderMessage` (lines văn bản thuần, `recipient?` đã `maskPhone`), `SpamPolicy`, `DEFAULT_SPAM_POLICY = { deltaMinutes:20, quietMinutes:15, maxPerVisit:4, soonAhead:2 }`, `ReminderState`, `ReminderDecision` theo §3.1 design.
      - `pickChannel(hasPhone, hasZalo): ReminderChannel | undefined` — SMS nếu có SĐT hợp lệ → Zalo → undefined (không gửi).
      - `reminderMessage({ clinic, patientName?, number, etaAt, milestone, channel, phone? })` — dựng `lines` **không chứa dữ liệu sức khỏe**, chỉ: tên phòng khám, (tùy chọn) tên khách đã `zaloField`, số thứ tự, giờ ước tính (giờ VN "khoảng HH:MM"), câu theo mốc; `recipient` = `maskPhone(phone)` nếu có.
      - `decideReminder({ now, ahead, etaAt?, noShow, state, policy }): ReminderDecision` — thứ tự kiểm (ưu tiên mốc `missed > soon > delayed`, mỗi lần CHỈ một mốc): (1) `sentCount >= maxPerVisit` → không gửi `reason:'cap'`; (2) `lastSentAt` và `now - lastSentAt < quietMinutes` → `reason:'quiet'`; (3) nếu `noShow`: chưa `sentMissed` → gửi `missed`, đã `sentMissed` → `reason:'missed-sent'` (no-show KHÔNG xét soon/delayed); (4) `ahead <= soonAhead` và chưa `sentSoon` → gửi `soon`; (5) có `etaAt` và `lastNotifiedEtaAt` và `|etaAt - lastNotifiedEtaAt| >= deltaMinutes` → gửi `delayed`; (6) còn lại → `reason:'no-change'`. `reason` KHÔNG chứa PII.
      - `readReminderState(enc): ReminderState` / `applyReminder(enc, decision, etaAt, now): Encounter` — đọc/ghi 5 extension `reminder*` (round-trip), hàm thuần nhận/trả `Encounter`, không gọi mạng. `applyReminder` tăng `sentCount`, đặt `lastSentAt=now`, và theo mốc: `lastNotifiedEtaAt=etaAt` (soon/delayed), `sentSoon=true` (soon), `sentMissed=true` (missed).
      - `plannableVisits(sorted: QueueItem[]): QueueItem[]` — gồm `waiting` + `planned-remote` chưa no-show + `planned-remote` đang no-show (để phát đúng một `missed`); loại `in-exam`/`done`/`cancelled`.
      Files: `packages/clinical/src/reminder.ts`
      Verify: `pnpm --filter @phongmach/clinical typecheck` — không lỗi.

- [ ] 6. Export các API mới qua `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\packages\clinical\src\index.ts` và viết unit test giờ-ảo (mutation-first).
      - `index.ts`: thêm `export * from './eta.js';` và `export * from './reminder.js';`.
      - Tạo `packages/clinical/src/eta.test.ts`: `peopleAhead` (bỏ qua `planned-remote`/`done`/`cancelled`; **chỉ cùng chuyên khoa** — ca "nhi sau 4 nội + 1 nhi → ahead=1", ĐỎ-KHI-GỠ bộ lọc chuyên khoa); `estimateEta` (p50 vs fallback, cờ `rough`, **ĐỎ-KHI-GỠ** nếu dùng `all.p50` thay fallback theo chuyên khoa).
      - Tạo `packages/clinical/src/reminder.test.ts`: `pickChannel`; `reminderMessage` mọi mốc (gồm `missed`) **không chứa dữ liệu sức khỏe**, `zaloField` lọc tên (ĐỎ-KHI-GỠ `zaloField`), `recipient` đã `maskPhone` (ĐỎ-KHI-GỠ `maskPhone`); `readReminderState`/`applyReminder` round-trip gồm `sentMissed`; `decideReminder` thời gian ảo mỗi quy tắc một test ĐỎ-KHI-GỠ: **cap**, **quiet**, **delta**, **soon chỉ một lần**; **no-show** phát đúng một `missed` rồi thôi, không soon/delayed khi no-show; **no-show→arrive** giữ `sentMissed` (không phát lại missed) + giữ `sentSoon=true` (KHÔNG phát lại soon, ĐỎ-KHI-GỠ nếu reset `sentSoon`) nhưng CÓ thể phát `delayed`; **hàng kẹt `now` trôi `ahead` không đổi** → số tin `delayed` bị `quiet`/`cap` giới hạn, ưu tiên `missed>soon>delayed`.
      - Mở rộng `packages/clinical/src/queue.test.ts` (hoặc file test queue hiện có): `buildCheckIn` remote (status `planned`, priority `appointment` do route gán — ở test truyền priority='appointment', extension `origin='remote'`); walk-in (không remote) giữ `status='arrived'` không có `origin`; `toQueueItem` map `planned-remote`/`remote`/`noShow`/`checkedInAt`; `sortQueue` chen-sau-ca-đang-khám + không vượt `urgent` (**ĐỎ-KHI-GỠ khóa `recall`**); **ca hai chuyên khoa + một người quay lại** khẳng định người quay lại `nhi` chen ngay sau ca đang khám CÙNG chuyên khoa (nhi), không theo ca `nội`, không vượt `urgent` (**ĐỎ-KHI-GỠ giới hạn `recall` theo chuyên khoa**).
      Files: `packages/clinical/src/index.ts`, `packages/clinical/src/eta.test.ts`, `packages/clinical/src/reminder.test.ts`, `packages/clinical/src/queue.test.ts`
      Verify: `pnpm --filter @phongmach/clinical test` — toàn bộ test clinical (cũ + mới) xanh. Chứng minh mutation: tạm gỡ từng biện pháp (bộ lọc chuyên khoa, khóa `recall`, nhánh cap/quiet/delta/soon, `zaloField`) và xác nhận test tương ứng ĐỎ, rồi khôi phục.

### T1-CHECKLIST (bắt buộc trước khi đổi chỉ số nhóm `done`/`cancelled` 2→3 — §11, NIT-8, R1)

- [ ] 7. Grep toàn repo worktree và khẳng định không nơi nào so sánh **giá trị tuyệt đối** của `group`/thứ tự `QueueStatus`.
      Lệnh (chạy trong worktree):
      - `grep -rn "group(" "d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\packages" "d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services" "d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\apps"`
      - `grep -rnE "group\([^)]*\)\s*(===|!==|==|>=|<=|>|<)\s*[0-9]" <các thư mục trên>` và `grep -rnE "status\s*(===|!==)\s*'(waiting|in-exam|done|cancelled|planned-remote)'" <các thư mục trên>`
      Khẳng định bằng chứng grep rằng mọi dùng `group(` chỉ nằm trong biểu thức sort (lấy dấu của hiệu `group(a)-group(b)`), không có so sánh với hằng số (`=== 2`, `=== 3`, `> 1`, ...). Nếu phát hiện so sánh giá trị tuyệt đối, **phải sửa nơi đó cùng lúc** với thay đổi 2→3 và ghi vào `verification.md` (T5).
      Files: (chỉ kiểm chứng; ghi kết quả vào `verification.md` ở T5)
      Verify: Dán kết quả grep vào ghi chú; chạy lại `pnpm --filter @phongmach/clinical test` (gồm ca sortQueue hai chuyên khoa) — xanh.

---

## T2 — Store / BFF (routes + audit + ETA làm giàu hàng chờ) — cần T1 xong

Phụ thuộc T1 (type + hàm thuần). Tất cả route trong `services/bff/src/routes/clinical.ts`; dùng `ctx.guard`/`ctx.record`; dùng `ifMatch(enc)`/`isPreconditionFailed(err)` đã có trong `medplum.ts`.

- [ ] 8. Thêm `AuditAction` mới vào `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\audit.ts`.
      Thêm vào union `AuditAction`: `'remote-register'`, `'remote-arrive'`, `'remote-no-show'`, `'reminder-preview'`, `'reminder-send'` (dự phòng cho worker T5). Không ghi nội dung tin/SĐT/tên trong bất kỳ action nào.
      Files: `services/bff/src/audit.ts`
      Verify: `pnpm --filter @phongmach/bff typecheck` — không lỗi.

- [ ] 9. Mở rộng interface `ClinicStore` trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\store.ts` và cài đặt trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\medplum.ts`.
      - `store.ts`: thêm chữ ký `arriveRemote(encounterId: string, now: Date): Promise<'ok' | 'not-found' | 'not-planned'>`; `markNoShow(encounterId: string, now: Date): Promise<'ok' | 'not-found' | 'not-waiting'>`; `doctorP50(fromDay: string, limit: number): Promise<Map<string, number>>` (map `{doctorUserId → p50Seconds}`). Nới mô tả `cancelVisit` (giữ nguyên kiểu trả về).
      - `medplum.ts` `cancelVisit`: nới điều kiện `if (enc.status !== 'arrived' && enc.status !== 'planned') return 'not-waiting';` (còn lại giữ nguyên: 1 update + `ifMatch` + 412→`not-waiting`). Lượt `in-progress`/`finished`/`cancelled` vẫn `not-waiting`.
      - `medplum.ts` `arriveRemote`: đọc Encounter; không có → `not-found`; `status !== 'planned'` → `not-planned`; cập nhật `{ ...enc, status:'arrived', extension: [bỏ noShowAt, thêm/ghi đè checkedInAt=now.toISOString()] }` + `updateResource(..., ifMatch(enc))`; 412 → `not-planned` (ai đó vừa đổi). KHÔNG đụng `reminder*`/`period.start`.
      - `medplum.ts` `markNoShow`: đọc Encounter; không có → `not-found`; `status !== 'planned'` → `not-waiting`; cập nhật thêm extension `noShowAt=now`, giữ `status='planned'`, `ifMatch`; 412 → `not-waiting`.
      - `medplum.ts` `doctorP50`: dựng từ `finishedVisits(fromDay, limit)` + `computeMetrics` (không sửa `metrics.ts`); trả map `doctorUserId → p50Seconds` cho các bác sĩ có `p50Seconds`. **Một** truy vấn (tái dùng `finishedVisits`), không đọc từng item.
      Files: `services/bff/src/store.ts`, `services/bff/src/medplum.ts`
      Verify: `pnpm --filter @phongmach/bff typecheck` — không lỗi. (Cập nhật mọi cài đặt `ClinicStore` khác — ví dụ store giả trong test — để biên dịch được.)

- [ ] 10. Làm giàu `listQueue` với ETA tại tầng route `GET /api/queue` trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\routes\clinical.ts`.
      Trước khi trả: `sorted = sortQueue(items)`; gọi `store.doctorP50(...)` **một lần**; với mỗi lượt chờ tính `ahead = peopleAhead(sorted, item)` (cùng chuyên khoa), chọn p50 theo **đúng hai lớp**: Lớp 1 — nếu `item.doctorUserId` có trong map → `p50Seconds` đó; Lớp 2 — ngược lại không truyền `p50Seconds` → `estimateEta` dùng `DEFAULT_FALLBACK_SECONDS[item.specialty]`, `rough=true`. Gán `etaAt`/`etaRough` từ kết quả; `etaWarn = lastNotifiedEtaAt (từ extension reminderLastEtaAt) có và |etaAt - lastNotifiedEtaAt| > 15 phút`. **TUYỆT ĐỐI KHÔNG dùng `all.p50`.** ETA tính ở BFF, không ở web. Giữ `ctx.record(req, 'queue-read', ...)`.
      Files: `services/bff/src/routes/clinical.ts` (và helper trong `medplum.ts`/`listQueue` nếu cần đọc `reminderLastEtaAt` ra `QueueItem` — nếu dễ hơn thì để `toQueueItem` không mang `etaAt`, route tự tính; đọc `reminderLastEtaAt` qua một helper nhỏ).
      Verify: `pnpm --filter @phongmach/bff typecheck` — không lỗi; kiểm hành vi ở integration test (mục 14).

- [ ] 11. Mở rộng `POST /api/queue` (đăng ký từ xa) trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\routes\clinical.ts`.
      - `checkInBody`: thêm `remote: z.boolean().optional()`.
      - Khi `remote === true` và client KHÔNG gửi `priority`: **route** đặt `priority = 'appointment'` **trước khi** dựng `CheckInInput` (không default trong `buildCheckIn`). Truyền `remote` + `priority` xuống `store.checkIn(...)`.
      - Ghi `AuditAction` `'remote-register'` (khi `remote===true`) thay cho `'check-in'`: `resourceIds=[patientId, encounterId]`, `resultCount = created?1:0`. Idempotent y hệt check-in (`createResourceIfNoneExist` theo `visitCode`, `BusyError → 503 busy`).
      Files: `services/bff/src/routes/clinical.ts`
      Verify: `pnpm --filter @phongmach/bff typecheck` — không lỗi.

- [ ] 12. Thêm route check-in / no-show cho lượt từ xa trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\routes\clinical.ts`.
      - `POST /api/queue/:id/checkin` — `preHandler: ctx.guard('remote-arrive', ...ALL_ROLES)`: gọi `store.arriveRemote(id, now)`; `not-found` → 404; `not-planned` → 409 (`{ error:'not-planned', message:'Chỉ check-in được lượt đã đăng ký chưa tới' }`); ok → `ctx.record(req,'remote-arrive',{ resourceIds:[id] })`, trả `{ ok:true }`.
      - `POST /api/queue/:id/no-show` — `preHandler: ctx.guard('remote-no-show', ...CLINICAL_ROLES)` (chỉ bác sĩ/chủ): gọi `store.markNoShow(id, now)`; `not-found` → 404; `not-waiting` → 409; ok → `ctx.record(req,'remote-no-show',{ resourceIds:[id] })`, trả `{ ok:true }`. **markNoShow KHÔNG tự mở lượt kế; markCalled KHÔNG tự đánh dấu no-show** (hai thao tác độc lập).
      Files: `services/bff/src/routes/clinical.ts`
      Verify: `pnpm --filter @phongmach/bff typecheck` — không lỗi.

- [ ] 13. Thêm route xem trước tin nhắc (mô phỏng) `GET /api/queue/:id/reminder-preview` trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\routes\clinical.ts`.
      `preHandler: ctx.guard('reminder-preview', ...ALL_ROLES)`. Đọc lượt + bệnh nhân (qua store), tính `ahead`/`etaAt` như đường hàng chờ, chọn mốc (ví dụ `registered` nếu chưa gửi gì, `soon` khi `ahead<=soonAhead`, `missed` nếu đang no-show), chọn kênh `pickChannel`, dựng `reminderMessage(...)`. Trả `{ simulated:true, channel, recipient?, lines, milestone }`. Ghi `AuditAction` `'reminder-preview'`, `resourceIds=[patientId, encounterId]`, **KHÔNG ghi nội dung tin**. Nếu không có SĐT và không có Zalo → `pickChannel` trả undefined → trả `{ simulated:true, channel:null, lines:[...], note:'sẽ không gửi được' }` (không tạo việc gửi).
      Files: `services/bff/src/routes/clinical.ts`
      Verify: `pnpm --filter @phongmach/bff typecheck` — không lỗi.

- [ ] 14. Viết integration test cho T2 (cần stack Medplum). Tạo file dưới `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\test\integration\` (ví dụ `remote.integration.test.ts`), theo khuôn các test integration hiện có; dùng `createTenantProject` cho phòng khám tạm, KHÔNG thăm dò phòng khám demo; dọn hàng chờ đầu/cuối.
      Ca kiểm (mutation-first ở đâu nêu rõ):
      - Đăng ký từ xa `POST /api/queue {remote:true}` → tạo `planned`, priority `appointment`; gửi lại cùng `clientUuid` → `created:false`, không cấp số mới (**ĐỎ-KHI-GỠ** idempotent `createResourceIfNoneExist`).
      - `POST /api/queue/:id/checkin`: `planned → arrived`, đặt `checkedInAt`; 409 khi lượt không `planned`.
      - `POST /api/queue/:id/no-show`: đặt `noShowAt`, giữ `planned`; 409 khi đã `arrived`.
      - `POST /api/queue/:id/cancel`: hủy được lượt `planned`; **ĐỎ-KHI-GỠ** nới điều kiện → hủy được `planned`; **KHÔNG** hủy được `in-progress`/`finished` (409).
      - `GET /api/queue` trả `etaAt`/`etaRough`/`remote`/`noShow` hợp lệ; **KHÔNG** dùng `all.p50`.
      - Nhật ký `remote-register`/`remote-arrive`/`remote-no-show`/`reminder-preview` được ghi và **không chứa PII** (SĐT/tên/nội dung tin) — **ĐỎ-KHI-GỠ** nếu nhét SĐT/tên vào dòng nhật ký.
      Files: `services/bff/test/integration/remote.integration.test.ts` (+ cập nhật store giả nếu có unit test BFF chạm `ClinicStore`)
      Verify: Dựng stack (`infra/dev-up.sh` hoặc `pnpm stack:up && pnpm seed`), rồi `pnpm --filter @phongmach/bff test:integration` — xanh. (Lưu ý F5: hạn mức đăng nhập Medplum 5 lần/phút/IP — nếu 429 ở khâu dựng, chờ 1 phút; không phải lỗi mã.)

---

## T3 — Web (`apps/clinic-web`) — cần T2 xong

Chỉ thêm, không đổi luồng khám. Mọi gọi qua `api.ts`; chỉ import *type*; KHÔNG import `@medplum/*`.

- [ ] 15. Mở rộng `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\apps\clinic-web\src\api.ts`.
      Thêm: `remoteRegister(token, body: CheckInRequest & { remote: true })` → `POST /api/queue` trả `{ item: QueueItem; created: boolean }`; `arriveRemote(token, id)` → `POST /api/queue/${id}/checkin`; `noShow(token, id)` → `POST /api/queue/${id}/no-show`; `reminderPreview(token, id)` → `GET /api/queue/${id}/reminder-preview` trả kiểu `ReminderPreview` (khai interface `ReminderPreview` tại `api.ts` hoặc import *type* nếu đặt trong clinical). Giữ `request<...>` theo mẫu hiện có.
      Files: `apps/clinic-web/src/api.ts`
      Verify: `pnpm --filter @phongmach/clinic-web typecheck` — không lỗi.

- [ ] 16. Tạo thành phần form đăng ký từ xa `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\apps\clinic-web\src\queue\RemoteRegister.tsx`.
      Lễ tân: chọn/tạo bệnh nhân (tái dùng luồng tạo nhanh hiện có) → chọn chuyên khoa → "Đăng ký từ xa". Sinh `clientUuid` **một lần** (giữ qua gửi lại, như luồng check-in hiện có). Sau khi tạo hiện số + ETA + nút "Xem trước tin nhắc". `data-testid` cho e2e (ví dụ `remote-register`, `remote-register-submit`).
      Files: `apps/clinic-web/src/queue/RemoteRegister.tsx` (+ đấu nối vào trang hàng chờ hiện có)
      Verify: `pnpm --filter @phongmach/clinic-web typecheck` — không lỗi; `pnpm --filter @phongmach/clinic-web build` — build được.

- [ ] 17. Tạo thành phần xem trước tin nhắc `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\apps\clinic-web\src\queue\ReminderPreview.tsx` theo khuôn `apps/clinic-web/src/visit/ZaloPreview.tsx`.
      Badge mô phỏng `MÔ PHỎNG: không có tin nhắn nào được gửi` (`data-testid="reminder-simulated"`), hiển thị kênh (SMS/Zalo), người nhận đã che, các dòng tin (văn bản thuần), câu giải thích "tin không chứa dữ liệu sức khỏe". `data-testid="reminder-preview"`. Lấy nội dung từ `api.reminderPreview(...)`.
      Files: `apps/clinic-web/src/queue/ReminderPreview.tsx`
      Verify: `pnpm --filter @phongmach/clinic-web typecheck` + `build` — không lỗi.

- [ ] 18. Mở rộng thành phần hàng chờ hiện có (nơi render `queue-row`) trong `apps/clinic-web/src/queue/` để hiển thị trạng thái/ETA/nhãn/cờ + nút thao tác.
      - Nhãn trạng thái dùng `QUEUE_STATUS_LABEL` (gồm `Đã đăng ký · chưa tới`), ETA "khoảng HH:MM", chip `MÔ PHỎNG`/`ước tính thô` khi `etaRough`, nhãn `Chưa có mặt` khi `noShow`, **cờ cảnh báo** khi `etaWarn`.
      - Nút **"Check-in"** cho lượt `planned-remote` → `api.arriveRemote`.
      - Nút **"Gọi tiếp (chưa có mặt)"** đặt NGAY trên hàng của lượt N (`planned-remote`), chỉ hiện cho bác sĩ (role doctor/owner) → `api.noShow(token, id)` cho **đúng lượt N** (không tự mở lượt kế). Mở lượt kế vẫn là thao tác mở hồ sơ bình thường.
      - Nút "Xem trước tin nhắc" mở `ReminderPreview`.
      Files: thành phần hàng chờ hiện có (tìm file render `queue-row` trong `apps/clinic-web/src/queue/`), có thể cập nhật trang hàng chờ cha.
      Verify: `pnpm --filter @phongmach/clinic-web typecheck` + `build` — không lỗi.

---

## T4 — Nhãn mô phỏng + tài liệu + E2E — cần T3 xong

- [ ] 19. Cập nhật trang "Phạm vi" `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\apps\clinic-web\src\components\Scope.tsx` (theo §4.3 design, nguyên văn tinh thần).
      - Thêm vào `REAL`: mục "Đăng ký khám từ xa ... giữ chỗ nhẹ ... giờ khám ước tính = số người chờ cùng chuyên khoa × thời gian một lượt (p50 theo bác sĩ khi đã gán, nếu không dùng hằng số dự phòng theo chuyên khoa) — ước tính thô, **giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự**; thứ tự 'chen sau ca đang khám' bảo đảm đúng khi mỗi chuyên khoa chỉ một bác sĩ hoạt động tại một thời điểm".
      - Thêm vào `SIMULATED`: "Nhắc giờ chờ qua SMS/Zalo: chỉ xem trước, không gửi; chống spam (ngưỡng lệch, im lặng tối thiểu, trần số tin); tin không chứa dữ liệu sức khỏe (gửi SMS thật cần brandname + đồng ý nhận tin, M1)".
      - Trong `MISSING`: sửa dòng `'Zalo, phần chưa có: gửi tin thật (ZNS); đặt lịch, nhắc lịch'` → bỏ "nhắc lịch", thành ví dụ `'Zalo, phần chưa có: gửi SMS/Zalo thật; khách tự đăng ký từ xa; khung giờ hẹn cứng'`.
      Files: `apps/clinic-web/src/components/Scope.tsx`
      Verify: `pnpm --filter @phongmach/clinic-web build` — build được (kiểm nội dung ở e2e mục 22).

- [ ] 20. Cập nhật dải nhãn `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\apps\clinic-web\src\components\DemoBanner.tsx`.
      Đổi `Chưa có: thu tiền, đặt lịch` → `Chưa có: thu tiền`; thêm vào phần **Mô phỏng** cụm `nhắc giờ chờ qua SMS/Zalo (chỉ xem trước)`. Giữ `role="note"` và cấu trúc hiện có.
      Files: `apps/clinic-web/src/components/DemoBanner.tsx`
      Verify: `pnpm --filter @phongmach/clinic-web build` — build được.

- [ ] 21. Cập nhật tài liệu hiện trạng.
      - `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\README.md` (mục "Giới hạn"): mô tả đăng ký từ xa + giữ chỗ nhẹ là **thật**, nhắc giờ SMS/Zalo là **mô phỏng (xem trước)**.
      - `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\docs\ke-hoach-trien-khai.md` (mục 5.2 / 5.7 / 5.9): cập nhật tương ứng (đăng ký từ xa, ETA hai lớp, nhắc chống spam mô phỏng; giả định một bác sĩ/chuyên khoa).
      Files: `README.md`, `docs/ke-hoach-trien-khai.md`
      Verify: Đọc lại hai file, xác nhận không mâu thuẫn trang "Phạm vi".

- [ ] 22. Cập nhật bài e2e trang "Phạm vi" trong `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\apps\clinic-web\e2e\visit.mjs` và thêm bước e2e tính năng.
      - **Sửa assertion dòng ~454**: hiện `assert.ok(missing.some((t) => /đặt lịch/.test(t) && /nhắc lịch/.test(t)), ...)` khẳng định "đặt lịch, nhắc lịch vẫn ở Chưa làm" — PHẢI đổi vì nhắc giờ nay là **mô phỏng** và đăng ký từ xa là **đã làm thật**. Thay bằng: khẳng định `simulated.some(t => /nhắc giờ/i.test(t))` (nhắc giờ ở "Mô phỏng") và `real.some(t => /đăng ký khám từ xa/i.test(t))` (đăng ký từ xa ở "Đã làm thật"); cập nhật ghi chú dòng ~448. Giữ các assertion Zalo (446–453) nhất quán.
      - Thêm bước e2e (trong `visit.mjs` hoặc file mới `apps/clinic-web/e2e/remote.mjs` + script `e2e:remote` trong `apps/clinic-web/package.json` và nối vào `e2e` của root `package.json` nếu tạo file mới): (1) đăng ký từ xa → thấy số + ETA; mở "Xem trước tin nhắc" → badge `MÔ PHỎNG`, không có thuốc/chẩn đoán; (2) check-in → lượt sang đang chờ; (3) no-show số N, khám số kế, N check-in → N đứng ngay sau ca đang khám (kiểm thứ tự `queue-row`). **Tránh bẫy Playwright**: KHÔNG `page.waitForFunction` với hàm `async` (dùng `eventually(() => page.evaluate(...))`); KHÔNG đưa `setOffline` vào bài này.
      Files: `apps/clinic-web/e2e/visit.mjs` (và tùy chọn `apps/clinic-web/e2e/remote.mjs`, `apps/clinic-web/package.json`, `package.json`)
      Verify: Dựng stack + seed + BFF + web (`infra/dev-up.sh`), rồi `pnpm --filter @phongmach/clinic-web e2e:visit` (và `e2e:remote` nếu tạo) — xanh.

---

## T5 — (Tùy chọn) Worker nhắc lịch nền mô phỏng + verification.md — cần T2 xong

Worker để sẵn khung cho M1; **cờ tắt mặc định** trong demo. Logic đã có từ T1 (`decideReminder`/`applyReminder`/`plannableVisits`), T5 chỉ nối với khuôn worker.

- [ ] 23. Thêm worker nhắc lịch mô phỏng theo khuôn `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio\services\bff\src\outbox.ts` (`startOutboxWorker`/`runOutboxOnce`).
      Mỗi vòng, mỗi tenant: `listQueue(day)` một lần → `sortQueue` → `plannableVisits` → với mỗi lượt tính `ahead`+`estimateEta` (undefined nếu no-show) → `decideReminder(state, DEFAULT_SPAM_POLICY)`. Nếu `send`: (M0) KHÔNG gọi gateway thật — chỉ `applyReminder(enc, ...)` qua `updateResource` + `ifMatch`, ghi `AuditAction` `'reminder-send'` (outcome `ok`, **không nội dung tin**). Idempotent (trạng thái trên Encounter + `decideReminder` không gửi trùng mốc + `ifMatch` chống hai worker ghi đè), không chạy chồng. Bật bằng cờ env `REMINDER_WORKER=1`, mặc định TẮT.
      Files: `services/bff/src/reminderWorker.ts` (mới) + nối trong `services/bff/src/server.ts` sau cờ env.
      Verify: `pnpm --filter @phongmach/bff typecheck`; (nếu stack) một integration test một vòng đặt đúng `reminderSentCount`/mốc, không gửi trùng, hai vòng không ghi đè sai — `pnpm --filter @phongmach/bff test:integration`.

- [ ] 24. Viết `d:\My Documents D\UNIGIS\PM\phongmach\.agents\tasks\phongmach-dat-lich-nhac-gio-2026-10-14\verification.md` tổng hợp.
      Ghi: kết quả `pnpm typecheck`, `pnpm test` (gồm danh sách test đỏ-khi-gỡ đã chứng minh), kết quả `pnpm --filter @phongmach/bff test:integration`, kết quả `pnpm e2e`/`e2e:visit`; **bằng chứng grep của T1-CHECKLIST** (kết quả `grep group(` + grep so sánh tuyệt đối, khẳng định không nơi nào so sánh giá trị tuyệt đối của `group`); đối chiếu **seed phòng khám demo thực tế** (script seed + dữ liệu nạp, KHÔNG chỉ `infra/trial.mjs`) để xác nhận mỗi chuyên khoa đang hoạt động chỉ một bác sĩ (nếu không, ghi hạ kỳ vọng ETA/nhãn Phạm vi — §12.5/NIT-7).
      Files: `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/verification.md`
      Verify: Chạy lần cuối `pnpm typecheck && pnpm test`, dán kết quả xanh vào file.

---

## Danh sách test mutation-first (đỏ-khi-gỡ) — tổng hợp

Mỗi biện pháp an toàn phải có test được xác nhận **ĐỎ khi gỡ biện pháp**, rồi khôi phục:

| Biện pháp an toàn | Test (file) | Gỡ gì để thấy ĐỎ |
|---|---|---|
| Chống spam — trần số tin | `reminder.test.ts` cap | bỏ bước (1) `sentCount >= maxPerVisit` |
| Chống spam — im lặng tối thiểu | `reminder.test.ts` quiet | bỏ bước (2) `quietMinutes` |
| Chống spam — ngưỡng lệch | `reminder.test.ts` delta | bỏ điều kiện `>= deltaMinutes` ở bước (5) |
| "Sắp tới lượt" chỉ một lần | `reminder.test.ts` soon | bỏ kiểm `sentSoon` ở bước (4) |
| No-show: đúng một `missed`, tạm dừng ETA | `reminder.test.ts` no-show | bỏ nhánh `noShow`/`sentMissed` (3) |
| No-show→arrive giữ `sentSoon` (không phát lại soon) | `reminder.test.ts` M5 | đặt lại `sentSoon=false` lúc arrive |
| Hàng kẹt `now` trôi không spam | `reminder.test.ts` M3 | bỏ quiet/cap |
| Không-PII trong log (reminder/remote-*) | integration `remote.integration.test.ts` | nhét SĐT/tên/nội dung tin vào dòng nhật ký |
| Idempotent cấp số từ xa | integration | bỏ `createResourceIfNoneExist`/`clientUuid` idempotent |
| Không hủy lượt `in-progress`/`finished` | integration cancel | nới `cancelVisit` cho mọi status |
| Hủy được lượt `planned` | integration cancel | giữ điều kiện cũ chỉ `'arrived'` (test đăng ký-hủy ĐỎ) |
| ETA không dùng `all.p50` (hai lớp đúng) | `eta.test.ts` | thay fallback theo chuyên khoa bằng `all.p50` |
| `peopleAhead` chỉ cùng chuyên khoa | `eta.test.ts` M1 | bỏ bộ lọc `specialty` |
| `sortQueue` chen-sau-ca-đang-khám | `queue.test.ts` | bỏ khóa `recall`/`checkedInAt` |
| `sortQueue` recall theo chuyên khoa | `queue.test.ts` M3 | bỏ giới hạn `recall` theo `specialty` |
| Nhãn mô phỏng hiện diện | e2e `visit.mjs` | bỏ badge `MÔ PHỎNG`/mục Scope → assertion ĐỎ |
| Tin không chứa dữ liệu sức khỏe + `zaloField`/`maskPhone` | `reminder.test.ts` | gỡ `zaloField`/`maskPhone` hoặc nhét thuốc/chẩn đoán vào tin |

## Thứ tự phụ thuộc

T1 (hàm thuần + type + extension) → T2 (store/route/audit/ETA, cần type+hàm T1) → T3 (web, cần route T2) → T4 (nhãn/tài liệu/e2e, cần UI T3) → T5 (worker tùy chọn, cần store T2). Mỗi mục để lại codebase build được: chạy `pnpm typecheck` sau mỗi mục có đổi type; chạy test của gói liên quan sau mỗi mục có logic.

## Ghi chú khi hoàn tất mỗi tính năng (bắt buộc theo steering)

Cập nhật `Scope.tsx`, `DemoBanner.tsx`, `README.md` (mục "Giới hạn"), `docs/ke-hoach-trien-khai.md` (5.2/5.7/5.9), và bước kiểm trang "Phạm vi" trong `apps/clinic-web/e2e/visit.mjs` — đã nằm trong T4 (mục 19–22).
