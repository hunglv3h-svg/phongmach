# Kiểm tra đột biến cho PR #34 (OFF-8-R3): đóng kho ngay khi 401

Ngày 13/12/2026, 10:24–10:34 giờ máy. Worktree `.worktrees/off8-r3-verify`, HEAD `9a3bb3ffcd6d8fec6ff41d4020fb5eaf79eb8906` (= origin/fix/off-8-r3). Không commit, không push, không merge. Không sửa tệp kiểm thử.

Stack giống `stack.md` và `dev-e2e-results.md`: Medplum riêng 8303, BFF riêng 8130 (`AUTH_MODE=demo`), Vite **dev** 5390 `--strictPort`. Mỗi lượt e2e chạy bằng `logs/run-dev-e2e.ps1` (dev server mới, chạy `e2e:conflict`, dừng cả cây tiến trình, kiểm cổng 5390 trống). Giữa các lượt chờ 45–60 s. Không lượt nào gặp HTTP 429.

Lưu ý: dòng đầu các log e2e ghi `HEAD=9a3bb3f` vì script in `git rev-parse HEAD`. Trong các lượt `red-run*`, cây làm việc đã bị đột biến (ba tệp lấy từ origin/main), HEAD thì không đổi.

## M1: đóng kho ngay khi 401 (hành vi cũ)

Đột biến: `git checkout origin/main -- apps/clinic-web/src/local/useLocalStore.ts apps/clinic-web/src/local/sync.ts apps/clinic-web/src/App.tsx`. Kết quả `git diff --stat HEAD`: 3 tệp, +6/−19. Như vậy `useLocalStore` gọi lại `opened?.close()` ngay khi dọn dẹp, `App.logout(keep)` gọi lại `store?.close()`, và `closeAfterSync` không còn. Tệp `useLocalStore.test.tsx` giữ nguyên bản PR.

| Phép kiểm | Kết quả | Chi tiết | Log |
|---|---|---|---|
| Unit `src/local/useLocalStore.test.tsx` (vitest run) | **ĐỎ**, 1/1 hỏng, thoát 1 | `DatabaseClosedError: Database has been closed`: kho bị đóng trong lúc bộ máy còn đang chuyển mục sang ngoại tuyến | `mutation-M1-unit-red.log` |
| Dev `e2e:conflict` lượt 1 | **ĐỎ**, bước 1–12 đạt, hỏng bước 13, thoát 1, 53 s | `✗ Hỏng ở bước 13` / `Error: hết thời gian chờ: OFF-8: 401 lúc ký phải in từ máy hoặc hiện kết quả ký, không im lặng bỏ qua` (offline-conflict.mjs:340) | `mutation-M1-e2e-red-run1.log` |
| Dev `e2e:conflict` lượt 2 | **ĐỎ**, như lượt 1, 58 s | cùng lỗi ở bước 13 | `mutation-M1-e2e-red-run2.log` |
| Dev `e2e:conflict` lượt 3 | **ĐỎ**, như lượt 1, 51 s | cùng lỗi ở bước 13 | `mutation-M1-e2e-red-run3.log` |

Tổng e2e dưới M1: 0/3 đạt, cả 3 lượt đỏ ở đúng bước 13 với cùng một lỗi. Kết quả này khớp với đối chứng origin/main trong `dev-e2e-results.md` (0/3, cùng bước, cùng lỗi).

## Khôi phục và bằng chứng

Lệnh: `git checkout 9a3bb3f -- <ba tệp>` rồi `git reset -q -- <ba tệp>`.

- `git status --short`: chỉ còn `?? .agents/tasks/off-8-r3-verify-2026-12-11/` (bằng chứng chưa theo dõi).
- `git diff HEAD --stat` và `git diff --cached --stat`: rỗng.
- `git diff 9a3bb3f -- <ba tệp>`: 0 dòng.
- Băm blob, HEAD so với cây làm việc (`git rev-parse HEAD:<tệp>` và `git hash-object <tệp>`):
  - `useLocalStore.ts`: `3dddfbc9f672…` = `3dddfbc9f672…`
  - `sync.ts`: `825840fe51be…` = `825840fe51be…`
  - `App.tsx`: `cefba19ccaf8…` = `cefba19ccaf8…`

| Phép kiểm sau khôi phục | Kết quả | Log |
|---|---|---|
| Unit `src/local/useLocalStore.test.tsx` | **XANH**, 1/1 đạt, thoát 0 | `mutation-M1-unit-green.log` |
| Dev `e2e:conflict` (1 lượt) | **XANH**, đạt 14/14, thoát 0, 22 s. `✓ 13. 401 đúng lúc ký (OFF-8, Rủi ro còn lại 3): bộ máy chuyển sang ký khi mất mạng và in từ máy, không im lặng bỏ qua` | `mutation-M1-e2e-green.log` |

## M2 (tùy chọn): không bao giờ đóng kho

Đột biến tối thiểu trên bản PR: trong `useLocalStore.ts` thay `if (opened) void closeAfterSync(opened, { tenant, userId });` bằng `void closeAfterSync;` (giữ import để biên dịch được). Bản diff nằm ở đầu log.

| Phép kiểm | Kết quả | Log |
|---|---|---|
| Unit `src/local/useLocalStore.test.tsx` | **ĐỎ**, 1/1 hỏng, thoát 1. `AssertionError: promise resolved "Map{}" instead of rejecting` ở dòng 77 (`await vi.waitFor(() => expect(s.ids()).rejects.toThrow())`): kho không bao giờ đóng, khóa mã hóa nằm lại sau khi hết phiên | `mutation-M2-unit-red.log` |

M2 không chạy e2e. Bước 13 chỉ kiểm việc in từ máy, nên kho không đóng vẫn có thể qua bước này. Phép kiểm phát hiện M2 là bài unit. Sau M2 đã khôi phục `useLocalStore.ts` từ `9a3bb3f` và reset chỉ mục: `git status` chỉ còn thư mục bằng chứng chưa theo dõi, `git diff HEAD` rỗng, blob khớp HEAD.

## Kết luận

- M1 (đóng ngay khi 401): unit ĐỎ, e2e ĐỎ 3/3 ở bước 13. Bản PR khôi phục: unit XANH, e2e XANH 14/14.
- M2 (không bao giờ đóng): unit ĐỎ.
- Bài unit mới bắt được cả hai hướng sai: đóng quá sớm và không đóng. Bước 13 của e2e bắt được hướng đóng quá sớm.

## Dọn dẹp

Phiên này đã khởi động 4 Vite dev server (`logs/web-mutM1-{run1,run2,run3,green}.pid`). Cả 4 đều đã được script dừng bằng `taskkill /T /F`, và cổng 5390 trống. BFF 8130 và Medplum 8303 do bước trước khởi động nên vẫn để chạy. Cách tắt hai dịch vụ này có trong `stack.md`.
