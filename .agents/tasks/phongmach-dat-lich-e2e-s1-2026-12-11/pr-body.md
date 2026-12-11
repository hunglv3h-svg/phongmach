# test: đặt lịch/nhắc giờ chạy e2e thật trên origin/main (S1, nhắc giờ)

<!-- Bản nháp mô tả PR. Các mục S1 và nhắc giờ (L1) được bổ sung ở bước sau. -->

## Kiểm chứng trên origin/main `8053a29` (đã gồm PR #35)

Stack riêng: Medplum `localhost:8303` (hạn mức đăng nhập mặc định 5 lần/phút/IP), BFF `8130`, `AUTH_MODE=demo`, seed `SEED_PATIENTS=5`. Không gặp HTTP 429.

| Lệnh | Exit | Pass | Fail | Skip |
|---|---|---|---|---|
| `pnpm typecheck` | 0 | 8/8 gói | 0 | 0 |
| `pnpm test` | 0 | 719 | 0 | 0 |
| `pnpm --filter @phongmach/bff test:integration` (Medplum thật) | 0 | 105 | 0 | 0 |
| **`pnpm e2e`** (bản build, như CI) | **0** | **72** (smoke 13, visit 29, offline 16, conflict 14) | **0** | **0** |

Kết quả e2e chính thức là lần chạy trên bản build: 72/72.

## Lỗi đã biết: `e2e:conflict` bước 13 trên Vite dev, sửa ở #34

Trên Vite dev (`pnpm dev`), bước 13 của `e2e:conflict` (OFF-8: 401 đúng lúc ký) hỏng: máy về màn hình đăng nhập nhưng không in. Nguyên nhân là cuộc đua đã có từ trước: 401 làm giao diện đóng kho IndexedDB trước khi bộ máy kịp chuyển mục sang dạng ký khi mất mạng. Bản dev của React chậm hơn nên thua cuộc đua; bản build thắng.

Lỗi này không do PR #35. Bằng chứng từ lần chạy thật trên `cd12c7f` (main ngay trước PR #35), với BFF và Vite dev của chính bản đó: bước 13 hỏng 2/3 lần, cùng thông điệp. Trên `8053a29` với Vite dev, bước này hỏng 2/2 lần; với bản build, xanh 2/2. Bản sửa là #34 (`fix/off-8-r3`). Bài kiểm không bị tắt, bỏ qua hay nới.

Chi tiết và log: `.agents/tasks/phongmach-dat-lich-e2e-s1-2026-12-11/verification.md`.
