# e2e:conflict trên Vite dev: PR #34 (đầu nhánh) và đối chứng origin/main

Ngày 13/12/2026, 10:10–10:24 giờ máy. Không sửa mã, không merge, không push. Không bỏ qua hay nới phép kiểm nào.

## Môi trường (chung cho cả hai bên, xem stack.md)

- Medplum riêng `http://localhost:8303` (compose `phongmach-medplum-e2es1`), giới hạn đăng nhập mặc định 5 lần/phút/IP.
- BFF riêng `http://127.0.0.1:8130` (`AUTH_MODE=demo`), chạy từ worktree PR. PR #34 chỉ đổi `apps/clinic-web` (App.tsx, local/sync.ts, local/useLocalStore.ts), không đổi BFF, nên dùng chung BFF cho đối chứng là hợp lệ.
- Vite **dev** `http://127.0.0.1:5390 --strictPort` (không phải bản build), `BFF_URL=http://127.0.0.1:8130`.
- PR: `.worktrees/off8-r3-verify`, HEAD `9a3bb3ffcd6d8fec6ff41d4020fb5eaf79eb8906` (= origin/fix/off-8-r3).
- Đối chứng: `.worktrees/off8-r3-control`, HEAD `bac09f99666cdcf7671a995b29de2ec4d22ea1a3` (= origin/main). Tệp `apps/clinic-web/e2e/` giống hệt giữa hai HEAD (`git diff --stat` rỗng), nên hai bên chạy cùng một kịch bản kiểm thử.

## Cách chạy mỗi lượt

Script `logs/run-dev-e2e.ps1`: kiểm cổng 5390 trống → khởi động một Vite dev mới từ worktree tương ứng → chờ `/` trả 200 → `pnpm --filter @phongmach/clinic-web e2e:conflict` với `E2E_URL=http://127.0.0.1:5390` → dừng cả cây tiến trình dev server (`taskkill /T /F`) → kiểm cổng 5390 trống lại. Kịch bản tự gọi `resetDemoQueue` ở đầu và cuối, mỗi lượt tạo bệnh nhân thử mới (hậu tố ngẫu nhiên). Giữa hai lượt chờ 60 s để không chạm giới hạn đăng nhập. Mỗi lượt chỉ có một dev server dùng cổng 5390; sau mỗi lượt `PORT5390_STILL_BUSY=False`.

Không lượt nào gặp HTTP 429, nên không có lượt chạy lại.

## PR #34 (đầu nhánh `9a3bb3f`)

| Lượt | Kết quả | Mã thoát | Bước 13 ("401 đúng lúc ký") | Ghi chú |
|---|---|---|---|---|
| 1 | Đạt 14/14 | 0 | `✓ 13. 401 đúng lúc ký (OFF-8, Rủi ro còn lại 3): bộ máy chuyển sang ký khi mất mạng và in từ máy, không im lặng bỏ qua` | 31 s, log `dev-prhead-run1.log` |
| 2 | Đạt 14/14 | 0 | như lượt 1 | 22 s, `dev-prhead-run2.log` |
| 3 | Đạt 14/14 | 0 | như lượt 1 | 31 s, `dev-prhead-run3.log` |
| 4 | Đạt 14/14 | 0 | như lượt 1 | 27 s, `dev-prhead-run4.log` |
| 5 | Đạt 14/14 | 0 | như lượt 1 | 20 s, `dev-prhead-run5.log` |

**Tổng: 5/5 đạt.** Bước 13 đạt nghĩa là `eventually(signedLocally)` thấy có trang in (`print-frame`) hoặc màn hình kết quả ký `offline-sign-result`, và nếu có trang in thì trang đó mang nhãn "KÝ KHI MẤT MẠNG". Tức là khi `/complete` trả 401, máy đã in.

## Đối chứng origin/main (`bac09f9`)

| Lượt | Kết quả | Mã thoát | Bước 13 ("401 đúng lúc ký") | Ghi chú |
|---|---|---|---|---|
| 1 | Hỏng ở bước 13 (bước 1–12 đạt) | 1 | `✗ Hỏng ở bước 13` / `Error: hết thời gian chờ: OFF-8: 401 lúc ký phải in từ máy hoặc hiện kết quả ký, không im lặng bỏ qua` (offline-conflict.mjs:340, `eventually`). Không in gì | 58 s, `dev-control-run1.log` |
| 2 | Hỏng ở bước 13 (bước 1–12 đạt) | 1 | như lượt 1 | 73 s, `dev-control-run2.log` |
| 3 | Hỏng ở bước 13 (bước 1–12 đạt) | 1 | như lượt 1 | 54 s, `dev-control-run3.log` |

**Tổng: 0/3 đạt (3/3 đỏ ở bước 13, cùng một lỗi).**

## Kết luận

Trên cùng stack (Medplum, BFF, Vite dev, kịch bản e2e), PR #34 đạt 5/5 và in được khi phiên hết hạn đúng lúc ký. origin/main đỏ 3/3 ở đúng bước 13: hết thời gian chờ, không có trang in, không có màn hình kết quả ký. Bước 13 phân biệt được bản có sửa và bản chưa sửa trên Vite dev, và bản sửa OFF-8-R3 ổn định qua 5 lượt liên tiếp.
