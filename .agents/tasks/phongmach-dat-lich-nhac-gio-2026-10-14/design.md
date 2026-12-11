# Thiết kế — Đặt lịch / đăng ký khám từ xa + nhắc giờ chờ

> Tài liệu kỹ thuật cho tính năng ở `requirements.md`. Mọi đường dẫn tương đối với `phongmach/`.
> Nguyên tắc chủ đạo: **tái dùng tối đa** cơ chế đã có (cấp số `Encounter`, bộ nối mô phỏng có trạng thái, worker outbox, mẫu tin Zalo an toàn), **không thêm FHIR Appointment/Slot/Schedule**, giữ nguyên mọi bất biến kiến trúc & an toàn.

## 0. Stack (khóa sau khi duyệt)

- **BFF**: Fastify + `@medplum/core` (`services/bff`). TypeScript. Zod cho validate đầu vào.
- **Package dùng chung**: `@phongmach/clinical` (TS thuần, logic hàng chờ/ETA/nhắc lịch — hàm thuần, test được bằng thời gian ảo).
- **Web**: React + TS + Vite (`apps/clinic-web`), chỉ gọi `/api`, chỉ import *type*.
- **Lưu trữ**: Medplum FHIR R4 (`Encounter`, extension URN). KHÔNG thêm resource mới nếu tránh được; dùng extension cho mốc nhắc lịch.
- **Thời gian**: `vnDay`/`plausibleClientTime` (`packages/clinical/src/time.ts`, `clientTime.ts`). Hẹn giờ test bằng đồng hồ tiêm vào (không `sleep`).

Lý do: tính năng này về bản chất là một biến thể của "cấp số + hàng chờ + gửi tin mô phỏng" đã có. Thêm resource/dịch vụ mới sẽ tăng chi phí FHIR và phá vỡ các bài test/bất biến hiện hành mà không mang lại giá trị cho M0.

## 1. Mô hình miền (domain model)

### 1.1 Lượt đăng ký từ xa = Encounter `planned`

Tái dùng nguyên `buildCheckIn`/`nextNumber`/`visitCode`/`queueNumberOf` trong `packages/clinical/src/queue.ts`. Khác biệt duy nhất của đăng ký từ xa so với check-in tại quầy:

- `Encounter.status = 'planned'` thay vì `'arrived'`.
- `priority = 'appointment'` (giá trị đã có trong enum `QueuePriority`).

`STATUS` trong `queue.ts` đã ánh xạ `planned → 'waiting'`, và `prefetchQueue` trong `medplum.ts` đã coi `planned` là "active". Nghĩa là **lượt `planned` đã tự lọt vào hàng chờ** — ta không phải sửa đường đọc hàng chờ, chỉ cần phân biệt rõ "đã đăng ký-chưa tới" với "đã tới-đang chờ" ở DTO (xem 1.3).

**Quyết định**: KHÔNG tạo hàm `buildCheckIn` thứ hai. Mở rộng `CheckInInput` + `buildCheckIn` nhận thêm `remote?: boolean` (hoặc `initialStatus: 'arrived' | 'planned'`). Chọn **`remote?: boolean`** vì gọn và ánh xạ 1-1 với ngữ nghĩa nghiệp vụ. Khi `remote === true`, `buildCheckIn`:

- đặt `status = 'planned'` (thay vì `'arrived'`);
- **(sửa N2) ghi extension `{ url: EXTENSIONS.origin, valueCode: 'remote' }` ngay lúc tạo** — đây là dấu hiệu bền để `toQueueItem` biết lượt là đăng ký từ xa kể cả sau khi đã `arrived`.

**Lưu ý về `priority` (sửa NIT-6):** `CheckInInput.priority` là trường **bắt buộc** (`priority: QueuePriority`, đã xác nhận trong `queue.ts`) và **giữ nguyên bắt buộc**. Việc "mặc định `appointment` cho đăng ký từ xa" KHÔNG nằm trong `buildCheckIn` mà ở **lớp route** (xem §2.1): route `POST /api/queue` đặt `priority = 'appointment'` khi `remote === true` và client không gửi `priority`, **trước khi** dựng `CheckInInput`. Như vậy `buildCheckIn`/`CheckInInput` không đổi hợp đồng kiểu (vẫn luôn nhận `priority` xác định).

Khi `remote` vắng/false, hành vi `buildCheckIn` **giữ nguyên như hiện tại** (`status = 'arrived'`, không ghi `origin`).

### 1.2 Mốc "đã check-in" tách khỏi "giờ cấp số"

Vấn đề: `Encounter.period.start` hiện là mốc "đến" và `toQueueItem` map nó thành `arrivedAt`. Với đăng ký từ xa, `period.start` = **giờ cấp số** (lúc đăng ký), chưa phải lúc khách tới quầy. Cần một mốc riêng cho **lúc check-in vật lý** để ETA và thứ tự "chen sau ca đang khám" đúng.

**Quyết định**: thêm các extension URN mới trong `packages/fhir-vn-model/src/identifiers.ts` → `EXTENSIONS`:

- `origin: 'urn:phongmach:ext:nguon-dang-ky'` (`valueCode`) — nguồn của lượt khám: `'remote'` cho đăng ký từ xa. **Ghi lúc tạo** trong `buildCheckIn` (xem 1.1) và **giữ nguyên** suốt vòng đời lượt khám, kể cả sau khi `planned → arrived`. `toQueueItem` đọc extension này để biết `remote`, **không** suy từ `status` (vì sau check-in `status = 'arrived'`, không còn phân biệt được bằng status). Lượt không có extension này = khách thường (walk-in).
- `checkedInAt: 'urn:phongmach:ext:check-in-luc'` (`valueDateTime`) — đặt khi lễ tân check-in lượt `planned` (chuyển `planned → arrived`). Dùng làm mốc "chen ngay sau ca đang khám".

Lý do dùng extension thay vì resource riêng: rẻ về chi phí FHIR (không thêm ghi/tìm resource), idempotent dễ (ghi đè khi check-in là thao tác một lần), và không đụng tới `period.start` (giữ nguyên ngữ nghĩa cho số đo thời gian khám T-TELE vốn dùng `examOpened`, không dùng `period.start`).

### 1.3 Trạng thái hiển thị mới (DTO)

Trong `packages/clinical/src/dto.ts`, mở rộng `QueueStatus` **cấp hiển thị** mà không phá enum lưu trữ. Hiện `QueueStatus = 'waiting' | 'in-exam' | 'done' | 'cancelled'`.

**Quyết định**: thêm `'planned-remote'` (đã đăng ký-chưa tới) vào `QueueStatus`, và `toQueueItem` phân biệt:

- `Encounter.status === 'planned'` → `QueueItem.status = 'planned-remote'`.
- `Encounter.status === 'arrived'` → `'waiting'` (như cũ).

Rủi ro: nhiều nơi `switch`/so sánh trên `QueueStatus`. Thiết kế liệt kê các điểm chạm (xem 7, Rủi ro R1) và yêu cầu cập nhật `sortQueue`, màn hình chờ, số đo. Thêm hai cờ phụ vào `QueueItem` để UI khỏi phải suy luận:

```ts
export interface QueueItem {
  // ... các trường hiện có
  /** Lượt đăng ký từ xa (có extension origin = 'remote'). */
  remote?: boolean;
  /** Mốc check-in vật lý (nếu đã tới quầy). Để xếp "ngay sau ca đang khám". */
  checkedInAt?: string;
  /** Tới lượt mà chưa có mặt tại quầy: bác sĩ đã gọi tiếp. */
  noShow?: boolean;
  /** Giờ khám ước tính (ISO). Không có khi không tính được (đã done/cancelled). */
  etaAt?: string;
  /** ETA là ước tính thô (dùng hằng số dự phòng vì chưa đủ số liệu p50). */
  etaRough?: boolean;
  /** Cờ cảnh báo cho lễ tân: ETA lệch > 15 phút so với giờ đã báo khách gần nhất. */
  etaWarn?: boolean;
}
```

### 1.4 "Chưa có mặt" (no-show tạm)

Khi tới lượt số N (đăng ký từ xa, còn `planned`) mà N chưa check-in, bác sĩ gọi tiếp số kế. Lượt N **vẫn `planned`**, không hủy. Đánh dấu "chưa có mặt" bằng extension:

- `noShowAt: 'urn:phongmach:ext:chua-co-mat'` (`valueDateTime`) — mốc bác sĩ gọi tiếp mà N vắng.

Khi N tới quầy, check-in xóa `noShowAt`, đặt `checkedInAt = now`, `status = 'arrived'`. `checkedInAt` làm cho N xếp **ngay sau ca đang khám** (xem 1.5).

### 1.5 Thứ tự gọi — mở rộng `sortQueue`

Hiện `sortQueue` sắp: nhóm trạng thái (`in-exam` 0, `waiting` 1, khác 2) → trong `waiting` theo `PRIORITY_RANK` (`urgent` 0, `appointment` 1, `normal` 2) → theo `number`.

Yêu cầu mới (AC-3.2, AC-3.3): một lượt đăng ký từ xa bị "chưa có mặt" rồi mới check-in phải chen **ngay sau ca đang khám**, trong **cùng nhóm ưu tiên** của nó (không vượt mặt `urgent`).

**Quyết định**: trong `sortQueue`, với các lượt `waiting`, thêm một khóa phụ **đứng trước `number`** nhưng **sau `PRIORITY_RANK`**: lượt có `checkedInAt` (tức vừa check-in sau khi đã lỡ lượt) sắp trước lượt chưa từng lỡ, trong cùng nhóm priority. Cụ thể khóa so sánh cho hai lượt `waiting` cùng priority:

1. `recall(a) - recall(b)` với `recall = (i) => i.checkedInAt ? 0 : 1` → người quay lại (đã check-in sau no-show) lên trước.
2. nếu cùng `recall`: với nhóm `recall = 0`, sắp theo `checkedInAt` tăng dần (ai quay lại trước đứng trước); với nhóm `recall = 1`, sắp theo `number`.

**Phạm vi của việc "chen ngay sau ca đang khám" (sửa MEDIUM-3): CHỈ trong CÙNG CHUYÊN KHOA.** Hàng chờ là **một dãy số chung trong ngày, không phân vùng theo chuyên khoa** (`sortQueue` xếp toàn bộ lượt). Nếu khóa `recall`/`checkedInAt` so sánh **xuyên chuyên khoa**, thì khi phòng khám chạy **đồng thời nhi + nội**, "ca đang khám" có thể là ca **nội** còn người quay lại là **nhi** — cụm từ "ngay sau ca đang khám" mất nghĩa với từng chuyên khoa. Vì vậy định nghĩa dứt khoát: **"chen ngay sau ca đang khám CÙNG CHUYÊN KHOA"** — khóa `recall`/`checkedInAt` chỉ có ý nghĩa (chỉ được so sánh) **giữa các lượt `waiting` cùng `specialty`**.

Cài đặt: khóa `recall`/`checkedInAt` được tính độc lập theo từng chuyên khoa. Vì `peopleAhead` cũng chỉ đếm cùng chuyên khoa (§1.6), ETA và thứ tự "chen sau ca đang khám" nhất quán nhau: cả hai đều lập luận trong phạm vi một chuyên khoa. Khi **mỗi chuyên khoa đang hoạt động chỉ có MỘT bác sĩ khám tuần tự** (giả định M0, §1.6), mỗi chuyên khoa chỉ có một "ca đang khám" nên "ngay sau ca đang khám cùng chuyên khoa" là xác định và đúng nghiệp vụ.

**Ghi ở trang "Phạm vi"**: M0 bảo đảm thứ tự "chen sau ca đang khám" đúng **khi mỗi chuyên khoa chỉ một bác sĩ hoạt động tại một thời điểm**. Nhiều bác sĩ song song cùng chuyên khoa (cần phân luồng theo từng bác sĩ) để M1.

`'planned-remote'` (chưa tới quầy) ở **cấp hiển thị** là nhóm chờ, nhưng vì chưa có mặt nên **không nên** nằm xen giữa những người đang đứng chờ thật. Xử lý: nhóm trạng thái của `sortQueue` tách `planned-remote` xuống **sau** `waiting` (đã tới quầy) nhưng **trước** `done`/`cancelled`. Tức `group`: `in-exam` 0, `waiting` 1, `planned-remote` 2, `done`/`cancelled` 3. Như vậy "số của người đăng ký" vẫn giữ chỗ theo thứ tự nhưng không bị tính là "đang đứng trước mặt" khi họ chưa tới (xem ETA 2.2).

> Lưu ý tương thích: nhóm `done`/`cancelled` đổi từ chỉ số 2 → 3. Mọi nơi dựa vào `group` chỉ dùng để sắp xếp, không so sánh giá trị tuyệt đối, nên an toàn; vẫn phải chạy lại test `sortQueue`.

### 1.6 Đếm "số người thực sự còn trước mặt" cho ETA — ĐẾM THEO CHUYÊN KHOA (sửa M1)

Hàm thuần mới trong `packages/clinical`:

```ts
// packages/clinical/src/eta.ts
export function peopleAhead(sorted: QueueItem[], target: QueueItem): number;
```

Đếm trong danh sách đã `sortQueue`: số lượt đứng **trước** `target` mà còn phải khám — gồm `in-exam` và `waiting` (đã tới quầy). KHÔNG đếm `planned-remote` khác (người chưa tới cũng chưa chắc tới đúng lượt), KHÔNG đếm `done`/`cancelled`.

**Quyết định (sửa finding M1): chỉ đếm lượt CÙNG CHUYÊN KHOA với `target`.** Mã hiện tại cho thấy hàng chờ là **một dãy số chung trong ngày, không phân vùng theo chuyên khoa** (`nextNumber` đếm mọi Encounter trong ngày; `sortQueue` xếp toàn bộ; `GET /api/queue` gọi `listQueue(day)` không lọc chuyên khoa). Nếu `peopleAhead` đếm **xuyên chuyên khoa** rồi nhân p50 của **riêng** chuyên khoa `target`, ETA sẽ bị **thổi phồng** khi phòng khám có nhi và nội khám song song (một bệnh nhân nhi đứng sau 4 người nội + 1 người nhi sẽ bị tính 5×p50-nhi thay vì ~1×p50-nhi). Đây là lỗi tính đúng, đi ngược "trình diễn trung thực".

`peopleAhead(sorted, target)` do đó **lọc theo `i.specialty === target.specialty`** trước khi đếm. Giả định mô hình: **mỗi chuyên khoa đang hoạt động = một luồng bác sĩ** (một bác sĩ khám tuần tự trong chuyên khoa đó). Giả định này khớp cách vận hành phòng mạch tư nhỏ và khớp công cụ phiên thử M0-1 (`infra/trial.mjs`: mỗi bác sĩ xếp một hàng theo chuyên khoa — `pnpm trial queue bs1 noi`, `trial clear` dọn giữa các bác sĩ), nên phòng khám demo chạy một luồng/chuyên khoa.

**Phải nêu giả định này ở trang "Phạm vi"** ("Giờ ước tính giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự") để trung thực về điều kiện đúng của ETA. Trường hợp một chuyên khoa có **nhiều bác sĩ song song** để M1 (cần đếm theo từng luồng bác sĩ, không chỉ chuyên khoa) — ghi ở bảng M0/M1 mục 9 và Ngoài phạm vi của requirements.

ETA vẫn là ước tính "thô" chủ ý (AC-2.4): phản ánh thời gian chờ thực tế của người **cùng chuyên khoa** đang hiện diện trước mặt.

### 1.7 Tính ETA

```ts
// packages/clinical/src/eta.ts
export interface EtaInput {
  now: Date;
  ahead: number;              // peopleAhead (cùng chuyên khoa)
  p50Seconds?: number;        // p50 theo BÁC SĨ của lượt (nếu lượt đã gán bác sĩ VÀ đủ số liệu); BFF chọn trước khi gọi
  fallbackSeconds: number;    // hằng số dự phòng theo chuyên khoa (Lớp 2)
}
export interface Eta { at: string; rough: boolean; }
export function estimateEta(input: EtaInput): Eta;
```

- Nếu `p50Seconds` có và > 0 (Lớp 1 — p50 theo bác sĩ): `at = now + ahead * p50Seconds`, `rough = false`.
- Nếu không (Lớp 2 — hằng số dự phòng theo chuyên khoa): `at = now + ahead * fallbackSeconds`, `rough = true`.

**Hai lớp p50 — KHÔNG có lớp "p50 theo chuyên khoa" (sửa HIGH-1 + MEDIUM-2).** Nguồn số liệu thật là `computeMetrics`/`VisitMetrics` (`services/bff/src/metrics.ts`), và hàm này **chỉ** phân rã theo **bác sĩ** (`doctors[].p50Seconds`, khóa `doctorUserId ?? doctorName`) + một nhóm tổng `all` — **KHÔNG** có bất kỳ phân rã nào theo `specialty`. Vì vậy M0 **không** đọc được "p50 theo chuyên khoa", và M0 **không sửa `metrics.ts`**. Mô hình chọn p50 do đó đúng hai lớp:

- **Lớp 1 — p50 theo bác sĩ**: chỉ khi lượt **đã gán bác sĩ** và bác sĩ đó có `p50Seconds` trong `VisitMetrics.doctors[]`. BFF chọn `p50Seconds` này trước khi gọi `estimateEta`.
- **Lớp 2 — hằng số dự phòng theo chuyên khoa**: mọi trường hợp còn lại → `fallbackSeconds` theo chuyên khoa của lượt, `rough = true`.

**TUYỆT ĐỐI KHÔNG dùng `all.p50Seconds` cho ETA**: `all` trộn mọi chuyên khoa (nhi + nội), dùng nó sẽ thổi/thu ETA sai lệch — đúng loại lỗi "ETA sai" mà trình diễn trung thực phải tránh.

**Lượt đang chờ thường CHƯA gán bác sĩ** (bác sĩ chỉ được gán khi `markCalled`/mở hồ sơ), nên **phần lớn lượt chờ ở đường hàng chờ rơi vào Lớp 2 (hằng số dự phòng theo chuyên khoa)**. Đây là **chủ ý**, nhất quán với AC-2.3, không phải thiếu sót: ETA của lượt chờ là "ước tính thô" (`rough=true`) cho tới khi lượt được gọi vào khám (có bác sĩ) — xem thêm §2.4.

Hằng số dự phòng đề xuất (chốt được, cấu hình được): **nhi = 8 phút/lượt, nội = 10 phút/lượt** (ước tính thận trọng cho demo; chỉnh theo số liệu phiên thử M0-1).

## 2. Thay đổi API BFF

Tất cả route mới đăng ký trong `services/bff/src/routes/clinical.ts`, dùng `ctx.guard(...)` + `ctx.record(...)` như các route hiện có. Thêm `AuditAction` mới trong `services/bff/src/audit.ts`.

### 2.1 Đăng ký từ xa — mở rộng `POST /api/queue`

Tái dùng chính route check-in hiện có để không nhân đôi logic cấp số/idempotent. Mở rộng `checkInBody` (Zod) thêm cờ `remote`:

```ts
const checkInBody = z.object({
  // ... như hiện có
  remote: z.boolean().optional(),        // true = đăng ký từ xa (planned, appointment)
});
```

- Khi `remote === true`: **route** đặt `priority = 'appointment'` nếu client không gửi `priority` (sửa NIT-6), **trước khi** dựng `CheckInInput`; rồi truyền `remote` + `priority` xuống `store.checkIn(...)`. `buildCheckIn` tạo `status = 'planned'` và đặt extension `origin = 'remote'`; `priority` được truyền vào vẫn là trường **bắt buộc** của `CheckInInput` (không default bên trong `buildCheckIn`).
- `AuditAction` mới: `'remote-register'` (phân biệt với `'check-in'`). Ghi `resourceIds = [patientId, encounterId]`, `resultCount = created ? 1 : 0`.
- Idempotent y hệt check-in: `createResourceIfNoneExist` theo `visitCode`, tranh số nhiều lễ tân, `BusyError → 503 busy`.

**Lý do mở rộng `POST /api/queue` thay vì thêm route mới**: cấp số, chống trùng, tranh số đã nằm gọn trong `MedplumClinicStore.checkIn`. Đăng ký từ xa chỉ khác `status`/`priority`/một extension. Tách route riêng sẽ sao chép toàn bộ vòng lặp `CHECK_IN_ATTEMPTS` — rủi ro lệch hành vi.

### 2.2 Check-in khách đăng ký tới quầy — `POST /api/queue/:id/checkin`

Route mới: chuyển một lượt `planned` → `arrived`.

- `preHandler: ctx.guard('check-in', ...ALL_ROLES)`.
- Store method mới: `arriveRemote(encounterId, now): Promise<'ok' | 'not-found' | 'not-planned'>`.
  - Đọc Encounter; nếu không có → `not-found`; nếu `status !== 'planned'` → `not-planned` (409).
  - `updateResource({ ...enc, status: 'arrived', extension: [... bỏ noShowAt, đặt checkedInAt = now] }, ifMatch(enc))`. Dùng `If-Match`; nếu 412 (precondition) → đọc lại/trả 409 (ai đó vừa đổi), KHÔNG bịa rollback (giao dịch Medplum không nguyên tử — ở đây chỉ 1 update nên an toàn).
- Ghi nhật ký `AuditAction` mới `'remote-arrive'`.

### 2.3 Đánh dấu "chưa có mặt" — `POST /api/queue/:id/no-show`

Route mới (chỉ bác sĩ/chủ — `CLINICAL_ROLES`): bác sĩ bấm "gọi tiếp" khi N vắng.

- Store method `markNoShow(encounterId, now): Promise<'ok' | 'not-found' | 'not-waiting'>`:
  - Chỉ áp dụng khi `status === 'planned'` (chưa check-in). Nếu đã `arrived`/`in-progress` → `not-waiting` (AC-3.4).
  - Đặt extension `noShowAt = now`, giữ `status = 'planned'`, `If-Match`.
- `AuditAction` mới `'remote-no-show'`.

**Trình tự thao tác no-show (sửa MEDIUM-4) — HAI thao tác độc lập, không tự kéo theo nhau:**

1. Tới lượt số N (đăng ký từ xa, còn `planned`) mà N vắng mặt tại quầy, bác sĩ bấm nút **"Gọi tiếp (chưa có mặt)"** trên **hàng của lượt N** → gọi `POST /api/queue/:id/no-show` → `markNoShow` đặt `noShowAt`, **giữ `status = 'planned'`**.
2. **SAU ĐÓ** bác sĩ mở lượt kế tiếp **như bình thường** (`markCalled` trên lượt kế → `in-progress`). Đây là hành động riêng, trên một lượt khác.

`markNoShow` **KHÔNG** tự mở lượt kế, và `markCalled` (mở lượt kế) **KHÔNG** tự đánh dấu lượt trước là no-show — hai route hoàn toàn độc lập, mỗi route tác động đúng một lượt. `markCalled` **giữ nguyên** (xem §3.3), không thay đổi hành vi hiện có.

**Hệ quả nếu bác sĩ mở thẳng lượt kế mà QUÊN bấm "Gọi tiếp (chưa có mặt)" cho N:** lượt N vẫn `planned` (chưa `noShowAt`), vẫn là một lượt chờ bình thường trên hàng. Hệ quả: (a) lễ tân **không** thấy nhãn "Chưa có mặt" cho N (AC-3.5) nên không chủ động liên hệ; (b) vòng nhắc lịch **không** phát mốc `missed` cho N (vì `noShow=false`) mà tiếp tục xử lý N như lượt chờ `planned-remote` — tức N không bị tính vào `peopleAhead` của người khác (vì `planned-remote` bị loại khỏi `peopleAhead`, §1.6) và cũng không nhận tin "đã qua lượt". Không gây mất/trùng dữ liệu, nhưng trải nghiệm điều phối kém: nhãn và tin "mời quay lại" chỉ xuất hiện khi bác sĩ thực sự bấm "Gọi tiếp (chưa có mặt)". UI (§4.2) đặt nút này ngay trên hàng của N để nhắc bác sĩ làm bước (1) trước bước (2).

### 2.3.1 Hủy lượt đăng ký từ xa — nới `POST /api/queue/:id/cancel` sang `planned` (sửa N1)

Khách gọi báo không tới nữa thì lễ tân cần hủy lượt `planned`. Route hủy đã có (`POST /api/queue/:id/cancel`); hiện `cancelVisit` trong `medplum.ts` chỉ cho hủy khi `status === 'arrived'` (`if (enc.status !== 'arrived') return 'not-waiting'`).

- **Quyết định**: nới điều kiện thành `status === 'arrived' || status === 'planned'`. Lượt `in-progress`/`finished`/`cancelled` vẫn trả `'not-waiting'` → 409 (giữ bất biến: không hủy ca đang/đã khám).
- **Vai trò giữ nguyên `ALL_ROLES`** (lễ tân hủy được, như hủy lượt đã tới quầy hiện nay). Không nâng lên `CLINICAL_ROLES`: hủy một đăng ký chưa khám là việc hành chính của lễ tân, không phải quyết định lâm sàng.
- Kiểu trả về `cancelVisit` **không đổi** (`'ok' | 'not-found' | 'not-waiting'`); `'not-waiting'` nay dùng chung cho cả lượt `planned` bị chối (ngữ nghĩa "không ở trạng thái hủy được" vẫn đúng). Nhật ký giữ `AuditAction` `'queue-cancel'` hiện có.
- Test đỏ-khi-gỡ: hủy được lượt `planned`; **không** hủy được lượt `in-progress`/`finished` (gỡ điều kiện → test đỏ).

### 2.4 Hàng chờ kèm ETA — mở rộng `GET /api/queue`

Giữ nguyên route. Trước khi trả, BFF làm giàu mỗi `QueueItem` với `remote/checkedInAt/noShow/eta*`:

- Đọc `VisitMetrics` một lần (gọi lại `computeMetrics` trên `finishedVisits` của N ngày — hoặc tốt hơn: thêm store method nhẹ trả map `{doctorUserId → p50Seconds}` để không kéo nhiều dữ liệu; xem chi phí FHIR 6). Chọn **gom trong một lần dựng hàng chờ** để không tăng số truy vấn mỗi item. Map này là **p50 theo bác sĩ** (nguồn thật duy nhất trong `metrics.ts`); **KHÔNG** có map p50 theo chuyên khoa và **KHÔNG** dùng `all.p50Seconds`.
- Với mỗi lượt chờ: `ahead = peopleAhead(sorted, item)` (chỉ đếm cùng chuyên khoa — xem 1.6). Chọn `p50Seconds` theo **đúng hai lớp của AC-2.3** (xem 1.7):
  - **Lớp 1**: nếu lượt **đã gán bác sĩ** và map có `p50Seconds` cho `doctorUserId` đó → dùng p50 của bác sĩ đó (`estimateEta` trả `rough=false`).
  - **Lớp 2**: ngược lại → không truyền `p50Seconds`, `estimateEta` dùng **hằng số dự phòng theo chuyên khoa** của item (`rough=true`).
  - **Thực tế ở đường hàng chờ**: lượt đang chờ **thường chưa gán bác sĩ** (bác sĩ chỉ gán khi `markCalled`/mở hồ sơ), nên **phần lớn lượt chờ rơi vào Lớp 2 (hằng số dự phòng theo chuyên khoa)**. Đây là **chủ ý**, nhất quán requirements AC-2.3 — KHÔNG phải vì thiếu "lớp p50 chuyên khoa" (lớp đó không tồn tại trong `metrics.ts`). Lớp 1 (p50 theo bác sĩ) chủ yếu có tác dụng cho lượt đã có bác sĩ gán và được tận dụng thêm ở worker nền (chạy thưa — mục 6).
- `etaWarn = |etaAt - lastNotifiedEta| > 15 phút` (lấy `lastNotifiedEta` từ extension nhắc lịch, 3.2).

**Quyết định tính ETA ở BFF, không ở web**: web không được chạm logic phụ thuộc dữ liệu bác sĩ/metrics; mọi suy luận ở một chỗ (BFF) để test một lần và không lệch giữa các máy.

### 2.5 Xem trước tin nhắc lịch (M0 mô phỏng) — `GET /api/queue/:id/reminder-preview`

Trả bản xem trước tin SMS/Zalo cho một lượt (không gửi). Dựng từ hàm thuần `reminderMessage(...)` (3.1).

- `preHandler: ctx.guard('reminder-preview', ...ALL_ROLES)`.
- Trả `{ simulated: true, channel: 'sms' | 'zalo', recipient?, lines: string[], milestone }`.
- Ghi `AuditAction` mới `'reminder-preview'`, `resourceIds = [patientId, encounterId]`, KHÔNG ghi nội dung tin.

## 3. Thay đổi package dùng chung

### 3.1 `packages/clinical/src/reminder.ts` (mới) — mẫu tin + logic chống spam (hàm thuần)

Tái dùng khuôn `zalo.ts`: `zaloField` để lọc, không chứa dữ liệu sức khỏe.

```ts
export type ReminderMilestone = 'registered' | 'soon' | 'delayed' | 'missed';
export type ReminderChannel = 'sms' | 'zalo';

export interface ReminderParams {
  clinic: string;
  patientName?: string;   // tùy chọn, đã lọc bằng zaloField
  number: number;
  etaText: string;        // "khoảng 19:40" theo giờ VN
  milestone: ReminderMilestone;
}

export interface ReminderMessage {
  channel: ReminderChannel;
  recipient?: string;     // SĐT đã che (maskPhone) nếu có
  params: ReminderParams;
  lines: string[];        // văn bản thuần
}

/** Chọn kênh SMS -> Zalo. SMS nếu có SĐT hợp lệ; không có thì Zalo; không có cả hai -> undefined (không gửi). */
export function pickChannel(hasPhone: boolean, hasZalo: boolean): ReminderChannel | undefined;

export function reminderMessage(input: {
  clinic: string; patientName?: string; number: number; etaAt: string;
  milestone: ReminderMilestone; channel: ReminderChannel; phone?: string;
}): ReminderMessage;
```

Logic chống spam (hàm thuần, test bằng thời gian ảo):

```ts
export interface SpamPolicy {
  deltaMinutes: number;   // ngưỡng lệch ETA để gửi "delayed" (mặc định 20)
  quietMinutes: number;   // im lặng tối thiểu giữa 2 tin (mặc định 15)
  maxPerVisit: number;    // trần số tin mỗi lượt (mặc định 4)
  soonAhead: number;      // "sắp tới lượt" khi ahead <= (mặc định 2)
}
export const DEFAULT_SPAM_POLICY: SpamPolicy;

export interface ReminderState {
  sentCount: number;
  lastSentAt?: string;        // ISO
  lastNotifiedEtaAt?: string; // ETA đã báo khách gần nhất
  sentSoon?: boolean;         // đã gửi mốc "sắp tới lượt" chưa
  sentMissed?: boolean;       // đã gửi mốc "đã qua lượt, mời quay lại" chưa
}

export interface ReminderDecision {
  send: boolean;
  milestone?: ReminderMilestone;
  reason: string;             // vì sao gửi/không gửi (để log, không PII)
}

/**
 * Quyết định có gửi tin không cho một lượt. KHÔNG tác dụng phụ (hàm thuần, test bằng thời gian ảo).
 * `etaAt` undefined khi lượt no-show chưa quay lại (không tính được ETA) — khi đó chỉ xét mốc `missed`.
 * `noShow`: lượt đang mang mốc "chưa có mặt" (tới lượt mà vắng), chưa `arrive`.
 */
export function decideReminder(args: {
  now: Date; ahead: number; etaAt?: string; noShow: boolean;
  state: ReminderState; policy: SpamPolicy;
}): ReminderDecision;
```

**Thứ tự ưu tiên mốc (sửa M3): `missed` > `soon` > `delayed`. Mỗi lần CHỈ phát một mốc.** Khi nhiều điều kiện cùng thỏa (hay gặp vì ETA trôi theo `now`), phải chọn mốc hữu ích nhất và không bắn hai tin cùng ý.

Quy tắc `decideReminder` (thứ tự kiểm, AC-4.2 + sửa M2/M3):

1. Nếu `state.sentCount >= policy.maxPerVisit` → không gửi (`reason: 'cap'`).
2. Nếu `state.lastSentAt` và `now - lastSentAt < quietMinutes` → không gửi (`reason: 'quiet'`).
3. **(sửa M2) Nếu `noShow`**: nếu chưa `sentMissed` → gửi `missed` ("đã tới lượt, mời Quý khách quay lại quầy"); nếu đã `sentMissed` → không gửi (`reason: 'missed-sent'`). **Lượt no-show KHÔNG xét `soon`/`delayed`** vì không có ETA xác định — tạm dừng tin ETA cho tới khi `arrive`.
4. Nếu `ahead <= soonAhead` và chưa `sentSoon` → gửi `soon`.
5. Nếu có `etaAt` và `state.lastNotifiedEtaAt` và `|etaAt - lastNotifiedEtaAt| >= deltaMinutes` → gửi `delayed`.
6. Ngược lại → không gửi (`reason: 'no-change'`).

**(sửa M3) Ngữ nghĩa `delayed` khi ETA trôi theo `now`.** `etaAt = now + ahead × p50` chứa thành phần `now`, nên khi hàng **kẹt** (ca trước kéo dài, `ahead` không đổi), `etaAt` vẫn **trôi lên theo thời gian thực**. So sánh ở bước 5 là trên **giờ dự kiến tuyệt đối** (gồm trôi `now`) và đây là **chủ ý**: hàng kẹt lâu thì khách *nên* được báo trễ. Chống spam vẫn chặn dội tin: sau mỗi tin `delayed`, `lastSentAt` cập nhật nên bước 2 (`quietMinutes`) chặn ít nhất một khoảng im lặng; bước 1 (`maxPerVisit`) chặn tổng số tin. Vì vậy khi hàng kẹt, khách nhận tối đa `maxPerVisit` tin, mỗi tin cách nhau ≥ `quietMinutes`, rồi im — **không spam mỗi vòng Plan**.

> Thiết kế này **không** có hai mốc `late`/`eta-shift` riêng: chỉ một mốc `delayed` cho "giờ dự kiến lùi", gộp cả nguyên nhân "đổi vị trí trong hàng" lẫn "trôi thời gian" vào **một** ngưỡng `deltaMinutes`. Nhờ vậy ngữ nghĩa "ngưỡng lệch" không nhập nhằng và test đỏ-khi-gỡ khẳng định rõ một điều (xem 8.1).

### 3.2 Lưu trạng thái nhắc lịch bền (extension trên Encounter)

Để `decideReminder` so sánh được qua các lần tính và chịu khởi động lại BFF (AC-4.6), lưu `ReminderState` trên `Encounter`:

- `reminderSentCount: 'urn:phongmach:ext:nhac-so-tin'` (`valueInteger`)
- `reminderLastSentAt: 'urn:phongmach:ext:nhac-gui-luc'` (`valueDateTime`)
- `reminderLastEtaAt: 'urn:phongmach:ext:nhac-eta-da-bao'` (`valueDateTime`)
- `reminderSentSoon: 'urn:phongmach:ext:nhac-da-bao-sap-toi'` (`valueBoolean`)
- `reminderSentMissed: 'urn:phongmach:ext:nhac-da-bao-qua-luot'` (`valueBoolean`)

Đọc/ghi gói trong hàm thuần `readReminderState(enc)` / `applyReminder(enc, decision, etaAt, now)` trong `packages/clinical/src/reminder.ts` (nhận/trả `Encounter`, không gọi mạng — test được).

### 3.2.1 Tập lượt được lập lịch nhắc (`plannableVisits`) và lượt no-show (sửa M2)

Worker/đường xem trước chỉ xét một tập lượt rõ ràng. Hàm thuần `plannableVisits(sorted: QueueItem[]): QueueItem[]` chọn các lượt **còn có thể nhắc**:

- **Gồm**: lượt `waiting` (đã tới quầy, đang chờ) và lượt `planned-remote` **chưa** no-show (đang chờ tới lượt).
- **Gồm có điều kiện**: lượt `planned-remote` **đang no-show** (mang mốc "chưa có mặt", chưa `arrive`) — **có** nằm trong tập, nhưng chỉ để phát đúng một tin `missed` rồi tạm dừng (xem quy tắc bước 3 của `decideReminder`); các lượt này **không** có `etaAt` nên không bao giờ sinh `soon`/`delayed`.
- **Loại hẳn**: lượt `in-exam` (đang khám, không cần nhắc), `done`, `cancelled` (AC-4.5).

Với mỗi lượt trong `plannableVisits`, BFF tính `etaAt` (undefined nếu no-show), `ahead`, đọc `ReminderState` từ extension, gọi `decideReminder`. Khi khách no-show `arrive` lại (route 2.2 xóa mốc no-show, đặt `checkedInAt`), lượt quay về nhánh `waiting` và nhận lại tin ETA bình thường — `sentMissed` giữ nguyên nên không gửi lại `missed`.

**Quy tắc trạng thái nhắc lịch khi quay lại sau no-show (sửa MEDIUM-5):** `arriveRemote` (route §2.2) chỉ xóa `noShowAt` và đặt `checkedInAt` — nó **KHÔNG đụng tới `ReminderState`**. Cụ thể:

- **GIỮ nguyên cờ `sentSoon`** (không đặt lại về false). Hệ quả: sau khi arrive, bước 4 của `decideReminder` (`ahead <= soonAhead` và chưa `sentSoon`) **không** phát lại tin "sắp tới lượt". Đây là **chủ ý**: khách đã có mặt tại quầy rồi, nhắc "sắp tới lượt" là vô nghĩa. Nếu trước no-show chưa từng gửi `soon` (`sentSoon=false`), thì sau arrive vẫn có thể phát `soon` một lần như bình thường khi `ahead` nhỏ — hành vi này đúng vì khách chưa từng được nhắc "sắp tới lượt".
- **GIỮ nguyên `sentMissed=true`** → không phát lại `missed` (đã nêu trên).
- `sentCount`/`lastSentAt`/`lastNotifiedEtaAt` giữ nguyên → chống spam (cap/quiet/delta) tiếp tục áp dụng liên tục qua ranh giới no-show→arrive. Sau arrive, lượt vẫn có thể nhận tin `delayed` nếu ETA (nay tính được trở lại) lệch ≥ `deltaMinutes` so với `lastNotifiedEtaAt` và qua được cap/quiet — nhất quán AC-4.8.

Nhất quán AC-4.8: sau check-in trở lại, tin "trễ đáng kể" (`delayed`) tiếp tục bình thường; tin "sắp tới lượt" (`soon`) **không** phát lại nếu đã từng gửi; tin "đã qua lượt" (`missed`) không gửi lại.

### 3.3 `packages/clinical/src/queue.ts` — sửa tối thiểu

- `CheckInInput` + `buildCheckIn`: thêm `remote?: boolean`; đặt `status`/`priority`/extension `origin = 'remote'` tương ứng.
- `STATUS`/`toQueueItem`: map `planned → 'planned-remote'`, điền `remote/checkedInAt/noShow` từ extension.
- `sortQueue`: nhóm trạng thái 4 bậc + khóa `recall`/`checkedInAt` như 1.5.
- `markCalled`: KHÔNG đổi (gọi vào khám vẫn như cũ; "chưa có mặt" là route riêng, không đi qua `markCalled`).

### 3.4 `packages/clinical/src/eta.ts` (mới)

`peopleAhead`, `estimateEta` như 1.6–1.7. Hàm thuần.

### 3.5 `packages/clinical/src/dto.ts`

Thêm `'planned-remote'` vào `QueueStatus`; thêm các trường `remote/checkedInAt/noShow/etaAt/etaRough/etaWarn` vào `QueueItem`; thêm nhãn hiển thị cho trạng thái mới (ví dụ `QUEUE_STATUS_LABEL`). Thêm các type `ReminderMessage`/`ReminderMilestone` re-export qua `index.ts` cho web import *type*.

## 4. Luồng UI (apps/clinic-web)

Chỉ thêm; không đổi luồng khám. Mọi gọi qua `api.ts`.

### 4.1 `api.ts`

```ts
remoteRegister: (token, body: CheckInRequest & { remote: true }) => request<{ item: QueueItem; created: boolean }>('POST', '/api/queue', { token, body }),
arriveRemote: (token, id) => request<{ ok: true }>('POST', `/api/queue/${id}/checkin`, { token }),
noShow: (token, id) => request<{ ok: true }>('POST', `/api/queue/${id}/no-show`, { token }),
reminderPreview: (token, id) => request<ReminderPreview>('GET', `/api/queue/${id}/reminder-preview`, { token }),
```

(`queue()` đã trả `QueueItem[]` nay có thêm `eta*`/`remote`/`noShow`.)

### 4.2 Thành phần mới

- **`src/queue/RemoteRegister.tsx`** — form lễ tân: chọn/tạo bệnh nhân → chọn chuyên khoa → "Đăng ký từ xa". Sinh `clientUuid` một lần (giữ qua gửi lại). Sau khi tạo, hiện số + ETA + nút "Xem trước tin nhắc" (mở `ReminderPreview`).
- **`src/queue/ReminderPreview.tsx`** — mô phỏng, dựng theo khuôn `ZaloPreview.tsx`: badge `MÔ PHỎNG: không có tin nhắn nào được gửi`, hiển thị kênh (SMS/Zalo), người nhận đã che, các dòng tin, câu giải thích "tin không chứa dữ liệu sức khỏe". `data-testid="reminder-preview"`, `reminder-simulated`.
- **Hàng chờ** (thành phần hàng chờ hiện có, nơi render `queue-row`): thêm cột/nhãn trạng thái `Đã đăng ký · chưa tới`, ETA (`khoảng 19:40`), chip `MÔ PHỎNG` cho ETA thô, nhãn `Chưa có mặt`, và **cờ cảnh báo** khi `etaWarn`. Nút "Check-in" cho lượt `planned-remote` (khách tới quầy → `arriveRemote`). Nút **"Gọi tiếp (chưa có mặt)"** nằm **trên chính hàng của lượt N** (lượt `planned-remote` tới lượt mà vắng), chỉ hiện cho bác sĩ: bấm → `POST /api/queue/:id/no-show` cho **lượt N đó** (đặt `noShowAt`, giữ `planned`), **không** tự mở lượt kế. Bác sĩ mở lượt kế bằng thao tác mở hồ sơ bình thường (`markCalled`). Đặt nút ngay trên hàng N để nhắc trình tự "đánh dấu N trước, rồi mở lượt kế" (xem §2.3): hai thao tác độc lập, không tự kéo theo nhau.

### 4.3 Nhãn mô phỏng

- Cập nhật `src/components/Scope.tsx`:
  - Thêm vào **REAL**: "Đăng ký khám từ xa (lễ tân cấp số trước khi khách tới) với giữ chỗ nhẹ: tới lượt mà khách chưa tới thì gọi tiếp, số không mất, khi tới được chen ngay sau ca đang khám; giờ khám ước tính = số người chờ cùng chuyên khoa × thời gian một lượt (p50 theo bác sĩ khi lượt đã gán bác sĩ, nếu không dùng hằng số dự phòng theo chuyên khoa) — ước tính thô, giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự; thứ tự 'chen sau ca đang khám' bảo đảm đúng khi mỗi chuyên khoa chỉ một bác sĩ hoạt động tại một thời điểm".
  - Thêm vào **SIMULATED**: "Nhắc giờ chờ qua SMS/Zalo: chỉ hiện bản xem trước, không gửi; chống spam (ngưỡng lệch, im lặng tối thiểu, trần số tin); tin không chứa dữ liệu sức khỏe (gửi SMS thật cần brandname + đồng ý nhận tin, M1)".
  - **MISSING**: sửa dòng `'Zalo, phần chưa có: ... đặt lịch, nhắc lịch'` → bỏ "nhắc lịch" (đã có bản mô phỏng ở M0), giữ phần thật còn thiếu: "gửi SMS/Zalo thật; khách tự đăng ký từ xa; khung giờ hẹn cứng".
- Cập nhật `src/components/DemoBanner.tsx`: `Chưa có: thu tiền, đặt lịch` → `Chưa có: thu tiền` và thêm vào phần **Mô phỏng**: `nhắc giờ chờ qua SMS/Zalo (chỉ xem trước)`.

> ⚠️ Ràng buộc e2e (xem 6): bài `apps/clinic-web/e2e/visit.mjs` hiện khẳng định `missing.some(t => /đặt lịch/ && /nhắc lịch/)` và `bannerMissing` chứa "đặt lịch". Khi tính năng này xong, **phải cập nhật cả bài e2e** (các assertion dòng ~448–456) để phản ánh "đặt lịch/nhắc giờ" chuyển từ "Chưa làm" → "Mô phỏng/Đã làm". Thiết kế coi đây là một bước bắt buộc, không bỏ sót.

## 5. Hạ tầng nhắc lịch

### 5.1 M0: xem trước on-demand + worker nền tùy chọn (mô phỏng)

**Quyết định cho M0**: KHÔNG dựng kênh gửi thật. Hai lớp:

1. **Xem trước on-demand** (bắt buộc cho demo): lễ tân bấm "Xem trước tin nhắc" → `GET /api/queue/:id/reminder-preview` dựng tin từ `reminderMessage(...)`. Đây là đường demo trọn vẹn (AC-5.2).
2. **Worker nền mô phỏng** (nên có, để trình diễn "tự nhắc" + để sẵn khung cho M1): tái dùng khuôn `startOutboxWorker`/`runOutboxOnce` trong `services/bff/src/outbox.ts`. Worker nhắc lịch:
   - Mỗi vòng, mỗi tenant: `listQueue(day)` một lần → `sortQueue` → `plannableVisits` (3.2.1) → với mỗi lượt tính `ahead`+`estimateEta` (undefined nếu no-show) → `decideReminder(state, policy)`.
   - Nếu `send`: (M0) **không gọi gateway thật**; chỉ `applyReminder(enc, ...)` (ghi `reminderSentCount++`, `reminderLastSentAt`, và theo mốc: `reminderLastEtaAt`/`reminderSentSoon`/`reminderSentMissed`) bằng `updateResource` + `If-Match`, và ghi nhật ký `reminder-send` (outcome `ok`). Việc "gửi" là no-op có nhãn mô phỏng.
   - Idempotent: trạng thái nằm trên Encounter; `decideReminder` không gửi lại cùng mốc; `If-Match` chống hai worker ghi đè. Không chạy chồng (khuôn `startOutboxWorker`).

**Quyết định**: để demo đơn giản và chắc chắn, M0 **chỉ bắt buộc đường (1)**. Worker (2) là tùy chọn, bật bằng cờ cấu hình (ví dụ `REMINDER_WORKER=1`), mặc định tắt trong demo trực tiếp để tránh tin "tự chạy" gây rối kịch bản 10 phút. Logic `decideReminder`/`applyReminder` vẫn viết + test đầy đủ (dùng được cho cả hai đường và cho M1).

### 5.2 M1: ReminderSender thật

Giao diện `ReminderSender` song song với `Gateway` (`services/bff/src/gateway.ts`):

```ts
export interface ReminderSender {
  send(tenant: string, msg: ReminderMessage): Promise<{ providerRef: string }>;
}
```

- `SimulatedReminderSender` (M0, nếu bật worker): trạng thái từng tenant, idempotent theo `(encounterId, milestone)`, có `GatewayError` retryable — y khuôn `SimulatedGateway`.
- M1: cài `SmsReminderSender` (nhà cung cấp brandname VN) + `ZaloReminderSender` (ZNS) cùng giao diện, không đổi worker.

## 6. Chi phí FHIR & hiệu năng

- **Đăng ký từ xa**: tái dùng `checkIn` → cùng chi phí một check-in (vài ghi + vòng tranh số). Chấp nhận được.
- **ETA trong `GET /api/queue`**: rủi ro là đọc metrics mỗi lần. **Quyết định**: thêm store method `doctorP50(fromDay, limit)` trả map `{doctorUserId → p50Seconds}` tính từ `finishedVisits` (đã có) — **một** truy vấn/lần dựng hàng chờ, không phải mỗi item. Đây là **p50 theo bác sĩ** (Lớp 1 của AC-2.3/§1.7). **KHÔNG** tồn tại "p50 theo chuyên khoa" trong `metrics.ts` để dùng (xem HIGH-1), và M0 **không sửa `metrics.ts`**. → **Chọn**: ETA ở đường hàng chờ chọn p50 theo **đúng hai lớp**: p50 theo bác sĩ nếu lượt đã gán bác sĩ và đủ số liệu (từ map một-truy-vấn này), nếu không dùng **hằng số dự phòng theo chuyên khoa** (không tốn truy vấn). Vì lượt chờ thường chưa gán bác sĩ, phần lớn ETA chờ dùng hằng số dự phòng — rẻ và đủ cho demo. KHÔNG bao giờ dùng `all.p50Seconds` (trộn nhi+nội).
- **Worker nhắc lịch**: `listQueue` một lần/tenant/vòng (không đọc từng lượt). Ghi chỉ khi thực sự gửi. Tần suất vòng thưa (ví dụ 60s). Trong giới hạn ~50.000 điểm/phút.
- **Extension thêm vào Encounter**: không tăng số resource, chỉ tăng kích thước Encounter — không đáng kể.

## 7. Phân tích rủi ro

- **R1 — `QueueStatus` thêm `'planned-remote'`.** Mọi `switch`/so sánh trên `QueueStatus` phải xử lý giá trị mới. Điểm chạm đã biết: `sortQueue` (queue.ts), màn hình chờ `toDisplayBoard` (hiện lọc `in-exam`/`waiting` — `planned-remote` sẽ KHÔNG hiện trên màn hình công cộng, đúng AC-6.4), thành phần hàng chờ web, số đo (chỉ đọc `finished`, không ảnh hưởng). *Giảm thiểu*: grep toàn repo các so sánh `status ===`; thêm nhãn `QUEUE_STATUS_LABEL`; test `sortQueue` phủ trạng thái mới.
- **R2 — `sortQueue` chen "ngay sau ca đang khám".** Khóa `recall`/`checkedInAt` phải không vượt mặt `urgent` và không phá thứ tự số trong nhóm thường. *Giảm thiểu*: test bảng (table-driven) nhiều kịch bản: urgent + người quay lại + người thường; test **đỏ-khi-gỡ** khóa `recall`.
- **R3 — Cấp số từ xa idempotent khi gọi lại.** `remote` không được làm hỏng vòng tranh số. *Giảm thiểu*: tái dùng y nguyên `checkIn`; test gửi lại cùng `clientUuid` trả `created=false`, không cấp số mới; test hai lễ tân tranh số (đã có khuôn test check-in).
- **R4 — Chống spam tin.** Dễ sai thành bắn liên tục. *Giảm thiểu*: `decideReminder` hàm thuần, test **thời gian ảo**: (a) đúng im lặng tối thiểu; (b) đúng trần; (c) chỉ gửi khi lệch ≥ ngưỡng; (d) "sắp tới lượt" chỉ một lần. Mỗi quy tắc một test đỏ-khi-gỡ.
- **R5 — ETA sai khi thiếu số liệu.** *Giảm thiểu*: `estimateEta` trả `rough=true` + UI gắn nhãn; không hứa hẹn chính xác.
- **R6 — No-PII trong log.** Nhật ký `reminder-*` chỉ ghi id/loại/`reason`, không ghi tin/SĐT/tên. *Giảm thiểu*: test khẳng định dòng nhật ký không chứa SĐT/tên (đỏ-khi-gỡ như test no-PII hiện có).
- **R7 — `checkedInAt` vs `period.start` nhầm lẫn trong số đo.** Số đo T-TELE dùng `examOpened`, không dùng `period.start`/`checkedInAt`; đăng ký từ xa không đụng `examOpened`. *Giảm thiểu*: không sửa `measureVisit`; test số đo không đổi khi có lượt từ xa.
- **R8 (sửa M1) — ETA thổi phồng khi đếm xuyên chuyên khoa.** `peopleAhead` phải lọc theo chuyên khoa; giả định "một bác sĩ/chuyên khoa đang hoạt động" phải nêu ở trang Phạm vi. *Giảm thiểu*: `peopleAhead` lọc chuyên khoa + test đỏ-khi-gỡ bộ lọc; đa-bác-sĩ-một-chuyên-khoa để M1.
- **R9 (sửa M2) — Lượt no-show rơi khỏi vòng nhắc hoặc nhắc sai.** Lượt no-show không có ETA nhưng vẫn phải nhận đúng một tin `missed`. *Giảm thiểu*: `plannableVisits` gồm lượt no-show; `decideReminder` nhánh `noShow` ưu tiên `missed`, tạm dừng ETA; test chuyển trạng thái no-show → arrive không gửi lại `missed`.
- **R10 (sửa M3) — ETA trôi theo `now` gây dội tin.** `delayed` so trên giờ tuyệt đối là chủ ý; chống spam phải chặn dội. *Giảm thiểu*: thứ tự ưu tiên mốc rõ ràng; test giờ-ảo "hàng kẹt, `now` trôi" khẳng định trần/`quietMinutes` chặn spam.

## 8. Kế hoạch kiểm thử

### 8.1 Unit (`pnpm test`, không cần Medplum)

- `packages/clinical`:
  - `eta.test.ts`: `peopleAhead` (bỏ qua `planned-remote`/`done`/`cancelled`); `estimateEta` (p50 vs fallback, cờ `rough`).
  - `reminder.test.ts`: `pickChannel` (SMS→Zalo→none); `reminderMessage` (mọi mốc gồm `missed` — không chứa dữ liệu sức khỏe; `zaloField` lọc tên); `readReminderState`/`applyReminder` round-trip trên Encounter (gồm `sentMissed`). `decideReminder` **thời gian ảo**, mỗi quy tắc một test đỏ-khi-gỡ:
    - cap (trần `maxPerVisit`), quiet (`quietMinutes`), delta (`deltaMinutes`), soon (chỉ một lần).
    - **(M2) no-show**: `noShow=true` phát đúng một `missed` rồi thôi; không phát `soon`/`delayed` khi no-show; khi `arrive` lại (noShow=false) nhận `delayed` bình thường, **không** phát lại `missed` (nhờ `sentMissed`).
    - **(M5) no-show → arrive với `sentSoon=true` từ trước** (thời gian ảo): trạng thái vào có `sentSoon=true`, `sentMissed=true`, chuyển `noShow=true → false` (arrive), `ahead` nhỏ (`<= soonAhead`); khẳng định **KHÔNG** phát lại `soon` (vì giữ `sentSoon`), **KHÔNG** phát lại `missed` (vì giữ `sentMissed`), nhưng **CÓ** thể phát `delayed` nếu ETA lệch ≥ `deltaMinutes` và qua cap/quiet. Đỏ-khi-gỡ: nếu code đặt lại `sentSoon=false` lúc arrive thì test này đỏ (phát `soon` thừa).
    - **(M3) hàng kẹt, `now` trôi, `ahead` không đổi**: khẳng định số tin `delayed` bị `quietMinutes`/`maxPerVisit` giới hạn (không mỗi vòng một tin); ưu tiên mốc `missed` > `soon` > `delayed` khi nhiều điều kiện cùng thỏa.
  - `queue.test.ts` (mở rộng): `buildCheckIn` remote (status `planned`, priority `appointment`, extension `origin='remote'`); walk-in (không `remote`) giữ nguyên `status='arrived'` không có `origin`; `toQueueItem` map `planned-remote`/`remote`/`noShow`/`checkedInAt`; `sortQueue` chen-sau-ca-đang-khám + không vượt `urgent` (đỏ-khi-gỡ khóa `recall`).
    - **(M3) `sortQueue` hai chuyên khoa + một người quay lại**: ca test bảng có đồng thời nhi + nội đang khám và một lượt `nhi` vừa check-in sau no-show (`checkedInAt`); khẳng định người quay lại `nhi` chen **ngay sau ca đang khám CÙNG CHUYÊN KHOA (nhi)**, KHÔNG bị kéo lên trước/sau theo ca `nội`, và không vượt mặt `urgent` cùng chuyên khoa. Đỏ-khi-gỡ việc giới hạn khóa `recall` theo chuyên khoa.
  - `eta.test.ts` bổ sung: **(M1)** `peopleAhead` chỉ đếm cùng chuyên khoa (một bệnh nhân nhi sau 4 nội + 1 nhi → `ahead = 1`, đỏ-khi-gỡ bộ lọc chuyên khoa).

### 8.2 Integration (`pnpm --filter @phongmach/bff test:integration`, cần stack)

- Đăng ký từ xa qua `POST /api/queue { remote:true }`: tạo `planned`, gửi lại cùng `clientUuid` không trùng.
- `POST /api/queue/:id/checkin`: `planned → arrived`, đặt `checkedInAt`, 409 khi không phải `planned`.
- `POST /api/queue/:id/no-show`: đặt `noShowAt`, 409 khi đã `arrived`.
- `GET /api/queue` trả `eta*` hợp lệ; nhật ký `remote-register`/`remote-arrive`/`remote-no-show`/`reminder-preview` được ghi và **không chứa PII**.
- (Nếu bật) worker nhắc lịch: một vòng đặt đúng `reminderSentCount`/mốc, không gửi trùng mốc, hai vòng không ghi đè sai.
- Lưu ý hạn mức đăng nhập Medplum 5 lần/phút/IP khi chạy liên tiếp.

### 8.3 E2E (`pnpm e2e`, cần stack + seed + BFF + web)

- Bổ sung bước trong `apps/clinic-web/e2e/visit.mjs` (hoặc file e2e mới `remote.mjs`):
  1. Lễ tân đăng ký từ xa → thấy số + ETA; mở "Xem trước tin nhắc" → thấy badge `MÔ PHỎNG`, không có thuốc/chẩn đoán trong tin.
  2. Khách tới quầy → check-in → lượt chuyển sang đang chờ.
  3. Kịch bản no-show: đánh dấu "chưa có mặt" số N, khám số kế; N check-in → N đứng ngay sau ca đang khám (kiểm thứ tự `queue-row`).
  4. **Cập nhật assertion trang "Phạm vi"/dải nhãn**: "nhắc giờ" nằm ở "Mô phỏng", "đăng ký từ xa + giữ chỗ nhẹ" ở "Đã làm thật"; dải nhãn khớp (sửa các assertion dòng ~448–456 hiện khẳng định "đặt lịch/nhắc lịch" ở "Chưa làm").
- Bẫy Playwright phải tránh: **không** `page.waitForFunction` với hàm `async` (dùng `eventually(() => page.evaluate(...))`); nếu test có mất mạng thì **không** `setOffline` sau reload (tính năng này không bắt buộc đụng ngoại tuyến — ưu tiên không đưa offline vào bài để tránh bẫy đã biết).

## 9. Phân tách M0 (demo 13/11/2026) vs M1

| Hạng mục | M0 (demo trọn vẹn) | M1 (pilot thật) |
|---|---|---|
| **Đăng ký từ xa** | THẬT — lễ tân cấp số qua điện thoại (`POST /api/queue {remote}`) | Trang **khách tự đăng ký** (chống spam số ảo + định danh khách) |
| **Cấp số + mã lượt** | THẬT (tái dùng cơ chế hiện có) | Như M0 |
| **Giữ chỗ nhẹ + chen sau ca đang khám** | THẬT (`sortQueue` + check-in/no-show) | Như M0 |
| **Ước tính giờ (ETA)** | THẬT — đếm người cùng chuyên khoa × thời gian một lượt (p50 theo **bác sĩ** nếu lượt đã gán bác sĩ + đủ số liệu, nếu không **hằng số dự phòng theo chuyên khoa**; KHÔNG dùng `all.p50`); giả định một bác sĩ/chuyên khoa | **Nhiều bác sĩ song song trong một chuyên khoa** (đếm theo từng luồng bác sĩ); có thể bổ sung phân rã p50 theo chuyên khoa trong `metrics.ts`; tinh chỉnh theo số liệu pilot; có thể thêm khung giờ hẹn mềm |
| **Nội dung tin (không PII sức khỏe)** | THẬT (hàm thuần `reminderMessage`) | Như M0, map sang mẫu SMS/ZNS được duyệt |
| **Chống spam (`decideReminder`)** | THẬT (hàm thuần + test) | Như M0, chỉnh ngưỡng theo thực tế |
| **Gửi SMS** | **MÔ PHỎNG CÓ NHÃN** (xem trước, không gửi) | **THẬT** — nhà cung cấp brandname VN + chi phí + đồng ý nhận tin |
| **Gửi Zalo** | **MÔ PHỎNG CÓ NHÃN** (xem trước) | **THẬT** — mẫu ZNS được duyệt + pháp chế |
| **Worker nhắc lịch nền** | Tùy chọn (cờ tắt mặc định khi demo); no-op có nhãn | Bật, gọi `ReminderSender` thật |

## 10. Tài liệu/hiện trạng cần cập nhật khi làm xong

- `apps/clinic-web/src/components/Scope.tsx` (REAL/SIMULATED/MISSING như 4.3).
- `apps/clinic-web/src/components/DemoBanner.tsx` (như 4.3).
- `apps/clinic-web/e2e/visit.mjs` — bước kiểm trang "Phạm vi"/dải nhãn (như 8.3).
- `README.md` (mục "Giới hạn") và `docs/ke-hoach-trien-khai.md` (mục 5.2/5.7/5.9) — mô tả hiện trạng đăng ký từ xa + nhắc giờ mô phỏng.

## 11. Khả năng tách thành spec triển khai từng bước

Thiết kế này tách gọn thành các task tuần tự, mỗi task có thể typecheck + test độc lập:

1. **T1 — Domain thuần (`packages/clinical`)**: thêm extension URN; `eta.ts`; `reminder.ts`; mở rộng `queue.ts`/`dto.ts`. + unit test (8.1). *Không chạm Medplum.*
   - **Checklist bắt buộc trước khi đổi chỉ số nhóm trạng thái `done`/`cancelled` 2 → 3 (sửa NIT-8, giảm thiểu R1):**
     1. `grep` toàn repo mẫu `group(` để liệt kê mọi nơi dùng hàm nhóm trạng thái của `sortQueue`.
     2. `grep` các so sánh dựa trên **giá trị tuyệt đối** của nhóm/`QueueStatus` (ví dụ `group(... ) === 2`, `=== 3`, `> 1`, `<`, hay bất kỳ so sánh số thứ tự trạng thái cố định nào).
     3. Khẳng định bằng chứng grep rằng **không nơi nào** so sánh giá trị tuyệt đối của `group`/thứ tự trạng thái (chỉ dùng để `sort`, tức chỉ lấy dấu của hiệu `group(a) - group(b)`). Nếu phát hiện có so sánh giá trị tuyệt đối, phải sửa nơi đó cùng lúc với thay đổi 2 → 3.
     4. Chạy lại toàn bộ test `sortQueue` (gồm ca hai chuyên khoa + người quay lại ở §8.1) sau khi đổi.
2. **T2 — Store/BFF**: `buildCheckIn` remote qua `checkIn`; `arriveRemote`/`markNoShow`; làm giàu ETA ở `listQueue`; route check-in/no-show/reminder-preview; `AuditAction` mới. + integration test (8.2).
3. **T3 — Web**: `RemoteRegister.tsx`, `ReminderPreview.tsx`, mở rộng hàng chờ; `api.ts`. + nhãn Scope/DemoBanner.
4. **T4 — E2E + tài liệu**: bước e2e đăng ký/giữ chỗ/xem trước; cập nhật assertion "Phạm vi"; README/docs.
5. **T5 (tùy chọn) — Worker nhắc lịch nền mô phỏng** sau khuôn `outbox.ts`, cờ tắt mặc định.

## 12. Quyết định mở còn lại (cần người dùng xác nhận, có khuyến nghị)

1. **Ngưỡng chống spam cụ thể.** Khuyến nghị mặc định: lệch ≥ **20 phút**, im lặng ≥ **15 phút**, trần **4 tin/lượt**, "sắp tới lượt" khi còn **≤ 2** người. Để cấu hình được. → *Đề nghị chốt theo mặc định này; chỉnh sau phiên thử M0-1.*
2. **Hằng số ETA dự phòng.** Khuyến nghị: nhi **8 phút**, nội **10 phút**/lượt. → *Chốt theo đây, hiệu chỉnh bằng số liệu phiên thử.*
3. **Bật worker nhắc lịch nền trong demo?** Khuyến nghị **tắt** khi demo trực tiếp (tránh tin tự chạy phá kịch bản 10 phút), vẫn viết + test đầy đủ. → *Đề nghị: xem trước on-demand là đường demo chính; worker để sẵn cho M1.*
4. **ETA ở `GET /api/queue` dùng lớp p50 nào?** **ĐÃ CHỐT (sửa HIGH-1):** đúng **hai lớp** — p50 theo **bác sĩ** nếu lượt đã gán bác sĩ và đủ số liệu (một truy vấn gom map `{doctorUserId → p50}`), nếu không dùng **hằng số dự phòng theo chuyên khoa**. KHÔNG có lớp "p50 theo chuyên khoa" (không tồn tại trong `metrics.ts`); KHÔNG dùng `all.p50`. Vì lượt chờ thường chưa gán bác sĩ, phần lớn ETA chờ dùng hằng số dự phòng — chủ ý, rẻ, nhất quán AC-2.3.
5. **(sửa M1) Mô hình ETA M0: một bác sĩ/chuyên khoa.** `peopleAhead` đếm theo chuyên khoa, giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự (khớp phòng khám tư nhỏ + công cụ phiên thử). Giả định này do người dùng **đã xác nhận** (phòng khám thường chỉ một bác sĩ/chuyên khoa tại một thời điểm). → *(sửa NIT-7) Trước T4/demo, cần đối chiếu **seed phòng khám demo thực tế** (script seed hai phòng khám demo + dữ liệu nạp), KHÔNG chỉ `infra/trial.mjs`, để chắc chắn mỗi chuyên khoa đang hoạt động chỉ có một bác sĩ. Nếu seed demo lại tạo hai bác sĩ cùng một chuyên khoa, phải hạ kỳ vọng ETA hoặc ghi nhãn Phạm vi tương ứng trước demo. Nhiều bác sĩ cùng chuyên khoa (chạy thật) để M1.*

Không mục nào ở trên chặn việc bắt đầu T1 (domain thuần) — các con số đều để cấu hình.

---

## 13. Phản hồi các finding của design review (vòng sửa)

> `design-review.json` tồn tại ⇒ đây là vòng sửa. Dưới đây là xử lý từng finding. Lưu ý: tài liệu review được viết dựa trên một bản thiết kế dùng từ vựng khác đôi chút (`origin`/`calledPastAt`/`missed`/`plannableVisits`/`eta-shift`), nhưng **mọi finding đều là mối lo thiết kế thật** và áp dụng cho bản này; đã sửa theo đúng tinh thần và dùng lại từ vựng của review nơi rõ hơn (`origin`, `missed`, `plannableVisits`).

- **M1 (MEDIUM) — Công thức ETA xuyên chuyên khoa.** **ĐÃ SỬA.** Mục 1.6 + 2.4: `peopleAhead` chỉ đếm lượt **cùng chuyên khoa** (chọn phương án (a) của review); giả định "một bác sĩ/chuyên khoa đang hoạt động" nêu rõ ở mục 1.6, trang Phạm vi (4.3), bảng M0/M1 (9) và quyết định mở (12.5). Đa-bác-sĩ-một-chuyên-khoa chuyển sang M1. Test đỏ-khi-gỡ bộ lọc chuyên khoa (8.1). Xác nhận bằng công cụ `infra/trial.mjs` (mỗi bác sĩ một hàng theo chuyên khoa).
- **M2 (MEDIUM) — No-show × vòng nhắc chưa khép.** **ĐÃ SỬA.** Thêm mốc `missed` vào `ReminderMilestone` (3.1); `decideReminder` nhận `noShow` + `etaAt` optional, nhánh no-show phát đúng một `missed` rồi tạm dừng tin ETA (bước 3). Thêm `sentMissed` vào `ReminderState` + extension `reminderSentMissed` (3.2). Định nghĩa `plannableVisits` và vị trí của lượt no-show trong đó (3.2.1). Bổ sung mốc `missed` vào requirements (AC-4.1/AC-4.5). Test chuyển no-show → arrive không gửi lại `missed` (8.1).
- **M3 (MEDIUM) — ETA trôi theo `now` + chồng mốc.** **ĐÃ SỬA.** Mục 3.1 nêu rõ `delayed` so trên **giờ dự kiến tuyệt đối** (gồm trôi `now`) là **chủ ý**; định **thứ tự ưu tiên mốc `missed` > `soon` > `delayed`**, mỗi lần chỉ phát một mốc; gộp "đổi vị trí" và "trôi thời gian" vào **một** ngưỡng `deltaMinutes` (không có `late`/`eta-shift` riêng). Chống spam (quiet + cap) đảm bảo không dội tin khi hàng kẹt. Test giờ-ảo "hàng kẹt, `now` trôi" (8.1), rủi ro R10.
- **N1 (NIT) — cancel nới sang `planned` + vai trò.** **ĐÃ SỬA.** Thêm mục 2.3.1: nới `cancelVisit` cho `status === 'planned'`, **giữ `ALL_ROLES`** cho route cancel, `'not-waiting'` dùng chung cho `planned` bị chối, kiểu trả về không đổi; test đỏ-khi-gỡ.
- **N2 (NIT) — `origin` ghi lúc tạo.** **ĐÃ SỬA.** Đổi `remoteRegistered` → `EXTENSIONS.origin` (`valueCode: 'remote'`); mục 1.1 ghi rõ `buildCheckIn` ghi extension này **lúc tạo** khi `remote===true`; mục 1.2 nêu `toQueueItem` đọc `origin` (không suy từ `status`). Cập nhật 2.1/3.3 theo tên mới.

Về các điểm "chưa kiểm" (phần D của review): U-a (seed demo một/nhiều chuyên khoa) đã đối chiếu `infra/trial.mjs` cho thấy phiên thử chạy một luồng/chuyên khoa — ghi vào quyết định mở 12.5 để xác nhận trước demo; U-b (mẫu `updateResource`+`ifMatch`) để người hiện thực hoàn thiện khi đọc `medplum.ts` (đã có mẫu ở `cancelVisit`/`openVisit`); U-c (hằng số policy/fallback) là quyết định mở có mặc định, không chặn T1.

---

## 14. Phản hồi design review — VÒNG CUỐI (1 HIGH + 4 MEDIUM + 3 NIT)

> Đây là vòng sửa cuối. Đã đối chiếu lại code thật (`services/bff/src/metrics.ts`, `packages/clinical/src/queue.ts`) để xác nhận các khẳng định của reviewer. Người dùng đã **chốt cứng**: phòng khám thường chỉ một bác sĩ/chuyên khoa tại một thời điểm; HIGH-1 chọn **cách (b)** của reviewer.

- **HIGH-1 — "p50 theo chuyên khoa" không có nguồn trong `metrics.ts`.** **ĐÃ SỬA theo cách (b).** Đã đối chiếu `metrics.ts`: `computeMetrics` chỉ phân rã theo **bác sĩ** (`doctors[]`) + nhóm tổng `all`, KHÔNG có phân rã theo chuyên khoa — khẳng định của reviewer đúng. **BỎ HẲN** khái niệm "p50 theo chuyên khoa" khỏi mọi nơi: §1.7 (mô hình hai lớp: p50-bác-sĩ-nếu-có → hằng số dự phòng theo chuyên khoa), §2.4 (chọn p50 đúng hai lớp), §6 (map `{doctorUserId → p50}` một truy vấn, không có map chuyên khoa), §12.4 (chốt hai lớp), bảng §9. **KHÔNG chạm `metrics.ts`.** Ghi rõ **TUYỆT ĐỐI KHÔNG dùng `all.p50`** cho ETA (trộn nhi+nội gây sai lệch). requirements AC-2.3 + §2.1 (glossary ETA) sửa khớp đúng hai lớp này.
- **MEDIUM-2 — Mâu thuẫn requirements AC-2.3 ↔ design §2.4 về nguồn p50.** **ĐÃ SỬA.** Hai tài liệu nay **nhất quán**: cả AC-2.3 và §1.7/§2.4 đều mô tả **đúng hai lớp** (p50-bác-sĩ-nếu-có → hằng số dự phòng theo chuyên khoa), KHÔNG có lớp p50-chuyên-khoa. Nêu rõ ở cả hai nơi: **lượt đang chờ thường chưa gán bác sĩ** (bác sĩ chỉ gán khi `markCalled`/mở hồ sơ) nên **phần lớn lượt chờ ở đường hàng chờ dùng hằng số dự phòng theo chuyên khoa** — là **chủ ý**, không phải thiếu sót.
- **MEDIUM-3 — "chen ngay sau ca đang khám" nhập nhằng khi nhiều chuyên khoa.** **ĐÃ SỬA.** §1.5 định nghĩa dứt khoát **"chen ngay sau ca đang khám CÙNG CHUYÊN KHOA"**: khóa `recall`/`checkedInAt` chỉ so sánh giữa các lượt `waiting` **cùng `specialty`**. Thêm ca test bảng `sortQueue` **hai chuyên khoa + một người quay lại** vào §8.1 (M3) để khóa ý nghĩa (đỏ-khi-gỡ giới hạn theo chuyên khoa). Ghi ở trang "Phạm vi" (§1.5 + §4.3): M0 bảo đảm đúng khi mỗi chuyên khoa chỉ một bác sĩ hoạt động tại một thời điểm.
- **MEDIUM-4 — trình tự no-show chưa rõ ai gọi `markNoShow` và khi nào.** **ĐÃ SỬA.** §2.3 mô tả **trình tự hai thao tác độc lập**: (1) bác sĩ bấm "Gọi tiếp (chưa có mặt)" trên hàng của lượt N → `POST /api/queue/:id/no-show` (đặt `noShowAt`, giữ `planned`); (2) **sau đó** bác sĩ mở lượt kế bằng `markCalled` như bình thường. Nêu rõ `markNoShow` KHÔNG tự mở lượt kế và `markCalled` KHÔNG tự đánh dấu no-show; nêu hệ quả nếu bác sĩ mở thẳng lượt kế mà quên đánh dấu N (N vẫn `planned`, không có nhãn "Chưa có mặt", không nhận tin `missed`, nhưng không mất/trùng dữ liệu). §4.2 đặt nút ngay trên hàng N để nhắc trình tự.
- **MEDIUM-5 — trạng thái nhắc lịch khi arrive sau no-show chưa rõ.** **ĐÃ SỬA.** §3.2.1 quy định dứt khoát: `arriveRemote` chỉ xóa `noShowAt` + đặt `checkedInAt`, **KHÔNG đụng `ReminderState`**; **GIỮ `sentSoon`** (không phát lại "sắp tới lượt" — khách đã tới quầy), **GIỮ `sentMissed`** (không phát lại "đã qua lượt"); vẫn có thể phát `delayed` nếu ETA lệch đủ và qua cap/quiet. Thêm test giờ-ảo no-show→arrive với `sentSoon=true` từ trước vào §8.1 (M5, đỏ-khi-gỡ). requirements AC-4.8 sửa khớp (giữ `sentSoon`, không phát lại "sắp tới lượt").
- **NIT-6 — `CheckInInput.priority` bắt buộc, mâu thuẫn câu "mặc định appointment".** **ĐÃ SỬA.** Đã xác nhận trong `queue.ts`: `priority: QueuePriority` là bắt buộc. §1.1 + §2.1 sửa: **route** `POST /api/queue` đặt `priority = 'appointment'` khi `remote === true` và client không gửi `priority`, **trước khi** dựng `CheckInInput`; `buildCheckIn`/`CheckInInput` giữ `priority` bắt buộc, không default bên trong.
- **NIT-7 — giả định "một bác sĩ/chuyên khoa" dựa trên `trial.mjs` chưa đủ.** **ĐÃ SỬA.** §12.5: trước T4/demo phải đối chiếu **seed phòng khám demo thực tế** (script seed + dữ liệu nạp), KHÔNG chỉ `infra/trial.mjs`, để chắc mỗi chuyên khoa hoạt động chỉ một bác sĩ; nếu không, hạ kỳ vọng ETA hoặc ghi nhãn Phạm vi.
- **NIT-8 — đổi chỉ số `group` 2 → 3 cần quét giá trị tuyệt đối.** **ĐÃ SỬA.** §11 T1 thêm **checklist bắt buộc**: `grep group(` + các so sánh số thứ tự trạng thái, khẳng định không nơi nào so sánh giá trị tuyệt đối của `group` trước khi đổi 2 → 3; nếu có thì sửa cùng lúc.

**Xác nhận bất biến giữ nguyên:** BFF là lớp duy nhất gọi Medplum; web không import `@medplum`, chỉ `/api` + import *type*; tenant từ phiên JWT; nhật ký fail-closed không PII; mọi phần mô phỏng có nhãn + liệt kê ở trang Phạm vi; idempotent theo `clientUuid` + `ifNoneExist`; logic hẹn giờ test bằng thời gian ảo + mutation (đỏ-khi-gỡ). Thiết kế vẫn tách gọn thành T1–T5 (§11) để triển khai từng bước. **Không chạm code sản phẩm trong vòng này — chỉ sửa tài liệu.**
