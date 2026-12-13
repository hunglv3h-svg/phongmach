# Chẩn đoán hai lỗi chập chờn của bài diễn tập (PR #40, 13/12/2026)

> Bản chép từ thư mục kết quả `.worktrees/_runs/phongmach-outbox-resend-2026-12-12/flake2/` (không commit). Các đường dẫn tương đối (`logs/`, `shots-stab-a1/`, tệp `M*.txt`, `R*.txt`) là của thư mục đó.

Nhánh `fix/outbox-resend-slow`, head lúc bắt đầu `e46775d`. Hai lần chạy job e2e của run CI
[48977641011](https://github.com/hunglv3h-svg/phongmach/actions/runs/48977641011) đều đỏ ở `pnpm demo:rehearsal`
(`apps/clinic-web/e2e/demo-rehearsal.mjs`), mỗi lần một bước khác nhau. Cả hai lỗi nằm ở **bài kiểm tra**, không phải ở dữ liệu
hay mã của ứng dụng. Cả hai cũng có trên `main`: PR #40 chỉ đổi giờ ký của seed.

## Lỗi 1: bước 9, `demo-rehearsal.mjs:233` "đồng hồ phiên khám do máy chủ đo"

### Bước này muốn chứng minh gì

Nhịp 2 của kịch bản: bác sĩ khám, "Ký & In", màn kết quả hiện thời gian phiên khám. Số này **máy chủ đo** (từ lúc mở hồ sơ tới lúc
ký), không phải máy khách tự đếm. Bài cũ chỉ đòi `seconds >= 1`.

### Nguyên nhân (đã đo)

- Máy chủ tính `seconds = Math.round((giờ ký − giờ mở hồ sơ) / 1000)` (`packages/clinical/src/clientTime.ts:45`). Phiên ngắn hơn
  0,5 giây thì ra **0**.
- Bài diễn tập bấm rất nhanh. Nhật ký BFF của lần 2 (`logs/stab-run-48977641011-a2-job-150644162809.log`):
  `POST /open` vào lúc 13:13:52.330 (trả 200 lúc .384), `POST /complete` vào lúc 13:13:52.827. Phiên khám khoảng 0,45–0,5 giây,
  nên máy chủ ghi 0 giây và bài đỏ.
- Lần 1 cùng run: mở 13:09:20.501, ký 13:09:21.146, khoảng 0,6–0,75 giây, làm tròn ra 1, nên bài xanh.
- Lỗi này đã gặp trên `main` (run 48819659662) và ở lần 5 của PR nháp (run 48958185245), xem `../stability-fix.md`.

Ứng dụng làm đúng: phiên dưới 0,5 giây thì 0 giây là con số đúng. Bài kiểm tra giả định sai rằng bác sĩ (ở đây là Playwright)
luôn mất ít nhất nửa giây.

### Cách sửa (chỉ sửa bài kiểm tra)

1. Trước khi bấm "Ký & In", chờ **đồng hồ trên màn khám** qua 0:01 (`eventually(timerSeconds() >= 1)`). Đồng hồ này đếm từ
   `calledAt`, chính là giờ máy chủ ghi lúc mở hồ sơ (`packages/clinical/src/queue.ts:73,94`; `Visit.tsx:185`). Trình duyệt và
   BFF chạy trên cùng một máy, nên khi đồng hồ hiện 0:01 thì phiên khám theo giờ máy chủ đã dài ≥ 1 giây. Như vậy `>= 1` luôn
   đúng khi ứng dụng đúng. Đây là chờ một điều kiện quan sát được, không phải ngủ một khoảng cố định. Thời gian chờ thêm nhiều
   nhất khoảng 1 giây.
2. Thêm khẳng định: số giây trên màn hình **bằng** `visit.visitSeconds` trong kết quả `POST /complete` của máy chủ. Bài cũ không
   kiểm chỗ này.
3. Thêm cận trên: số giây máy chủ đo không lớn hơn thời gian từ lúc bài bấm "Gọi vào khám" tới lúc ký (`examStart`).

Bài mới chặt hơn bài cũ. Bài cũ không phát hiện được đồng hồ đứng yên: khẳng định ở bước 6 chỉ là regex `\d+:\d\d`, và "0:00"
cũng khớp. Bài cũ cũng không phát hiện được màn hình hiện một con số khác với số máy chủ đo.

## Lỗi 2: bước 15, `demo-rehearsal.mjs:299`, hàng chờ có hai dòng "Nguyễn Văn An" đang chờ

### Kết luận: (a), màn hàng chờ vẽ từ dữ liệu cũ trên máy trong một khoảng ngắn. Không phải lỗi dữ liệu.

### Bằng chứng

1. **Ảnh lúc hỏng** (`shots-stab-a1/demo-FAILED.png`, artifact 16617469558, chụp ngay sau lỗi): "Đang chờ (1)" chỉ có **009**
   Nguyễn Văn An. Số **007** Nguyễn Văn An nằm ở "Đã xong hoặc hủy", nhãn "Đã xong". Dữ liệu máy chủ đúng: 007 đã khám xong.
2. **Nhật ký BFF của bài diễn tập** (đuôi 100 dòng trong log CI lần 1):
   - 13:09:20.364–.390: `GET /api/queue` khi bác sĩ đăng nhập. Đây là **lần tải hàng chờ cuối cùng có kết quả lưu được** trước
     bước 15, và lúc đó 007 còn "chờ". Ảnh chụp hàng chờ trên máy (`snapshots` trong IndexedDB) giữ đúng bản này.
   - 13:09:20.501 mở 007, 13:09:21.146 → .322 ký 007 (201).
   - Bước 11 (khoảng 13:09:23.4) quay lại hàng chờ: **không có** `GET /api/queue` nào. `refreshQueue` dùng lại lần tải lúc
     13:09:20.36 vì hai lần cách nhau dưới 4 giây (`REFRESH_GAP_MS`, `apps/clinic-web/src/local/client.ts:65,246`).
   - 13:09:26.558: `GET /api/queue` (bước 13 quay lại hàng chờ) chỉ có dòng "incoming request", **không có** dòng "request
     completed". Bài bấm sang tab "Liên thông" ngay, màn hàng chờ đóng và hủy yêu cầu (AbortSignal). Ảnh chụp không được cập nhật.
   - 13:09:29.344 → .367: `POST /api/queue` cấp số 009 (201). 13:09:29.442 → .462: `GET /api/queue` mới.
   - 13:09:29.523: Playwright báo "strict mode violation", 2 dòng `data-status="waiting"`, `data-pending="false"`: 007 và 009.
3. **Cơ chế** (`apps/clinic-web/src/components/Queue.tsx:31–43`, `local/cache.ts:109–170`): khi màn hàng chờ vừa mở và
   `GET /api/queue` chưa về, màn vẽ từ **ảnh chụp trên máy** gộp với các thao tác trên máy (`mergeQueue`). Mục cấp số đã xong
   có kết quả của máy chủ, nên dòng 009 hiện ngay (theo thiết kế, bài "đã đồng bộ nhưng ảnh chụp hàng chờ chưa tải lại" trong
   `cache.test.ts`). Mục "mở hồ sơ" và "ký" của 007 đã kết thúc nên `mergeQueue` không áp lại, và 007 giữ trạng thái "chờ" của
   ảnh chụp cũ. Khi `GET /api/queue` về (khoảng 13:09:29.46 cộng thời gian vẽ), màn vẽ lại đúng: chỉ còn 009. Playwright kiểm
   đúng vào khoảng vài chục mili giây ở giữa.
4. **Tái hiện bằng unit** (`repro-mergeQueue-stale.test.ts.txt`, chạy tạm trong `apps/clinic-web/src/local/`, đã gỡ, không
   commit; kết quả ở `repro-mergeQueue-stale.txt`): ảnh chụp lúc 13:09:20 (007 chờ, 008 chờ) cộng các mục đã xong (mở/ký 007,
   008; cấp số 009) cho đúng **hai** dòng chờ của An `[7, false], [9, false]`. Ảnh chụp mới (007 xong) cho đúng một dòng `[9]`.
5. **Tái hiện bằng e2e, tất định** (`M15-old-with-delay.txt`, ảnh `M15-old-with-delay-FAILED.png`): cho `GET /api/queue` về
   chậm 6 giây từ sau bước 10 tới hết bước 15 (chèn `page.route` tạm thời, không commit). Bài **cũ** đỏ ở bước 15 với **đúng**
   thông báo của CI: strict mode violation, 2 dòng, `data-number="7"` và `data-number="9"`.

### Các giả thuyết (b) đã loại

| Giả thuyết | Kết luận | Căn cứ |
|---|---|---|
| Ký xong không đóng Encounter hàng chờ | Loại | Ảnh lúc hỏng và lần `GET /api/queue` 13:09:29.462 cho 007 "Đã xong". `POST /complete` trả 201. |
| `sortQueue` / `arriveRemote` / no-show của PR #35 đổi trạng thái | Loại | 007 không phải lượt từ xa. Dòng 007 không có nhãn "Chưa có mặt" hay "Đăng ký từ xa". Không có `POST /checkin` hay `/no-show` trong nhật ký. `sortQueue` chỉ xếp thứ tự, không đổi `status`. |
| Medplum tìm kiếm chậm sau khi ghi (read-after-write) | Loại | Lần `GET /api/queue` đầu tiên sau khi ký (13:09:29.442, tức 8 giây sau) đã thấy 007 xong. Không có lần GET nào trả 007 "chờ" sau khi ký. |
| Bài diễn tập cấp số trùng | Loại | 007 cấp ở bước 2 (13:09:19.095), 009 cấp ở bước 15 (13:09:29.344): hai lần bấm có chủ ý, đúng kịch bản. |

### Cách sửa (chỉ sửa bài kiểm tra)

Không thêm giờ ngủ, không nới thời gian chờ. Bài mới chờ đúng điều kiện:

1. Chờ dòng chờ của An có `data-number` bằng **số vừa cấp** (`anNumber2`).
2. Chờ tới khi "Đang chờ" chỉ còn **đúng một** dòng của An (`eventually(count === 1)`). Điều kiện này chỉ đạt khi màn đã vẽ từ
   `GET /api/queue` mới, và khi 007 thật sự đã xong trên máy chủ.

Bài mới chặt hơn bài cũ. Bài cũ chỉ ngầm đòi "một dòng" qua strict mode của Playwright, và nó gặp trạng thái tạm hay trạng thái
cuối là tùy may rủi. Bài mới đòi rõ: số mới có mặt, và lượt đã khám không quay lại hàng chờ. Nếu 007 thật sự còn "chờ" trên máy chủ
(lỗi (b)), `eventually` hết 30 giây và bài đỏ.

## Phép thử đột biến (chạy `pnpm demo:rehearsal` trên Medplum cục bộ :8103)

| Tệp | Thay đổi tạm | Kỳ vọng | Kết quả |
|---|---|---|---|
| `R1-fix-green.txt` | không (bản sửa) | xanh | 25/25. Bước 9: 1 giây. Bước 15: 983 ms. |
| `M15-new-with-delay.txt` | bản sửa + `GET /api/queue` chậm 6 giây | xanh | 25/25. Bước 15 mất 6844 ms: chờ đúng lúc dữ liệu mới về. |
| `M15-old-with-delay.txt` | dòng cũ ở bước 15 + `GET /api/queue` chậm 6 giây | đỏ | **Đỏ ở bước 15**, strict mode, 2 dòng 007 và 009 (giống CI). |
| `M9-revert.txt` | bỏ bước chờ đồng hồ, chỉ giữ `seconds >= 1` (bài cũ) | không tất định | Xanh trên máy này (máy chủ đo 2 giây). Máy cục bộ chậm hơn CI. Lần đỏ thật của bài cũ ở CI: run 48977641011 lần 2, run 48819659662, run 48958185245 lần 5. |
| `M9-timer-frozen.txt` | ứng dụng: đồng hồ màn khám đứng ở 0:00 (`Visit.tsx`) | đỏ | **Đỏ ở bước 9**: "hết thời gian chờ: đồng hồ phiên khám trên màn khám phải chạy qua 0:01". Bước 6 cũ vẫn xanh với đồng hồ đứng yên. |
| `M9-display-wrong.txt` | ứng dụng: màn kết quả hiện `visitSeconds + 1` (`SignResult.tsx`) | đỏ | **Đỏ ở bước 9**: "số giây trên màn hình là số máy chủ đo", actual 2, expected 1. |
| `R2-fix-green-final.txt` | không (đã khôi phục mọi thay đổi tạm, build lại) | xanh | 25/25. |

Lỗi 1 phụ thuộc giờ chạy nên không có cách làm bài cũ đỏ tất định trên máy này. Muốn đỏ thì phiên khám phải dưới 0,5 giây, mà
bài không thể bấm nhanh hơn chính nó. Bằng chứng "đỏ khi bỏ bản sửa" của lỗi 1 vì vậy là số đo từ CI ở trên. Các phép đột biến
M9-timer và M9-display cho thấy hai khẳng định mới thật sự bắt được lỗi.

## Không sửa ở đây (ghi lại để quyết định sau)

- **Màn hàng chờ có thể hiện dữ liệu cũ tới khoảng 5 giây.** Ở bước 11, bác sĩ vừa ký 007 rồi quay lại hàng chờ. `refreshQueue`
  dùng lại lần tải trước khi ký (khoảng cách dưới 4 giây), nên màn vẫn hiện 007 "Đang chờ", kèm nút "Gọi vào khám", tới lần tải
  5 giây sau. Người dùng thấy được chỗ này. Sửa nó là đổi hành vi giao diện, cần anh/chị quyết định. Hai hướng có thể làm: bỏ lần
  tải dùng chung sau mỗi thao tác ghi đã xong, hoặc cho `mergeQueue` áp các mục "ký" đã được máy chủ nhận lên ảnh chụp cũ.
- **Bước 11 của bài diễn tập kiểm yếu.** `filter({ hasText: 'Đã xong' }).first()` khớp cả lượt "đã xong" có sẵn của seed (cũng tên
  Nguyễn Văn An), nên bước này không chứng minh được 007 đã xong. Bài mới ở bước 15 đã kiểm điều này. Làm bước 11 chặt hơn sẽ phải
  chờ tới 5 giây vì vấn đề ở mục trên.
- **Lỗi chập chờn khác có thể làm hỏng chuỗi 10 lần xanh**: `e2e:conflict` bước 13 "OFF-8: 401 lúc ký phải in từ máy…"
  (`offline-conflict.mjs:340`) đã đỏ ở run 48956374725, 48816506727 và PR nháp 48958185245 lần 4. Lỗi này thuộc phạm vi PR #34
  và không sửa ở đây.
