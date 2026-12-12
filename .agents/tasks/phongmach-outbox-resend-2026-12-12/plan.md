# Kế hoạch sửa: đơn của seed bị ký ở tương lai làm "Đơn chưa gửi được" không trống quanh 0 giờ VN

Đọc `diagnosis.md` (cùng thư mục) trước. Nguyên nhân: `seed-demo.ts` ký lượt "đã xong hôm nay" lúc `at + seconds`, và giờ đó có
thể muộn hơn giờ thật khi seed chạy trong khoảng 00:00 – khoảng 00:06 giờ VN. Task gửi cổng của đơn đó chưa đến hạn, nên
`pending-empty` phải chờ 40 – hơn 60 giây.

**Worktree (đường dẫn tuyệt đối, bắt buộc):** `d:/My Documents D/UNIGIS/PM/phongmach/.worktrees/fix-outbox-resend`, nhánh
`fix/outbox-resend-slow`. Đường dẫn tương đối sẽ rơi vào workspace cha `d:/My Documents D/UNIGIS/PM/phongmach`, nên luôn đặt
`cwd` là worktree. Thư mục kết quả: `d:/My Documents D/UNIGIS/PM/phongmach/.worktrees/_runs/phongmach-outbox-resend-2026-12-12`
(gọi tắt là RUN).

Lệnh của dự án (từ `package.json` gốc và `services/bff/package.json`): `pnpm typecheck`, `pnpm test`,
`pnpm --filter @phongmach/bff typecheck`, `pnpm --filter @phongmach/bff test` (vitest `test/unit`). Máy là Windows, dùng pwsh.
Không chạy e2e trong vòng này. Không push: bước `merge-fix` sau sẽ lo việc đó.

## Quyết định thiết kế

- **Sửa seed, không sửa bài e2e hay vòng gửi.** Mã gửi lại của BFF chạy đúng: đơn của bài thử được gửi lại trong vài giây (ảnh CI
  lần 8). Bài thử đòi danh sách trống, và đòi như vậy là đúng: dữ liệu demo hợp lệ không được có đơn ký ở tương lai. Vì vậy
  không nới `timeout`, không đổi `pending-empty`.
- **Quy tắc thời gian cho lượt "đã xong hôm nay":** giờ ký phải ≤ `now` của seed, và giờ đến phải nằm trong ngày VN của `now`
  (để `listQueue(vnDay(now))` vẫn thấy lượt đó; nhịp 1 của bài diễn tập đòi "2 xong"). Cách tính:
  - Trường hợp thường: giữ nguyên `at = kẹp(now − minutesAgo, sàn 00:05, trần now)` và `seconds` như khai báo. Ngoài khoảng nửa
    đêm thì dữ liệu không đổi.
  - Nếu `at + seconds > now`: `seconds' = min(seconds, floor((now − 00:00 VN của hôm nay) / 1000))` và `at = now − seconds'`.
    Khi đó giờ ký đúng bằng `now`, giờ đến ≥ 00:00 cùng ngày. Phiên khám chỉ ngắn lại khi seed chạy trong vài phút đầu ngày,
    và ở đó không có cách nào khác giữ được cả hai điều kiện.
  - Đã cân nhắc phương án dời giờ đến sang hôm trước, nhưng như vậy hàng chờ hôm nay mất lượt "xong" và nhịp 1 của bài diễn
    tập đỏ. Đã cân nhắc phương án cho Task một `nextAttempt` riêng, nhưng như vậy phải đổi `planCompletion` của sản phẩm chỉ vì
    dữ liệu demo. Cả hai đều bị loại.
- **Hàm thuần ở tệp riêng** `services/bff/scripts/seed-today.ts`. Lý do: `seed-demo.ts` gọi `main()` ngay khi được nạp
  (dòng 1843), nên bài unit không import nó được. Tiền lệ: các bài unit đang import `scripts/medplum-admin.js` và `scripts/tenant.js`.
- **Hàng rào lúc chạy** trong `runFullVisit`: nếu giờ ký `v.at + v.seconds` muộn hơn `Date.now()` thì ném lỗi tiếng Việt trước khi
  ghi. Như vậy một lỗi tương tự sau này sẽ làm seed đỏ ngay, thay vì âm thầm sinh ra đơn ký ở tương lai.

## Các bước

- [ ] 1. Tạo hàm thuần tính giờ cho "sân khấu hôm nay".
      Tạo `services/bff/scripts/seed-today.ts`, import `vnDay` từ `@phongmach/clinical`, export:
      - `vnDayStart(now: Date): number`, trả mốc ms của `${vnDay(now)}T00:00:00+07:00`.
      - `todayArrival(now: Date, minutesAgo: number): Date`, đúng hành vi cũ:
        `new Date(Math.min(Math.max(now − minutesAgo·60 000, Date.parse(`${day}T00:05:00+07:00`)), now))`.
      - `todayDoneTimes(now: Date, minutesAgo: number, seconds: number): { at: Date; seconds: number }`, theo quy tắc ở phần
        "Quyết định thiết kế". Giữ `seconds` là số nguyên ≥ 0. Kết quả luôn thỏa `at + seconds·1000 ≤ now` và `at ≥ vnDayStart(now)`.
      Viết chú thích tiếng Việt (theo giọng các chú thích sẵn có trong `seed-demo.ts`): nêu lý do (Task gửi cổng lấy `nextAttempt`
      = giờ ký; ký ở tương lai thì "Đơn chưa gửi được" không trống, xem RUN/diagnosis.md) và nêu bất biến.
      Tệp: `services/bff/scripts/seed-today.ts`
      Kiểm: `pnpm --filter @phongmach/bff typecheck` xanh.

- [ ] 2. Viết bài unit cho hàm ở bước 1 (cần bước 1).
      Tạo `services/bff/test/unit/seed-today.test.ts` theo kiểu vitest của `test/unit/medplum-admin.test.ts`. Tên bài và chú
      thích viết tiếng Việt. Mốc giờ viết dạng ISO có `+07:00`. Các ca:
      a. **Lần 9 của CI**: `now = 2026-12-12T00:05:08+07:00`, `(40, 110)`. Giờ ký ≤ now, `vnDay(at) === '2026-12-12'`, `seconds === 110`,
         và `at = now − 110 s` (00:03:18). Mã cũ cho giờ ký 00:06:50.
      b. **Lần 8 của CI**: `now = 2026-12-12T00:00:32+07:00`, `(40, 110)`. Giờ ký ≤ now, `vnDay(at) === '2026-12-12'`, `seconds === 32`.
      c. **Ngày thường không đổi**: `now = 2026-12-12T10:00:00+07:00`, `(40, 110)` → `at = 09:20:00+07:00`, `seconds = 110`. `(55, 57)` cũng vậy.
      d. **Quét quanh nửa đêm**: mỗi giây từ `2026-12-11T23:58:00+07:00` tới `2026-12-12T00:15:00+07:00`, với các cặp
         `(minutesAgo, seconds)` của bốn lượt "đã xong" trong seed: `(55, 57)`, `(40, 110)` (Nội, `seed-demo.ts:873/881`),
         `(50, 52)`, `(35, 88)` (Nhi, `seed-demo.ts:1070/1078`), thêm `(1, 600)` làm ca biên. Khẳng định ba điều:
         `at + seconds·1000 ≤ now`, `vnDay(at) === vnDay(now)`, và nếu `todayArrival + seconds ≤ now` thì kết quả trùng
         `{ at: todayArrival, seconds }` (không đổi dữ liệu khi không cần).
      e. **`todayArrival` giữ hành vi cũ**: 00:30 VN với 55 phút → 00:05:00; 00:02 VN → bằng now; 10:00 VN với 40 phút → 09:20.
      f. **Biên đúng 0 giờ**: `now = 2026-12-12T00:00:00.000+07:00` → `seconds === 0`, `at === now`.
      Tệp: `services/bff/test/unit/seed-today.test.ts`
      Kiểm: `pnpm --filter @phongmach/bff exec vitest run test/unit/seed-today.test.ts`, mọi ca xanh.

- [ ] 3. Dùng hàm mới trong seed và thêm hàng rào lúc chạy (cần bước 1).
      Trong `services/bff/scripts/seed-demo.ts`:
      - Import `todayArrival`, `todayDoneTimes` từ `./seed-today.js`.
      - Trong `seedClinical` (khoảng dòng 1734–1786): lượt `done` lấy `const { at, seconds } = todayDoneTimes(now, t.minutesAgo, t.exam.seconds ?? 75)`
        và truyền `at`, `seconds` vào `runFullVisit`. Lượt `waiting`/`in-exam` lấy `at = todayArrival(now, t.minutesAgo)`.
        Giữ hàm `clamp` cục bộ cho `openedAt` của lượt `in-exam` (hành vi không đổi), hoặc đưa nó vào `seed-today.ts` nếu chỉ
        còn chỗ đó dùng. Xóa biến `floor` nếu không còn chỗ nào dùng.
      - Sửa chú thích "Kẹp HAI ĐẦU" cho khớp: thêm câu nói giờ KÝ cũng bị kẹp ≤ now (trỏ tới `seed-today.ts`).
      - Trong `runFullVisit` (dòng 1521), trước lệnh ghi đầu tiên: tính `signedAt = v.at.getTime() + v.seconds * 1000`.
        Nếu `signedAt > Date.now()` thì ném `Error(`${v.what}: giờ ký ${new Date(signedAt).toISOString()} ở tương lai — Task gửi cổng sẽ chưa đến hạn và "Đơn chưa gửi được" không trống`)`.
      Tệp: `services/bff/scripts/seed-demo.ts`
      Kiểm: `pnpm --filter @phongmach/bff typecheck` xanh. Chạy bộ kiểm kịch bản không nối Medplum:
      `$env:SEED_DRY_RUN='1'; pnpm --filter @phongmach/bff seed; Remove-Item Env:SEED_DRY_RUN`. Lệnh in hai dòng thống kê
      và "SEED_DRY_RUN=1: chỉ chạy bộ kiểm tra kịch bản…", mã thoát 0.

- [ ] 4. Phép thử đột biến cho bài unit (cần bước 2 và 3). Ghi kết quả vào RUN.
      - **M1, trả lại hành vi cũ**: tạm cho thân `todayDoneTimes` trả `{ at: todayArrival(now, minutesAgo), seconds }`. Chạy
        `pnpm --filter @phongmach/bff exec vitest run test/unit/seed-today.test.ts 2>&1 | Tee-Object "<RUN>/mutation-M1-hanh-vi-cu.txt"`.
        Kỳ vọng **đỏ** ở ca (a), (b), (d) (và (f)). Riêng ca (a), thông báo lỗi phải cho thấy giờ ký 00:06:50 > 00:05:08.
      - **M2, bỏ sàn 00:00**: tạm cho `at = now − seconds` (không kẹp về 00:00, không rút `seconds`). Ghi vào
        `<RUN>/mutation-M2-bo-san-0-gio.txt`. Kỳ vọng **đỏ** ở ca (b), (d) (`vnDay(at)` là ngày hôm trước) và (f).
      - Khôi phục mã đúng bằng công cụ sửa tệp. Kiểm `git -C "<worktree>" diff -- services/bff/scripts/seed-today.ts` chỉ còn
        thay đổi dự định. Chạy lại bài, ghi `<RUN>/mutation-green-restored.txt`, kỳ vọng **xanh** hết.
      Nếu M1 hoặc M2 không làm bài đỏ thì bài unit chưa đủ chặt: thêm khẳng định ở bước 2 rồi làm lại bước này.
      Tệp: chỉ tệp kết quả trong RUN (mã nguồn phải về đúng trạng thái sau bước 3).
      Kiểm: ba tệp kết quả có trong RUN. M1 và M2 đỏ, tệp khôi phục xanh.

- [ ] 5. Kiểm toàn kho và lưu bằng chứng (cần bước 1–4).
      Chạy ở gốc worktree: `pnpm typecheck 2>&1 | Tee-Object "<RUN>/typecheck.txt"` và `pnpm test 2>&1 | Tee-Object "<RUN>/test.txt"`.
      Cả hai đều phải xanh. Số bài unit của `@phongmach/bff` phải tăng đúng bằng số bài mới, không bài cũ nào đỏ.
      Kiểm: hai lệnh thoát 0.

- [ ] 6. Lưu tài liệu theo quy ước `.agents/tasks/` rồi commit cục bộ (cần bước 5).
      Chép `RUN/diagnosis.md` và `RUN/plan.md` vào `.agents/tasks/phongmach-outbox-resend-2026-12-12/` trong worktree, theo kiểu các
      thư mục `phongmach-*` sẵn có. Không chép ảnh, zip hay nhật ký. Commit các tệp bằng tên
      (`git add services/bff/scripts/seed-today.ts services/bff/scripts/seed-demo.ts services/bff/test/unit/seed-today.test.ts .agents/tasks/phongmach-outbox-resend-2026-12-12`),
      thông điệp tiếng Việt, ví dụ:
      `fix(seed): lượt "đã xong hôm nay" không được ký ở tương lai (quanh 0 giờ VN đơn của seed chặn "Đơn chưa gửi được" 40–60 s)`.
      Thân commit nêu nguyên nhân, quy tắc mới, bài unit và phép thử đột biến. Không push, không amend commit rỗng `589d535`.
      Không sửa `trang-thai-chuc-nang.md`: bản sửa không đổi trạng thái chức năng nào. Hook chỉ khớp tệp trong `src/`.
      Kiểm: `git -C "<worktree>" status` sạch, `git log -1 --stat` chỉ có các tệp trên.

## Ngoài vòng này (cho các bước sau của workflow)

- **Kiểm ở CI đúng giờ nguy hiểm** (bước `stability-fix`): cho một lần chạy job e2e trên PR #40 bắt đầu sao cho seed chính rơi vào
  00:00–00:05 giờ VN (job bắt đầu khoảng 16:58–17:03 UTC). Kỳ vọng `e2e:visit` bước 18 → 19 ≈ 2,5 s và nhịp 14 của bài diễn tập
  xanh. Trên `main` chưa sửa, cùng giờ đó, kỳ vọng chậm khoảng 40 s hoặc đỏ. Đây là phép thử đột biến ở mức e2e. Nó phụ thuộc giờ
  chạy nên chỉ làm khi có khung giờ phù hợp. Bài unit ở bước 2 và 4 đã là phép thử tất định.
- **Cần kiểm chứng riêng, không sửa ở đây**: Task kẹt `in-progress` chờ hết hạn nhận 60 giây khi `complete()`/`fail()` ghi lỗi.
  Cửa sổ `dueSends` 60 Task khi dữ liệu lớn. Bảng nhật ký 50 dòng bị các dòng `prescription-read` (mỗi 2 giây) lấp đầy khi một
  bước chờ lâu. Cả ba không gây ra hai lần chậm đã đo. Muốn biết chắc thì cần nhật ký `claim`/`fail` của vòng gửi.
