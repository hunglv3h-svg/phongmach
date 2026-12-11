# Đăng ký khám từ xa, giữ chỗ nhẹ và xem trước nhắc giờ (mô phỏng) — PR #35

Tính năng thêm một lượt hàng chờ kiểu mới: lễ tân cấp số qua điện thoại trước khi khách tới (Encounter `planned` + extension `origin=remote`, priority bị BFF ép thành `appointment`), khách tới quầy thì check-in (`planned → arrived`, ghi `checkedInAt`), tới lượt mà chưa có mặt thì bác sĩ đánh dấu `noShowAt` và số không mất. Kèm theo là ETA hai lớp tính tại BFF (p50 theo bác sĩ, nếu không có thì hằng số dự phòng theo chuyên khoa) và một bản xem trước tin nhắc SMS/Zalo có nhãn MÔ PHỎNG, không gửi gì. Đường ghi tái dùng `checkIn`/`createResourceIfNoneExist` nên giữ nguyên tính idempotent của việc cấp số; mỗi chuyển trạng thái là một `updateResource` + `If-Match`, 412 trả 409.

Watch for:
- (confirmed) `sortQueue` sau thay đổi **không còn là thứ tự toàn phần**: cùng một tập ba lượt cho ba kết quả sắp xếp khác nhau tùy thứ tự Medplum trả về. Thứ tự gọi, chip "Tiếp theo", `peopleAhead` và ETA đều trôi theo.
- (confirmed) Khóa `recall` bật cho **mọi** lượt từ xa đã check-in, không chỉ người lỡ lượt: `arriveRemote` luôn ghi `checkedInAt` và xóa `noShowAt`, nên không còn phân biệt được "quay lại sau no-show" với "tới quầy lần đầu".
- (confirmed) `doctorP50` chạy một truy vấn Encounter `_count=1001` trên cửa sổ 14 ngày ở **mỗi** `GET /api/queue`, mà web poll hàng chờ 5 giây một lần trên từng máy.

**Verdict**: NEEDS_CHANGES

## High-level view

Thứ tự hàng chờ là vấn đề nặng nhất. Comparator mới so khóa `recall` chỉ khi hai lượt cùng chuyên khoa, khác chuyên khoa thì so số thứ tự; hai quy tắc này tạo ra chu trình (A < C, C < B, B < A) nên kết quả `Array.prototype.sort` phụ thuộc thứ tự đầu vào. `listQueue` không truyền `_sort`, nên thứ tự đầu vào là thứ tự Medplum trả về và đổi mỗi khi một Encounter trong ngày được cập nhật.

Giữ chỗ nhẹ hoạt động nhưng không đúng như tài liệu hứa. Dấu hiệu nhận ra "người quay lại sau no-show" là sự tồn tại của `checkedInAt`, mà `checkedInAt` được ghi cho mọi lượt từ xa khi check-in. Hệ quả: khách từ xa tới quầy luôn chen trước người chờ cùng chuyên khoa cùng mức ưu tiên có số nhỏ hơn, và giữa những khách từ xa thì thứ tự là theo giờ tới quầy chứ không theo số. Dòng "chờ bao lâu" trên hàng chờ cũng tính từ lúc gọi điện, không phải từ lúc tới quầy.

ETA và thứ tự gọi nói hai điều khác nhau: ETA của lượt `planned-remote` giả định khách được khám sau tất cả người đang chờ, nhưng ngay khi check-in thì lượt đó nhảy lên đầu nhóm chờ, nên giờ báo qua điện thoại lệch có hệ thống. Riêng về chi phí, ETA kéo một truy vấn số đo nặng vào đúng endpoint bị poll dày nhất, không cache.

Đường nhắc giờ nối một nửa, và phần thiếu rộng hơn những gì mô tả PR nêu: ngoài `reminder-send` chưa có đường phát, cả `decideReminder`/`applyReminder`/`readReminderState` đều chưa có người gọi trong mã chạy thật, nên nhãn "lệch > 15 phút" trên hàng chờ không bao giờ hiện được. Route xem trước lại chọn mốc tin bằng `milestoneFor` riêng với quy tắc khác `decideReminder`, tức hai nguồn chọn mốc cùng tồn tại trước khi worker ra đời.

Chống spam có một đảo thứ tự: trần số tin và khoảng im lặng được xét **trước** khi chọn mốc, nên tin duy nhất đòi khách hành động ("đã tới lượt, mời quay lại quầy") có thể bị chặn bởi các tin ETA đã gửi trước đó.

Vùng kiểm thử lệch về integration. `pnpm test` chỉ chạy `test/unit`, mà ba route mới, `enrichEta`, `milestoneFor` và bất biến ép `priority` chỉ có bài trong `test/integration` (cần Medplum thật). Logic miền thuần thì ngược lại: phủ dày, mỗi biện pháp an toàn có một bài đỏ-khi-gỡ ghi rõ trong chú thích.

Nhãn mô phỏng: dải nhãn demo bỏ "đặt lịch" khỏi danh sách "Chưa có" ở cả hai chế độ, trong khi trang "Phạm vi" vẫn ghi "khung giờ hẹn cứng" là phần chưa có, và e2e không có khẳng định nào buộc hai nơi khớp nhau ở điểm này.

Phần sửa 429 của Medplum đúng hướng và `beforeAll` cộng thêm `ADMIN_LOGIN_MAX_WAIT_MS` là cần thiết (`hookTimeout` toàn cục chỉ 60 giây), nhưng thông điệp lỗi khi hết lượt thử lại chỉ sang hướng cấu hình/stack, và backoff cố định 61 giây không jitter chỉ đủ cho đúng một tệp vượt hạn mức.

<details>
<summary>Issues (17)</summary>

1. **`sortQueue` không phải thứ tự toàn phần** — khóa `recall` chỉ so khi cùng chuyên khoa tạo chu trình so sánh; kết quả sort phụ thuộc thứ tự Medplum trả về. Chuyển sang khóa sắp xếp tính trước (hoặc sắp trong từng chuyên khoa rồi trộn) và thêm bài kiểm mọi hoán vị.
2. **`recall` áp cho mọi khách từ xa** — `checkedInAt` được ghi khi check-in bất kể trước đó có no-show hay không, và `noShowAt` bị xóa, nên không còn dấu để phân biệt. Giữ một dấu bền "đã từng no-show" cho `recallRank`, hoặc sửa README/Phạm vi cho khớp hành vi thật.
3. **Thứ tự giữa các khách từ xa theo giờ tới quầy** — hai lượt cùng `recall=0` so `checkedInAt`, nên số 20 tới trước đứng trên số 5 tới sau; trái với lời hứa "số không mất".
4. **ETA trái với thứ tự gọi** — `peopleAhead` tính như thể lượt từ xa được khám sau mọi người đang chờ, còn `recall` lại đưa lượt đó lên đầu. Cho hai mô hình dùng cùng một giả định.
5. **`doctorP50` chạy mỗi nhịp poll** — truy vấn Encounter 14 ngày, `_count=1001`, mỗi `GET /api/queue` (poll 5 giây/máy) và thêm một lần nữa cho mỗi đăng ký từ xa. Thêm cache theo tenant với TTL.
6. **Phản hồi đăng ký im lặng mất ETA** — nếu `sorted.find(...)` không thấy item vừa tạo thì trả `result.item` không có `etaAt`, màn xác nhận mất dòng giờ ước tính mà không báo. Trả cờ "chưa tính được ETA" thay vì bỏ trống.
7. **Giờ chờ tính từ lúc đăng ký** — `Queue.tsx` dùng `arrivedAt` (= giờ gọi điện) cho dòng "chờ …" của mọi hàng `waiting`; dùng `checkedInAt ?? arrivedAt`.
8. **`etaWarn` không bao giờ bật** — không có đường ghi `reminderLastEtaAt` trong mã chạy thật, nên nhãn `row-eta-warn` là UI chết ở M0. Ẩn nhãn hoặc nối đường ghi.
9. **`ACTION_LABEL` thiếu `reminder-send`** — 4 trong 5 action mới có nhãn; màn nhật ký sẽ hiện mã thô khi worker nối vào.
10. **Hai nguồn chọn mốc tin** — `milestoneFor` (route xem trước) và `decideReminder` (đường gửi) dùng quy tắc khác nhau; `registered` chỉ xuất hiện ở nguồn thứ nhất. Gộp về một nguồn trước khi nối worker T5.
11. **`cap`/`quiet` chặn mốc `missed`** — xét trần số tin và im lặng trước khi chọn mốc, nên tin "mời quay lại quầy" có thể không bao giờ được gửi. Cho `missed` vượt `quiet` và chừa suất riêng ngoài `maxPerVisit`.
12. **Route mới không có bài trong `pnpm test`** — `enrichEta`, `milestoneFor`, ép `priority='appointment'`, các nhánh 403/409 chỉ có ở `test/integration`. `FakeStore` đã đủ để viết bài route-level ở `test/unit`.
13. **Nhánh `channel: null` chưa có bài nào** — bệnh nhân không có SĐT: không unit, không integration (mọi bệnh nhân trong `remote.test.ts` đều có SĐT), không e2e.
14. **Dải nhãn bỏ "đặt lịch" khỏi "Chưa có"** — `DemoBanner` không còn công bố khoảng trống lịch hẹn trong khi `Scope.tsx` vẫn ghi "khung giờ hẹn cứng" là chưa có. Giữ lại mục đó trong dải nhãn, hoặc thêm khẳng định e2e buộc mọi mục MISSING có mặt trong dải nhãn.
15. **Thông điệp lỗi 429 chỉ sai hướng** — hết 3 lần gửi vẫn 429 thì ném thông điệp "Stack Medplum đã chạy chưa? Thông tin đăng nhập không khớp". Tách một thông điệp riêng cho hạn mức.
16. **Backoff 429 không jitter, không đọc `Retry-After`** — đủ cho 6 tệp integration, vỡ khi thêm tệp thứ 7–8 (nhiều tệp cùng thức, cùng tranh một cửa sổ 5 suất). Thêm jitter hoặc chia sẻ một lần đăng nhập cho cả suite.
17. **`queue/labels.ts` viện dẫn một bất biến không tồn tại** — `Queue.tsx`/`PatientDetail.tsx`/`Visit.tsx` vẫn import giá trị runtime từ `@phongmach/clinical`, nên module web-local chỉ tạo thêm bản `SPECIALTY_LABEL` thứ hai; `verification.md` mục 2 ghi "Queue.tsx nay import type-only" không khớp mã.

</details>

<details>
<summary>Details</summary>

### `sortQueue` không còn là thứ tự toàn phần

Comparator mới có hai nhánh loại trừ nhau trong cùng nhóm `waiting`, cùng mức ưu tiên:

```
cùng chuyên khoa  →  recallRank (checkedInAt ? 0 : 1), rồi checkedInAt, rồi số
khác chuyên khoa  →  chỉ số thứ tự
```

Ba lượt đang chờ, cùng `normal`, số thứ tự phân biệt:

```
A = nội, số 9, có checkedInAt       cmp(A,C) = -1   (cùng nội → recall)
B = nhi, số 7                       cmp(C,B) = -2   (khác khoa → số)
C = nội, số 5, không checkedInAt    cmp(A,B) = +2   (khác khoa → số)
```

A < C, C < B, B < A. Chạy thật trên V8 với sáu hoán vị đầu vào cho ba kết quả khác nhau:

```
A B C  =>  C > B > A
A C B  =>  A > C > B
B A C  =>  B > A > C
B C A  =>  A > C > B
C A B  =>  B > A > C
C B A  =>  C > B > A
```

Ba trong sáu hoán vị đặt C (số 5, chưa từng lỡ lượt) trước A, tức chính bảo đảm "người quay lại chen ngay sau ca đang khám" bị mất tùy thứ tự đầu vào. `listQueue` gọi `medplum.search('Encounter', dayQuery(...))` mà `dayQuery` không đặt `_sort`, nên thứ tự bundle là thứ tự Medplum chọn và đổi mỗi khi một Encounter trong ngày được cập nhật (mở hồ sơ, check-in, no-show). Hệ quả không chỉ ở hiển thị: `peopleAhead` dừng ở `i.id === target.id` trên danh sách đã sắp, nên `ahead` và ETA đổi theo; chip "Tiếp theo" (`idx === 0`) có thể chỉ sai người giữa hai nhịp poll cách nhau 5 giây.

Hai bài `M3`/`M3b` không bắt được vì mỗi bài chỉ kiểm thứ tự tương đối của một tập đã lọc, với một thứ tự đầu vào duy nhất.

Cách sửa giữ đúng ý thiết kế: đừng để khóa `recall` nằm trong comparator có điều kiện theo chuyên khoa. Tính trước một khóa sắp xếp toàn phần cho từng lượt (ví dụ với lượt `waiting` có `checkedInAt`, thay số thứ tự bằng `min(số của các lượt waiting cùng chuyên khoa cùng ưu tiên) - 1`), rồi sort theo `(group, priority, khóa)`; hoặc sắp xếp trong từng chuyên khoa rồi trộn theo số. Bài kiểm bắt được đột biến này là bài chạy sort trên **mọi hoán vị** của một tập mẫu và khẳng định kết quả giống nhau.

### Khóa `recall` bật cho mọi lượt từ xa đã check-in

`arriveRemote` lọc bỏ cả `noShowAt` lẫn `checkedInAt` cũ rồi ghi `checkedInAt = now`. `recallRank` chỉ xét **sự tồn tại** của `checkedInAt`:

```ts
const recallRank = (i: QueueItem): number => (i.checkedInAt ? 0 : 1);
```

Sau check-in không còn dấu nào phân biệt người vừa lỡ lượt với người tới quầy lần đầu — `noShowAt` đã bị xóa. Nên "chen ngay sau ca đang khám" áp cho **mọi** khách từ xa khi họ tới quầy, không phải chỉ người lỡ lượt như README và trang "Phạm vi" mô tả. Hai hệ quả cụ thể:

- Một lượt đi bộ tới quầy được đánh `priority='appointment'` (route vẫn cho phép) luôn bị đẩy sau mọi khách từ xa đã check-in cùng chuyên khoa, bất kể số thứ tự.
- Giữa hai khách từ xa đều đã check-in, thứ tự theo `checkedInAt` tăng dần, tức theo giờ tới quầy chứ không theo số đã cấp: số 20 tới lúc 8:00 đứng trước số 5 tới lúc 8:05.

Nếu đây là hành vi mong muốn thì README/Phạm vi cần nói "khách từ xa tới quầy được chen trước", không phải "người lỡ lượt được chen". Nếu không, cần một dấu bền ("đã từng no-show") để `recallRank` dựa vào, và `arriveRemote` không được xóa dấu đó.

### ETA báo cho khách trái với thứ tự thực tế sau check-in

`peopleAhead` cố ý không đếm `planned-remote` (chưa chắc tới đúng lượt) và `statusGroup` đặt `planned-remote` sau toàn bộ `waiting`. Vì vậy ETA của một lượt từ xa = `now + (số người in-exam/waiting cùng chuyên khoa) × thời gian một lượt`, tức giả định khách được khám **sau** tất cả người đang chờ. Nhưng ngay khi khách check-in, khóa `recall` đưa lượt đó lên đầu nhóm `waiting` cùng chuyên khoa. Giờ báo qua điện thoại vì vậy luôn muộn hơn giờ thực tế — lệch theo đúng hướng gây mất lòng tin cho người đang chờ tại quầy. Nếu giữ `recall` như hiện tại thì `peopleAhead` của lượt từ xa phải tính theo vị trí sau check-in.

### `doctorP50` chạy trên mọi nhịp poll hàng chờ

```
Queue.tsx  usePoll(…, 5000)
   └─► GET /api/queue
          ├─► listQueue(day)            search Encounter, _count=200, _include=patient
          └─► doctorP50(day-13, 1000)   search Encounter status=finished, date≥…, _count=1001
```

`doctorP50` gọi `finishedVisits(fromDay, 1000)`: một truy vấn Encounter `_sort=-date&_count=1001` trên 14 ngày, rồi tính percentile trong bộ nhớ. Không cache, không TTL. Với 2–3 máy mở hàng chờ, đó là một truy vấn 1000 dòng cứ ~2 giây một lần cho mỗi tenant, trên hạn mức FHIR của tài khoản máy (`conflict.test.ts` ghi 50.000 điểm/phút). `POST /api/queue` với `remote:true` còn gọi thêm `listQueue` + `doctorP50` lần nữa sau khi tạo: 3 vòng gọi cho một lần đăng ký. p50 theo bác sĩ thay đổi theo ngày, không theo giây — một cache theo tenant với TTL vài chục giây (hoặc tính lại khi `completeVisit` chạy) bỏ gần hết chi phí này mà không đổi hành vi quan sát được.

Cùng chỗ này, nhánh `remote` tìm lại item vừa tạo bằng `sorted.find((i) => i.id === result.item.id)`; không thấy thì trả `result.item` **không có ETA**, im lặng, và màn xác nhận mất dòng "Giờ khám ước tính" mà không báo gì. Bài integration hiện có cho thấy Medplum trả về item ngay trong thực tế. (possible — cần kiểm tra bảo đảm read-after-write của search Medplum ở tải cao)

### Giờ chờ hiển thị tính từ lúc gọi điện

`arriveRemote` cố ý không đụng `period.start` (giữ mốc đăng ký), nhưng `Queue.tsx` vẫn hiển thị `chờ {waitText(i.arrivedAt, now)} (từ {formatClock(i.arrivedAt)})` cho mọi hàng `waiting`. Khách đăng ký lúc 8:00 và tới quầy lúc 11:00 hiện "chờ 3 giờ" ngay khi check-in. `checkedInAt` đã có trong `QueueItem` và được trả về web nhưng không chỗ nào dùng; `checkedInAt ?? arrivedAt` cho dòng này là đủ.

### Đường nhắc giờ nối một nửa, hai nguồn chọn mốc

Grep toàn `services/` và `apps/`: `decideReminder`, `applyReminder`, `readReminderState` không có người gọi nào ngoài test. Mô tả PR công bố `reminder-send` chưa có đường phát, nhưng hệ quả rộng hơn một action chưa dùng:

- `reminderLastEtaAt` không bao giờ được ghi → `item.lastNotifiedEtaAt` luôn `undefined` → `etaWarn` trong `enrichEta` luôn `false` → nhãn `row-eta-warn` ("lệch > 15 phút") là UI không thể hiện được ở M0. `ACTION_LABEL` trong `format.ts` cũng chưa có `reminder-send`, nên khi worker nối vào, màn nhật ký hiện mã thô.
- Route xem trước chọn mốc bằng `milestoneFor` (noShow → `missed`; `ahead <= 2` → `soon`; còn lại → `registered`), không đọc `ReminderState`, không qua `decideReminder`. Hai bộ quy tắc khác nhau: `decideReminder` không bao giờ trả `registered`, còn `milestoneFor` không biết tới cap/quiet/`sentSoon`. Bản xem trước vì vậy có thể hiện một tin mà đường gửi thật sẽ không bao giờ gửi. Ở M0 (không gửi) lệch này vô hại, nhưng khi worker T5 nối vào thì phải gộp về một nguồn, nếu không bản xem trước sẽ nói sai về việc hệ thống thực sự làm.

### `cap`/`quiet` chặn trước mốc `missed`

Thứ tự kiểm trong `decideReminder` là `cap → quiet → missed → soon → delayed`, trong khi tài liệu mô tả ưu tiên mốc là `missed > soon > delayed`. Hai thứ tự này giao nhau ở chỗ bất lợi: một lượt đã nhận 4 tin (`registered` + `soon` + 2 × `delayed`) rồi mới no-show thì tin "đã tới lượt số N, mời Quý khách quay lại quầy" bị `cap` chặn và khách không bao giờ được gọi lại; no-show xảy ra trong 15 phút sau một tin `delayed` thì bị `quiet` chặn. `missed` là mốc duy nhất đòi khách hành động, nên nó nên vượt `quiet` và chiếm một suất riêng ngoài `maxPerVisit`. Chưa chặn ở M0 vì chưa có đường gửi, nhưng là quyết định chính sách cần chốt trước khi nối worker.

### `pnpm test` không chạm route mới

`services/bff/package.json` đặt `test: vitest run test/unit`, `test:integration` riêng. Trong `test/unit`, thay đổi duy nhất là `helpers.ts` thêm `arriveRemote`/`markNoShow`/`doctorP50`/`reminderContext` vào `FakeStore` để thỏa interface — không bài nào gọi chúng. Ở cổng `pnpm test` (cổng mặc định, không cần Medplum):

Đã phủ: logic miền thuần — `eta.test.ts`, `reminder.test.ts`, `queue.remote.test.ts`, `medplum-admin.test.ts`; mỗi biện pháp an toàn có bài đỏ-khi-gỡ ghi rõ trong chú thích.

Chưa phủ: `enrichEta` (hai lớp + `etaWarn`), `milestoneFor`, ép `priority='appointment'` (bất biến bảo mật đóng ở vòng review trước), 409 của `checkin`/`no-show`/`reminder-preview`, 403 của `no-show` với phụ tá, và nhánh `channel: null` khi bệnh nhân không có SĐT — nhánh này **không có bài nào ở bất kỳ tầng nào**, kể cả integration (mọi bệnh nhân trong `remote.test.ts` đều có `PHONE`) và e2e. `FakeStore` nay đã đủ để viết các bài này ở `test/unit` với chi phí thấp.

Ngoài ra, các bước e2e mới cho luồng từ xa chưa được chạy lại sau rebase; lần xanh 29/29 là trên mã trước rebase (mô tả PR ghi rõ).

### Dải nhãn bỏ "đặt lịch" khỏi "Chưa có"

`DemoBanner` ở cả hai chế độ đổi `Chưa có: thu tiền, đặt lịch` → `Chưa có: thu tiền`, trong khi `Scope.tsx` khối MISSING vẫn còn `khung giờ hẹn cứng`. Tính năng này làm "đăng ký từ xa" (cấp số), không làm "đặt lịch" (khung giờ hẹn), nên khoảng trống còn nguyên, chỉ có dải nhãn thôi không nói nữa. Tiêu chí M0-5 đòi dải nhãn khớp trang "Phạm vi", mà e2e chỉ khẳng định điều đó cho Zalo và nhắc giờ, nên lệch này không bị bắt. Hoặc giữ một mục lịch hẹn trong "Chưa có" của dải nhãn, hoặc thêm khẳng định e2e buộc mọi mục MISSING của trang Phạm vi có mặt (dạng rút gọn) trong dải nhãn.

### 429 của Medplum: thông điệp lỗi và khả năng mở rộng

Vòng thử lại xử lý đúng ca hiện tại: 6 tệp integration, hạn mức 5 lần đăng nhập/phút theo IP, một tệp chờ 61 giây rồi đi tiếp. Hai điểm cần sửa:

- Hết 3 lần gửi mà vẫn 429 thì lỗi ném ra là thông điệp chung: `Đăng nhập siêu quản trị thất bại (HTTP 429). Stack Medplum đã chạy chưa? Thông tin đăng nhập ... không khớp`. Người đọc log CI bị chỉ sang hướng cấu hình/stack trong khi nguyên nhân là hạn mức.
- Backoff cố định 61 giây, không jitter, không đọc `Retry-After`. Với 6 tệp thì chỉ một tệp chờ. Thêm tệp integration thứ 7–8 thì nhiều tệp cùng 429, cùng ngủ 61 giây, cùng thức một lúc và lại tranh một cửa sổ 5 suất — hết 3 lần gửi là lỗi cứng với thông điệp sai hướng ở trên. Jitter, hoặc tốt hơn là chia sẻ một lần đăng nhập siêu quản trị cho cả suite (globalSetup ghi token ra tệp tạm) để số lần đăng nhập không tăng theo số tệp. (likely)

### Thay đổi đi kèm trong cùng diff

Bản sửa CI cho 429 (4 tệp integration cộng timeout, `medplum-admin.ts`, một tệp test đơn vị mới) và 12 tệp ghi chú task trong `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/` (~1.660 dòng, khoảng một nửa số dòng của diff) đều được công bố trong mô tả PR.

Về `QUEUE_STATUS_LABEL` hai bản (`dto.ts` với `'Xong'/'Hủy'`, `queue/labels.ts` với `'Đã xong'/'Đã hủy'`): review logic vòng trước đã ghi nhận, không nhắc lại. Điểm bổ sung: lý do đặt `labels.ts` ("web không chạm runtime của package dùng chung") không đúng — `Queue.tsx` dòng 1 vẫn import `PRIORITY_LABEL, SPECIALTY_LABEL` là giá trị runtime từ `@phongmach/clinical`, `PatientDetail.tsx` và `Visit.tsx` cũng vậy. Bất biến được kiểm tra thật trong repo là "web không import `@medplum/*`" và nó vẫn đúng. Nên `labels.ts` tạo thêm bản `SPECIALTY_LABEL` thứ hai (RemoteRegister dùng bản web, Queue dùng bản package) mà không đạt được ranh giới mà chú thích của nó viện dẫn; `verification.md` mục 2 ghi "Queue.tsx nay import type-only" không khớp mã.

</details>

<details>
<summary>File map</summary>

- `packages/clinical/src/queue.ts` — `buildCheckIn` nhánh remote, `toQueueItem` đọc `origin`/`checkedInAt`/`noShowAt`, `sortQueue` 4 nhóm + khóa `recall`.
- `packages/clinical/src/eta.ts` — mới: `peopleAhead` (lọc chuyên khoa), `estimateEta` hai lớp, `DEFAULT_FALLBACK_SECONDS`.
- `packages/clinical/src/reminder.ts` — mới: mẫu tin, `pickChannel`, `decideReminder`, `plannableVisits`, đọc/ghi `ReminderState`.
- `packages/clinical/src/dto.ts` — `QueueStatus` thêm `planned-remote`, trường mới của `QueueItem`, `QUEUE_STATUS_LABEL` (chưa có người dùng).
- `packages/fhir-vn-model/src/identifiers.ts` — 8 extension URN mới (origin, checkedInAt, noShowAt, reminder*).
- `services/bff/src/routes/clinical.ts` — `enrichEta`, `milestoneFor`, ép `priority` cho remote, 3 route mới, nới `cancel`.
- `services/bff/src/medplum.ts` — `arriveRemote`, `markNoShow`, `doctorP50`, `reminderContext`, `cancelVisit` nhận `planned`.
- `services/bff/src/store.ts`, `src/audit.ts` — hợp đồng store mới, 5 `AuditAction` mới.
- `services/bff/scripts/medplum-admin.ts` — `adminClient` thử lại khi 429.
- `services/bff/test/integration/remote.test.ts` — mới, 10 ca trên Medplum thật; 5 tệp integration khác chỉ cộng timeout.
- `services/bff/test/unit/{helpers.ts, medplum-admin.test.ts}` — `FakeStore` thêm method; test đơn vị cho vòng thử lại 429.
- `packages/clinical/test/{eta,reminder,queue.remote}.test.ts` — mới, thời gian ảo, mutation-first.
- Web: `queue/{RemoteRegister,ReminderPreview}.tsx`, `queue/labels.ts` (mới), `components/{Queue,PatientDetail,Scope,DemoBanner}.tsx`, `api.ts`, `format.ts`, `e2e/visit.mjs`.
- Tài liệu: `README.md`, `docs/ke-hoach-trien-khai.md`, `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/` (12 tệp).

Diff đầy đủ: `git -C .worktrees/dat-lich-nhac-gio diff origin/main...feat/dat-lich-nhac-gio`

</details>
