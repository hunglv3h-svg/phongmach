# Kiểm chứng bản sửa: lượt "đã xong hôm nay" của seed không được ký ở tương lai (12/12/2026)

Worktree `.worktrees/fix-outbox-resend` (tính từ gốc kho), nhánh `fix/outbox-resend-slow`, gốc là `main` `bac09f9`
(+ commit rỗng `589d535`). Máy Windows, pwsh, Node v22.23.2, pnpm 12.8.1. Mọi lệnh chạy ở gốc worktree. Không chạy e2e trong vòng này.
Nhật ký đầy đủ của từng lệnh nằm trong thư mục RUN (`.worktrees/_runs/phongmach-outbox-resend-2026-12-12/`, tính từ gốc kho).
RUN chỉ có ở máy cục bộ, nằm ngoài git: các tệp `*.txt` nêu dưới đây không có trong kho.

## 1. Thay đổi

| Tệp | Nội dung |
|---|---|
| `services/bff/scripts/seed-today.ts` (mới) | Hàm thuần `vnDayStart`, `todayArrival` (đúng phép kẹp cũ: sàn 00:05 VN, trần `now`), `todayDoneTimes`. `todayDoneTimes` trả `{ at, seconds }` với `at + seconds ≤ now` và `at ≥ 00:00 VN hôm nay`. Ngoài vài phút đầu ngày thì trả đúng giá trị cũ. |
| `services/bff/scripts/seed-demo.ts` | Lượt `done` của "sân khấu hôm nay" dùng `todayDoneTimes`, lượt `waiting`/`in-exam` dùng `todayArrival`. Bỏ biến `floor` (không còn dùng). Giữ `clamp` cục bộ cho `openedAt` của lượt `in-exam`. Sửa chú thích "Kẹp HAI ĐẦU". Thêm hàng rào ở đầu `runFullVisit`: giờ ký muộn hơn `Date.now()` thì ném lỗi tiếng Việt trước khi ghi. |
| `services/bff/test/unit/seed-today.test.ts` (mới) | 7 bài: lần 9 CI (00:05:08), lần 8 CI (00:00:32), ngày thường không đổi, quét từng giây 23:58 → 00:15 với 5 cặp `(minutesAgo, seconds)`, đúng 0 giờ, `todayArrival` giữ hành vi cũ, `vnDayStart`. |

Không đổi mã sản phẩm (BFF `src/`, `packages/`, giao diện), không đổi bài e2e, không đổi thời gian chờ hay khẳng định `pending-empty`.

## 2. Lệnh đã chạy và kết quả

| Lệnh | Kết quả | Nhật ký |
|---|---|---|
| `pnpm --filter @phongmach/bff typecheck` | xanh, mã thoát 0 | (trên màn hình) |
| `pnpm --filter @phongmach/bff exec vitest run test/unit/seed-today.test.ts` | 7/7 xanh | `mutation-green-restored.txt` |
| `$env:SEED_DRY_RUN='1'; pnpm --filter @phongmach/bff seed; Remove-Item Env:SEED_DRY_RUN` | mã thoát 0. In "noi-tong-quat: 15 bệnh nhân kịch bản, 35 lượt khám cũ, 6 lượt hôm nay, 11 dị ứng, 12 tiền sử", "nhi: 11 bệnh nhân kịch bản, 23 lượt khám cũ, 6 lượt hôm nay, 7 dị ứng, 8 tiền sử", "SEED_DRY_RUN=1: chỉ chạy bộ kiểm tra kịch bản, không nối Medplum." | `seed-dry-run.txt` |
| `pnpm typecheck` | xanh, mã thoát 0 (mọi gói) | `typecheck.txt` |
| `pnpm test` | xanh, mã thoát 0 | `test.txt` |

Số bài của `pnpm test`: `node --test` 7/7; fhir-vn-model 54; catalogs 16; rules 28; clinical 144; print 4; trial 13; clinic-web 250;
**bff 210** (17 tệp). Tất cả xanh.

Số bài của `@phongmach/bff` tăng đúng bằng số bài mới: chạy
`pnpm --filter @phongmach/bff exec vitest run test/unit --exclude test/unit/seed-today.test.ts` cho 16 tệp, 203 bài, xanh.
Cộng 7 bài mới là 210. Không bài cũ nào đỏ.

## 3. Phép thử đột biến

Mỗi tệp kết quả mở đầu bằng `git diff` của đột biến, sau đó là toàn bộ đầu ra vitest.
Lệnh: `pnpm --filter @phongmach/bff exec vitest run test/unit/seed-today.test.ts`.

**M1, trả lại hành vi cũ** (`todayDoneTimes` trả `{ at: todayArrival(now, minutesAgo), seconds }`): **đỏ 4/7**
(`mutation-M1-hanh-vi-cu.txt`).

- Lần 9 CI: `expected '2026-12-11T17:06:50.000Z' to be '2026-12-11T17:05:08.000Z'`. Tức giờ ký 00:06:50 VN, muộn hơn giờ seed 00:05:08 VN.
  Đúng con số trong ảnh chụp CI lần 9.
- Lần 8 CI: giờ ký 1797008542000 (00:02:22 VN) > now 1797008432000 (00:00:32 VN). Đúng giờ "ký lúc 17:02:22" của ảnh CI lần 8.
- Quét quanh nửa đêm: đỏ (ca đầu tiên gặp là cặp biên `(1, 600)`; hai bài trên đã cho thấy các cặp thật của seed đỏ).
- Đúng 0 giờ: `expected 110 to be +0`.
- Ba bài còn lại xanh như mong đợi: ngày thường không đổi, `todayArrival`, `vnDayStart`.

**M2, bỏ sàn 00:00** (khi giờ ký ở tương lai thì `at = now − seconds`, không rút `seconds`): **đỏ 3/7** (`mutation-M2-bo-san-0-gio.txt`).

- Lần 8 CI: `vnDay(at)` là `2026-12-11`, phải là `2026-12-12` (giờ đến rơi sang hôm trước, hàng chờ hôm nay mất lượt "xong").
- Quét quanh nửa đêm: `2026-12-11T17:00:00.000Z (55, 57): giờ đến 2026-12-11T16:59:03.000Z sang ngày khác`.
- Đúng 0 giờ: `expected 110 to be +0`.
- Lần 9 CI xanh dưới M2. Đúng như dự kiến: ở 00:05:08 còn đủ 308 giây trong ngày, nên `now − 110 s` vẫn cùng ngày.

**Khôi phục**: gỡ đột biến bằng công cụ sửa tệp. `Select-String "ĐỘT BIẾN"` trên `seed-today.ts` không còn dòng nào. Chạy lại: **xanh 7/7**
(`mutation-green-restored.txt`). Sau đó chạy `pnpm typecheck` và `pnpm test` toàn kho ở mục 2.

## 4. Chưa kiểm ở vòng này

- Hàng rào trong `runFullVisit` không có bài unit riêng, vì `seed-demo.ts` gọi `main()` khi được nạp. Nó chỉ chạy khi seed nối Medplum thật.
  Với bản sửa, `todayDoneTimes` bảo đảm giờ ký ≤ `now` ≤ `Date.now()`, nên hàng rào không bao giờ kích hoạt ở đường hiện có.
  Lượt khám cũ có giờ ký ở các ngày trước, cũng không kích hoạt.
- Kiểm ở mức e2e đúng khung giờ nguy hiểm (seed chạy 00:00–00:05 giờ VN, tức job bắt đầu khoảng 16:58–17:03 UTC) để lại cho bước sau.

## 5. Vòng sửa theo review (hai lỗi nhỏ, mức Low)

Review của PR #40 nêu hai điểm, cả hai chỉ là tài liệu và chú thích. Không đổi logic.

| Điểm review | Đã sửa |
|---|---|
| Tài liệu task trỏ tới tệp chỉ có ở máy cục bộ, và có đường dẫn tuyệt đối của máy cá nhân | `diagnosis.md`, `confirm-on-main.md`: ghi rõ ảnh, nhật ký, script và kết quả đo chỉ có ở thư mục chạy cục bộ `.worktrees/_runs/...`, ngoài git. Ảnh chụp trỏ tới artifact CI và lệnh `gh run download` để tải lại. `diagnosis.md` ghi thêm số dòng mã là của `bac09f9`. `plan.md`, `verification.md`: đổi đường dẫn tuyệt đối thành đường dẫn tính từ gốc kho. |
| Số dòng trong chú thích bài unit đã lệch | `seed-today.test.ts`: chú thích gọi theo tên ("bốn lượt `state: 'done'` trong `today` của phòng Nội và phòng Nhi") thay vì số dòng. |

`services/bff/scripts/seed-today.ts` và `seed-demo.ts` không đổi ở vòng này (`git diff` không có hai tệp này). Vì vậy bằng chứng đột biến
ở mục 3 vẫn áp dụng nguyên vẹn: bài unit và mã được kiểm vẫn y như lúc chạy đột biến.

Lệnh đã chạy lại ở gốc worktree sau khi sửa:

| Lệnh | Kết quả | Nhật ký |
|---|---|---|
| `pnpm typecheck` | xanh, mã thoát 0 (mọi gói) | `typecheck-v2.txt` |
| `pnpm test` | xanh, mã thoát 0 | `test-v2.txt` |

Số bài giống hệt vòng trước: `node --test` 7/7; fhir-vn-model 54; catalogs 16; rules 28; clinical 144; print 4; trial 13;
clinic-web 250; **bff 210** (17 tệp). Tất cả xanh.

Đã soát: không còn chuỗi `My Documents` hay đường dẫn ổ đĩa trong `.agents/tasks/phongmach-outbox-resend-2026-12-12/` và trong các tệp mã của bản sửa.
