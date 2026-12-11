# Hiện trạng dự án PHONGMACH và 5 task tiếp theo

Điều tra chỉ đọc, ngày đọc dữ liệu: nhánh `main` cục bộ `2bd557f` (đang **behind 16 commit** so với `origin/main` = `cd12c7f`). Tôi không chạy build/test/Docker; các kết quả test dưới đây lấy từ file verification/review đã có trong `.agents/tasks/`.

## 1. Kết luận ngắn

- **M0 (demo nhà đầu tư, hạn 13/11/2026) về cơ bản đã xong về mã nguồn.** Luồng lõi tiếp đón → hàng chờ → khám → kê đơn → in A5/QR → cổng đơn thuốc, ngoại tuyến từng máy, cách ly tenant, xác thực nhân viên thật (T-IDP) đều chạy thật. Ký số, cổng quốc gia, Zalo, OTP SMS còn mô phỏng và có nhãn.
- **Hai nhánh đã làm xong, đã review APPROVED nhưng CHƯA vào `main`/`origin/main`**: `feat/dat-lich-nhac-gio` (`aa83069`, 3 commit trước `origin/main`) và `feat/m0-6-demo-rehearsal` (`76c2aec`, 3 commit). Cả hai chưa đẩy, chưa có PR.
- **Hai PR đang chờ chủ dự án duyệt/merge** theo bảng 11.3: #32 T-TEN, #33 T-SEC0. Hai PR này đã nằm trong `origin/main` (`cd12c7f`) nhưng `main` cục bộ chưa pull.
- **Việc còn lại của M0 cần người thật, không phải mã**: M0-1 (3 bác sĩ thật đo p50/p90), họp GO-1311 (13/11) gói bằng chứng T1–T10, chốt Q19–Q24 với chủ phòng khám.
- **Không thấy test đỏ/flaky đang mở.** Không có TODO/FIXME trong mã (grep `.ts/.tsx/.mjs` trên `origin/main` chỉ ra 1 dòng không liên quan). Rủi ro chính nằm ở quy trình git (nhánh/worktree rời rạc) và các việc M1 chưa bắt đầu.

## 2. Module và tính năng: xong / dở / thiếu

Nguồn: `trang-thai-chuc-nang.md` (bản `origin/main`, đối chiếu code ở `2bd557f`) và `docs/ke-hoach-trien-khai.md` mục 5.9, 11.3. Cấu trúc: `apps/clinic-web` (PWA React/Vite), `services/bff` (Fastify, lớp duy nhất gọi Medplum, `src/medplum.ts`), `packages/{clinical,fhir-vn-model,rules,catalogs,print,trial}`, `infra/` (Medplum 5.2.0 Docker, e2e), CI ở `.github/workflows/ci.yml` (typecheck, unit, scan:secrets, build; integration Medplum thật; e2e Chromium).

| Nhóm | Đã xong (✅) | Dở / mô phỏng (🟡🔧) | Chưa làm (⬜) |
|---|---|---|---|
| Tiếp đón & hàng chờ | Tìm BN 5 nhánh (`searchPatients`), tạo BN không trùng, cấp số, màn hình chờ, ưu tiên, hủy lượt | | Lịch hẹn thật, đặt qua Zalo, nhập Excel |
| Khám & kê đơn | Màn khám 1 trang, ICD-10, dị ứng/tiền sử, đơn mẫu, quy tắc (`rules/check.ts`), in A5 QR | Ký số (mô phỏng, T-SIGN), tái khám (có ô, chưa có lịch), sổ khám theo ngày | Chỉ định/thủ thuật, kê đơn gắn kho, đơn có giá, bệnh án điện tử đầy đủ |
| Liên thông | Outbox, thử lại, **đối soát idempotent** (`reconcilePrescriptions`) | Cổng quốc gia = `SimulatedGateway` (T-RX chờ sandbox) | |
| Ngoại tuyến | Kho mã hóa AES-GCM, đồng bộ 0 mất/0 trùng, tự thoát "Mất mạng" (PR #22), xử lý tay mục xung đột | Hợp nhất tự động (GĐ2) | Chờ ký + gửi cổng offline (T-OFF-2), cache 20.000 BN, PIN |
| Zalo | | Chỉ bản xem trước, nhãn MÔ PHỎNG | ZNS thật (T-ZALO) |
| Thu tiền, kho, giá | | | Toàn bộ nhóm 7 và 8 (đề xuất M1, chờ chốt Q19–Q24) |
| Tuân thủ & bảo mật | Đa tenant theo JWT, nhật ký truy cập fail-closed, trang Phạm vi, **xác thực thật + TOTP** (PR #26), khóa siêu quản trị (T-SEC0, PR #33) | OTP SMS và thiết bị tin cậy mô phỏng | Nhật ký bất biến, đồng ý điện tử/DPIA, mã hóa cấp trường |
| Hạ tầng | Compose, ghi idempotent + `retryOnConflict`, cấp phòng khám 1 lệnh (T-TEN) | IaC, hạn mức FHIR (T-QUOTA đã chạy xanh T6 100 chu kỳ) | HA, DR, OpenTelemetry |

## 3. Trạng thái các milestone được hỏi

| Mục | Trạng thái | Bằng chứng |
|---|---|---|
| M0-2 (20 chu kỳ mất mạng) | Đạt; CI `main` xanh 7 lần liên tiếp sau PR #20 | `docs/ke-hoach-trien-khai.md` mục 5.9 |
| M0-3 (tìm 20.000 BN) | Đạt, p95 19–31 ms (ngưỡng 200 ms) | mục 5.9 |
| M0-1 (3 bác sĩ thật) | Sẵn sàng đo, **chưa đo**, cần người thật | mục 5.9; bảng 11.3 👤 |
| M0-6 diễn tập demo | **Mã xong, review APPROVED, chưa merge.** `pnpm demo:rehearsal` 25/25 bước, 2 lần liên tiếp, typecheck và test exit 0. Trên `main` bảng 11.3 vẫn ghi "⏸ treo" | `.agents/tasks/phongmach-m0-6-demo-rehearsal-2026-10-16/{verification,review}.md`; nhánh `feat/m0-6-demo-rehearsal` |
| Docker demo | Xong. Commit gần nhất `b9c03ba` đặt `AUTH_MODE=demo` cho ảnh Docker demo; `ab22fd3` chờ Medplum sẵn sàng trước khi seed (PR #28) | `git log` |
| Đặt lịch + nhắc giờ ("bốc số từ xa") | **Mã xong, review APPROVED (vòng 2, sau khi sửa lỗi bảo mật S1), chưa merge.** Nhắc giờ mới là xem trước mô phỏng, cờ tắt; worker nền T5 chưa nối. e2e 29/29 ở phiên trước, phiên rebase cuối không chạy lại e2e | `phongmach-dat-lich-nhac-gio-2026-10-14/{verification.md,review.json}`; nhánh `feat/dat-lich-nhac-gio` |
| Outbox reconcile | Xong, đã ở `main` (`ac109ae`), có test đột biến + integration A2 | tracker mục 4 |
| Offline mode stuck | Xong (PR #22), thăm dò `/api/health` mỗi ~12 s | `.agents/tasks/fix-offline-stuck.md` |
| OFF-8 ký/in khi máy chủ chưa nhận | Xong (PR #17). CI từng đỏ ở `offline-sign.mjs` bước 11 (503 lúc ký), đã chẩn đoán và sửa | `off8-diagnosis.md`, `ci-fix-off8-e2e.md` |
| Search P2 (tìm đúng) | Xong (04/10): gõ lẫn tên+số, cờ `hasMore` | tracker mục 1 |
| T-IDP (xác thực thật) | Xong, PR #26 | tracker mục 9 |
| T-QUOTA | Xong T6 100 chu kỳ; còn vế "đồng bộ 40 ca ≤ 60 s" chưa đo (T6-40) | bảng 11.3 |
| T-TEN, T-SEC0 | Xong mã, `origin/main` đã chứa, bảng ghi "🔍 chờ duyệt" #32, #33 | `cd12c7f` |

## 4. Vấn đề tồn đọng

1. **Lệch git, nguy cơ mất việc.** `main` cục bộ behind 16; hai nhánh APPROVED chưa push; có khoảng 14 worktree/nhánh `claude/*`, `fix/*`, `merge/*` (`git worktree list`), gồm `fix/t-idem-2a`, `fix/lat5-retry-queue-one-row`, `fix/off-8-r3` chưa rõ đã vào `main` chưa. Ba thư mục task chưa được git theo dõi (`??` ở `git status`): `phongmach-dat-lich-nhac-gio-2026-10-14`, `phongmach-m0-6-demo-rehearsal-2026-10-16`, `phongmach-t-idp-design-2026-10-14`, kèm `New Text Document.txt` (2 KB) ở gốc.
2. **Bảng 11.3 lạc hậu so với thực tế.** M0-S3.5c ghi "⏳" dù hai bản sửa lát 5 (PR #7, #9) đã đi qua nhánh khác; M0-6 ghi "⏸ treo" dù nhánh hoàn chỉnh đã có. Dòng "Hạng mục M0-6" ở mục 5.9 cũng cũ.
3. **Chưa chạy lại e2e** cho `feat/dat-lich-nhac-gio` sau rebase (lý do trong verification: tránh 429 đăng nhập Medplum dùng chung và đụng cổng). Cần chạy trước khi merge.
4. **Review findings chưa xử lý (không chặn):**
   - `feat/dat-lich-nhac-gio`: action `reminder-send` có trong union nhưng chưa có đường phát (L1, info).
   - `feat/m0-6-demo-rehearsal`: thân commit `13fdf83` mô tả thiết kế cũ (13 nhịp, :8081, RECORD_VIDEO); thiếu dòng trống trước đoạn "M0-6" trong `docs/ke-hoach-trien-khai.md`; chưa có bằng chứng ĐỎ cho assert nhãn bước 22/23 của `demo-rehearsal.mjs`; bước cập nhật tracker/.docx chưa làm vì `main` cục bộ thiếu mục 11.
5. **Nợ kỹ thuật đã ghi trong kế hoạch (đều ⏳ chưa làm):** Q-ROW (dòng hàng chờ bị dựng lại liên tục), T6-40, T-EGR (kiểm soát kết nối ra ngoài), T-IDEM-2a (429, "Mất mạng" khi 5xx, log) và 2b (bộ quét lượt khám đóng mà thiếu bản ghi), T-QUOTA-2, OFF-PIN, T-OBS.
6. **Rủi ro bảo mật:**
   - Xác thực mới có OTP SMS và thiết bị tin cậy mô phỏng; IdP nằm trong BFF, kho phiên SQLite một node (T-IDP-2).
   - Nhật ký truy cập là file cục bộ, chưa bất biến (T-AUD).
   - Chưa mã hóa cấp trường CCCD (T-ENC); chưa có DPIA/đồng ý điện tử (T-LEGAL, T-CONSENT).
   - Giới hạn đăng nhập Medplum 5 lần/phút/IP (bẫy F5) làm e2e dễ 429 trên máy dùng chung.
   - Tệp rác được git theo dõi: `myfile.txt` (60 byte) và `mygithub.txt` (26 byte) ở gốc `origin/main`. Tôi chỉ xem `mygithub.txt` đã che chuỗi dài, không thấy bí mật; nên xóa cho sạch. `pnpm scan:secrets` đã chạy trong CI.
7. **CI:** workflow `ci.yml` đủ 3 tầng (unit, integration thật, e2e Chromium). Lần đỏ đã biết (run 38199281630, OFF-8) đã sửa. Không có dữ liệu CI hiện tại của `origin/main` ngoài bản ghi PR; tôi không truy cập GitHub.

## 5. Đề xuất 5 task tiếp theo (theo thứ tự ưu tiên)

### Task 1. Đồng bộ git và merge hai nhánh APPROVED (ưu tiên cao nhất, cỡ S)
- **Lý do:** `main` behind 16; `feat/dat-lich-nhac-gio` (`aa83069`) và `feat/m0-6-demo-rehearsal` (`76c2aec`) chưa đẩy, chưa PR; thư mục task chưa theo dõi. Mất ổ đĩa là mất việc.
- **Phạm vi:** `git pull --ff-only` trên `main`; rebase hai nhánh lên `origin/main` (`cd12c7f`, sẽ có xung đột nhỏ ở README/`ke-hoach`/`trang-thai-chuc-nang.md`/`medplum-admin.ts`); chạy lại `pnpm typecheck && pnpm test` và `pnpm demo:rehearsal`; đẩy và mở 2 PR; commit các thư mục `.agents/tasks/phongmach-*` còn `??`; làm việc review còn lại (reword commit `13fdf83`, thêm dòng trống ở `ke-hoach`); rà các nhánh `fix/t-idem-2a`, `fix/lat5-retry-queue-one-row`, `fix/off-8-r3` xem đã vào `main` chưa.
- **Hoàn thành khi:** 2 PR mở và CI xanh; `git status` sạch; danh sách nhánh/worktree còn lại có ghi chú "đã merge/bỏ".

### Task 2. Chạy e2e thật cho đặt lịch/nhắc giờ sau rebase và quyết định bật tính năng (cỡ S–M)
- **Lý do:** verification ghi rõ phiên rebase cuối chỉ chạy typecheck/unit/integration 10/10, chưa chạy e2e (29/29 ở phiên trước). Có lỗi bảo mật S1 (ưu tiên từ xa do client kiểm soát) mới sửa ở `aa83069`.
- **Phạm vi:** chạy `pnpm e2e` trên stack riêng (tránh cổng/đăng nhập dùng chung); thêm ca âm cho `priority` từ xa nếu e2e chưa phủ; quyết định có nối worker nhắc giờ T5 hay giữ mô phỏng (cờ tắt) cho M0.
- **Hoàn thành khi:** `pnpm e2e` xanh trên bản đã rebase; ghi vào PR; quyết định về `reminder-send` ghi vào `trang-thai-chuc-nang.md`.

### Task 3. Làm tươi tài liệu theo dõi và gói bằng chứng GO-1311 (cỡ S–M)
- **Lý do:** bảng 11.3 và mục 5.9 `docs/ke-hoach-trien-khai.md` đã lạc hậu (M0-6, M0-S3.5c, #32/#33 chờ duyệt); hạn họp đi/không đi là 13/11/2026.
- **Phạm vi:** cập nhật 11.3, 5.9 và `trang-thai-chuc-nang.md` (rồi `python scripts/md-to-docx.py`); lập gói T1–T10 (bảng tiêu chí đã có trong `ke-hoach`, bài diễn tập 25 bước làm bằng chứng); danh sách việc cần người thật còn lại.
- **Hoàn thành khi:** các bảng khớp thực tế; có tệp gói bằng chứng liệt kê từng tiêu chí T1–T10 với lệnh/tệp chứng minh và mục "chưa đo".

### Task 4. Phiên đo M0-1 với 3 bác sĩ thật + đo T6-40 (cỡ M, cần người)
- **Lý do:** đây là số liệu duy nhất của M0 chưa có (p50/p90 bác sĩ thật); T6 mới chạy xanh 100 chu kỳ, vế "đồng bộ 40 ca ≤ 60 s" chưa đo. Hạ tầng đo (phòng khám thử, lệnh xếp hàng, xuất số đo) đã sẵn.
- **Phạm vi:** lên lịch 3 bác sĩ; chạy `pnpm trial:up` / `trial:rehearsal`; xuất số đo; viết bài đo T6-40 với ngưỡng 60 s.
- **Hoàn thành khi:** có con số M0-1 và T6-40 ghi vào `ke-hoach`; trang Phạm vi chuyển M0-1 từ "Chưa làm" sang kết quả đo.

### Task 5. Nợ kỹ thuật độ tin cậy trước M1: Q-ROW + T-IDEM-2a/2b + T-EGR (cỡ M–L)
- **Lý do:** các việc ⏳ không chặn bên ngoài (bảng 11.3), đụng đúng chỗ từng gây CI đỏ (xung đột giao dịch F13, 503 lúc ký OFF-8, bản ghi thiếu sau 200). T-EGR khép bề mặt bảo mật trước pilot.
- **Phạm vi:** chia thành các PR nhỏ theo thứ tự: Q-ROW (hàng chờ), T-IDEM-2a (429, "Mất mạng" khi 5xx, log), T-IDEM-2b (bộ quét lượt khám đóng thiếu bản ghi, tái dùng mẫu `reconcilePrescriptions`), T-EGR. Mỗi PR có test đột biến theo quy ước dự án.
- **Hoàn thành khi:** mỗi mục xanh trên `pnpm typecheck && pnpm test`, integration và e2e; bảng 11.3 đổi sang ✅.

### Không đưa vào 5 task (vì bị chặn bởi quyết định bên ngoài)
M1 chức năng quy trình v1.1 (T-PRICE, T-STOCK, T-CASH, T-ORDER, T-APPT) cần chủ dự án chốt Q19–Q24 sau khi chủ phòng khám duyệt QT11-V12 (CHOT-Q). Nên đặt cuộc họp chốt này song song với Task 3, vì nó mở khóa cả M1-S1→S5. T-RX, T-SIGN, T-ZALO chờ sandbox/tài khoản bên ngoài.

## 6. Giới hạn của báo cáo

- Không chạy lại test/build/Docker; trạng thái xanh/đỏ lấy từ tài liệu trong repo.
- Không truy cập GitHub nên không biết PR #32/#33 đã merge chưa trên remote (chỉ thấy `cd12c7f` là merge của #33) và trạng thái CI hiện tại.
- Văn bản tiếng Việt trong bản `trang-thai-chuc-nang.md` đọc qua `git show` bị lỗi mã hóa console; tôi đọc lại bằng UTF-8 nên nội dung đã xác nhận.
