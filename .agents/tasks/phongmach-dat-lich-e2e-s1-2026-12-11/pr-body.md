# test: đặt lịch/nhắc giờ chạy e2e thật trên main, ca âm S1, đề xuất nhắc giờ (L1)

Kiểm chứng tính năng đặt lịch/nhắc giờ ("bốc số từ xa") của [PR #35](https://github.com/hunglv3h-svg/phongmach/pull/35) sau khi vào `main`, bằng stack Medplum thật chạy riêng. PR này chỉ thêm một ca âm e2e, một dòng chú thích và tài liệu; không đổi mã chạy.

## Thay đổi

- `apps/clinic-web/e2e/visit.mjs`: bước 28 mới, ca âm S1 (phụ tá gọi `POST /api/queue` với `remote: true, priority: 'urgent'`, server phải giữ `appointment`). `e2e:visit` từ 29 lên 30 bước.
- `trang-thai-chuc-nang.md` (+ `.docx` sinh lại): sửa ba dòng có sẵn (DAT-LICH ở bảng tiến độ, "Đăng ký khám từ xa", "Nhắc giờ chờ qua SMS/Zalo").
- `.agents/tasks/phongmach-dat-lich-e2e-s1-2026-12-11/`: `env-plan.md`, `verification.md`, `s1-red.txt`, `s1-green.txt`, `reminder-decision.md`, script khởi động và ảnh lỗi trong `logs/` (tệp `*.pid` theo máy không commit, đã thêm vào `.gitignore`).

## Kết quả kiểm chứng

Stack riêng: Medplum `localhost:8303` (compose project `phongmach-medplum-e2es1`, hạn mức đăng nhập mặc định 5 lần/phút/IP), BFF `127.0.0.1:8130` (`AUTH_MODE=demo`), seed `SEED_PATIENTS=5`. Không gặp HTTP 429 lần nào. Không đụng stack dùng chung 8103.

| Lệnh | Mã | Exit | Pass | Fail | Skip |
|---|---|---|---|---|---|
| `pnpm typecheck` | `8053a29` | 0 | 8/8 gói | 0 | 0 |
| `pnpm test` | `8053a29` | 0 | 719 (7 node:test + 712 vitest) | 0 | 0 |
| `pnpm --filter @phongmach/bff test:integration` (Medplum thật) | `8053a29` | 0 | 105 (6 tệp) | 0 | 0 |
| `pnpm e2e` (bản build, như CI) | `8053a29` | 0 | 72 (smoke 13, visit 29, offline 16, conflict 14) | 0 | 0 |
| **`pnpm e2e` (bản build, như CI), có ca âm S1** | **HEAD `90a61a5`** | **0** | **73** (smoke 13, visit 30, offline 16, conflict 14) | **0** | **0** |

`8053a29` là `main` ngay sau merge PR #35. HEAD gộp thêm `main` mới (`bac09f9`, PR #37); giữa hai bản không có thay đổi nào trong `apps/`, `services/`, `packages/`, `infra/`, nên typecheck/test/integration ở `8053a29` vẫn đúng cho mã chạy của HEAD. `python scripts/check-docx-sync.py` khớp cả hai tệp Word.

## Ca âm S1: client không được tự đặt priority khi đăng ký từ xa

Bản sửa đã có trên `main`: `aa83069`, `services/bff/src/routes/clinical.ts`, `const priority = remote ? 'appointment' : body.priority;`.

| Lớp | Ca âm |
|---|---|
| Integration (Medplum thật) | có sẵn: `services/bff/test/integration/remote.test.ts`, "đăng ký từ xa LUÔN là appointment: phụ tá gửi priority:urgent vẫn bị ép về appointment" |
| e2e (Chromium + BFF + Medplum thật) | **mới** trong PR này: `e2e:visit` bước 28 |

Bằng chứng đỏ → xanh (tạm hoàn tác hunk của `aa83069`, chưa commit, khởi động lại BFF; rồi `git checkout -- services/bff/src/routes/clinical.ts`):

| | Integration `remote.test.ts` | e2e `e2e:visit` |
|---|---|---|
| ĐỎ (bản sửa bị gỡ) | exit 1: 1 fail / 11 pass, `expected 'urgent' to be 'appointment'` (`remote.test.ts:102`) | exit 1: 27 pass, hỏng ở bước 28, `actual 'urgent'`, `expected 'appointment'` (`visit.mjs:563`) |
| XANH (đã khôi phục) | exit 0: 12/12 | exit 0: 30/30 |

Sau khi khôi phục, `git diff --stat -- services/bff/src` rỗng. Output đầy đủ: `s1-red.txt`, `s1-green.txt`.

## Nhắc giờ chờ (finding L1): chủ dự án đã duyệt phương án 2

`reminder-send` có trong union `AuditAction` (`services/bff/src/audit.ts:20`) nhưng không có đường phát: không worker, không cờ bật/tắt; chỉ có route xem trước chạy thử `GET /api/queue/:id/reminder-preview` (luôn `simulated: true`). Mọi nhãn người dùng thấy đã ghi "chỉ xem trước".

- **Phương án 1: nối worker T5 (mô phỏng, sau cờ `REMINDER_WORKER` mặc định `0`).** Khoảng 1–1,5 ngày công. Khách vẫn không nhận tin nào. Worker ghi định kỳ lên chính Encounter mà lễ tân/bác sĩ đang thao tác bằng `If-Match`, nên check-in hoặc no-show có thể nhận 409 giữa buổi trình diễn. Mỗi vòng thêm truy vấn hàng chờ và p50 bác sĩ cho từng phòng khám.
- **Phương án 2: giữ mô phỏng, không worker, ghi rõ giới hạn.** Dưới 1 giờ (một dòng chú thích ở `audit.ts:20` + tài liệu). Không đổi hành vi.

**Khuyến nghị cho M0: Phương án 2.** Worker mô phỏng không thêm gì nhà đầu tư thấy được ngoài nút xem trước đã có, kịch bản trình diễn không có nhịp này, và nó mang rủi ro 409 khi check-in. Thiết kế (`design.md`) và review gốc đều xếp worker là tùy chọn, để cho M1, khi có nhà cung cấp Zalo/SMS thật để kiểm idempotency khi gửi. **Quyết định (chủ dự án, 11/12/2026): phương án 2.** PR này thêm một dòng chú thích trên `'reminder-send'` ở `services/bff/src/audit.ts` ("chưa có đường phát ở M0, dành cho bộ gửi nhắc giờ T5/M1"), không đổi hành vi, và ghi quyết định vào `trang-thai-chuc-nang.md`. Bộ gửi thật nối ở M1 cùng nhà cung cấp Zalo/SMS. Phân tích đủ: `reminder-decision.md`.

## Lỗi đã biết, không do PR #35: `e2e:conflict` bước 13 trên Vite dev, sửa ở #34

Trên Vite dev, bước 13 của `e2e:conflict` (OFF-8: 401 đúng lúc ký) hỏng: máy về màn hình đăng nhập nhưng không in. Đây là cuộc đua có sẵn: 401 làm giao diện đóng kho IndexedDB trước khi bộ máy kịp chuyển mục sang dạng ký khi mất mạng; bản dev của React chậm hơn nên thua. Chạy thật trên `cd12c7f` (main ngay trước PR #35) cũng hỏng 2/3 lần với cùng thông điệp. Trên bản build (như CI) xanh mọi lần. Bản sửa ở [PR #34](https://github.com/hunglv3h-svg/phongmach/pull/34). Bài kiểm không bị tắt, bỏ qua hay nới.

## Trùng lặp với PR #37

PR #37 (`docs/ke-hoach-tracker-sync`) đã vào `main` (`bac09f9`) trong lúc làm việc này. Nó thêm các dòng DAT-LICH, "Đăng ký khám từ xa" và "Nhắc giờ chờ qua SMS/Zalo" vào `trang-thai-chuc-nang.md`. Nhánh này đã gộp `main` (không xung đột) rồi chỉ sửa ba dòng đó: thay "chưa chạy `pnpm e2e` trên stack riêng" bằng kết quả trên, thêm chỗ đặt ca âm S1, và ghi quyết định nhắc giờ (phương án 2, đã duyệt). Không thêm dòng hay mục mới, không đổi ký hiệu trạng thái. Bảng 11.3 của `docs/ke-hoach-trien-khai.md` không phải sửa: dòng DAT-LICH ở đó chỉ ghi trạng thái ✅ DONE và ngày merge, vẫn đúng.

Chi tiết lệnh, output và exit code: `.agents/tasks/phongmach-dat-lich-e2e-s1-2026-12-11/verification.md`.
