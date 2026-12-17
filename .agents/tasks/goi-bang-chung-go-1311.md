# Gói bằng chứng GO-1311: họp đi / không đi (13/11/2026)

Lập ngày 16/12/2026 trên `origin/main` = `a29a82e`; đối chiếu lại sau khi #43, #44, #41, #46, #49, #47 vào `main` (`e6ac018`, 17/12/2026). Tiêu chí và ngưỡng lấy từ `docs/ke-hoach-trien-khai.md` mục 5.4 (T1–T10) và 5.3 (M0-1 đến M0-6). Chỉ ghi điều có bằng chứng trong kho hoặc trong log CI của kho. Chưa có số thì ghi "chưa đo"; không kiểm được thì ghi "chưa xác minh".

**Lưu ý về ngày:** cuộc họp đặt ngày 13/11/2026, trước ngày lập gói này. Kho không có biên bản họp, nên chưa xác minh cuộc họp đã diễn ra hay đã dời lịch.

Quy tắc quyết định (mục 5.4): **Đi** khi T1–T8 đạt, còn T9–T10 đạt hoặc có kế hoạch khắc phục được nhà đầu tư chấp thuận. Tiêu chí kỹ thuật nào trượt mà không khắc phục được trong 2 tuần thì chuyển sang phương án B.

## 1. Tiêu chí T1–T10

| # | Tiêu chí (ngưỡng tóm tắt, đầy đủ ở mục 5.4) | Trạng thái | Lệnh hoặc file chứng minh | Ngày đo |
|---|---|---|---|---|
| T1 | Gửi đơn lên sandbox cổng quốc gia, ký số từ xa với ≥ 1 nhà cung cấp; 100 đơn thử ≥ 98% thành công; ký 1 đơn p95 ≤ 5 s | **Chưa đo.** Cổng và ký số trong ứng dụng là mô phỏng có nhãn (`SimulatedGateway`, "Ký số MÔ PHỎNG"). Chưa có tài liệu API và sandbox cổng (TL34 Q1 "Mở. Chặn T1", mục 3.4); T-RX và T-SIGN 🚧 ở bảng 11.3 | `services/bff/src/gateway.ts`; `ke-hoach` mục 3.4 dòng Q1, Q3; bảng 11.3 dòng T-RX, T-SIGN | chưa đo |
| T2 | Hiệu năng: p95 patient-summary < 300 ms ở 500 tenant, 200 người dùng đồng thời; dữ liệu 500 × 5.000 bệnh nhân, nhiều node | **Chưa đo ở quy mô yêu cầu.** Chỉ có số sơ bộ trên **một** node 4 vCPU, 1 project 20.000 bệnh nhân: tải hỗn hợp p95 294 ms ở 128 đồng thời, **477 ms ở 200 đồng thời** (vượt 300 ms). Không phải 500 tenant, không phải nhiều node | `node infra/medplum/experiments/bench.mjs`; kết quả ở `ke-hoach` mục 2 "Số đo" và 3.2 dòng 9 | 02/10/2026 (số sơ bộ) |
| T3 | Nâng cấp minor ≤ 2 ngày công, ngừng ≤ 15 phút; khôi phục về thời điểm bất kỳ trong 24 giờ ≤ 60 phút, mất ≤ 15 phút dữ liệu | **Chưa đo.** Chưa diễn tập nâng cấp, chưa có PITR. Chỉ có sao lưu logic `pg_dump` → khôi phục 362 MB trong 3,3 s → 5,2 s (không phải PITR). T-UPG, T-DR 🚧 | `ke-hoach` mục 2 "Số đo" (dòng `pg_dump`) và "Chưa thử" | chưa đo |
| T4 | Năng lực làm chủ Medplum: mỗi kỹ sư tự hoàn thành 3 việc có kiểm thử (AccessPolicy + test cách ly, Bot hoặc Subscription, `SearchParameter` + reindex) | **Chưa xác minh.** Kho không có báo cáo từng kỹ sư. Có AccessPolicy và bộ kiểm cách ly (`services/bff/test/integration/tenant.test.ts`, T-TEN), nhưng không ghi do ai làm; Bot, Subscription chưa thử (mục 2 "Chưa thử") | `services/bff/test/integration/tenant.test.ts`; `ke-hoach` mục 2 "Chưa thử" | chưa đo |
| T5 | Chi phí hạ tầng ≤ 25 triệu đ/tháng cho 300 tenant, sau khi giải mâu thuẫn 15/25/60 triệu | **Chưa đo.** Chưa có mô hình chi phí; T-COST 🚧 chờ báo giá nhà cung cấp (Q10). Mô hình cần số đo T2, mà T2 chưa đo | bảng 11.3 dòng T-COST; `ke-hoach` mục 3.3 | chưa đo |
| T6 | Ngoại tuyến: 100 chu kỳ ngắt/khôi phục, 0 mất, 0 trùng; đồng bộ 40 ca ≤ 60 s | **Vế 1 đạt, vế 2 chưa đạt.** Vế 1: 100/100 chu kỳ, 13/13 kiểm cuối bài, 0 mất, 0 trùng, 0 kết quả 429 (hạt giống 3495038889); bản 20 chu kỳ (M0-2) chạy ở mỗi lần CI. Vế 2 ("40 ca ≤ 60 s", T6-40): đồng bộ 40 lượt khám làm lúc mất mạng mất **202,9 / 114,9 / 159,4 giây** ở 3 lần đo (hạt giống 3131428281 / 21428394 / 3325593630), vượt ngưỡng; cả 3 lần 0 mất, 0 trùng, 0 gửi lại, 0 phản hồi 503/429. Nguyên nhân đo được: gửi tuần tự một lời ghi một lúc, `complete` trung vị 1,7–2,6 giây; việc tiếp theo SYNC-PAR. Bằng chứng vào `main` ở PR #46 (16/12/2026, `8db14ea`). Đo lại 5 lần trên stack Medplum riêng (PR #47, vào `main` 17/12/2026, `e6ac018`): 66,4–424,6 giây, p50 261,6 giây, vẫn chưa đạt. SYNC-PAR (PR #48, **chưa merge**) đo 10,0 / 11,1 / 15,2 giây trên Medplum riêng; chỉ tính là đạt khi #48 vào `main` | `E2E_CYCLES=100 pnpm e2e:cycles`; `.agents/tasks/tquota-fhir-quota/verification.md`; CI `main` `a29a82e` [lần chạy 49267685975](https://github.com/hunglv3h-svg/phongmach/actions/runs/49267685975): `e2e:cycles` 20 chu kỳ 14/14; `pnpm e2e:burst` và `.agents/tasks/t6-40-2026-12-16/` | 13/10/2026 (100 chu kỳ); 14/12/2026 (20 chu kỳ, CI); 16/12/2026 (40 ca dồn, máy dev) |
| T7 | Rời tenant theo quy trình A4: export có Binary, không lộ `secret`, nhật ký lưu ngoài, ảnh/PDF xóa thật | **Chưa đạt, chưa có quy trình.** Thử nghiệm chỉ ra vấn đề: `$expunge` để lại `Binary` (4 dòng DB và file trên đĩa), export cấp project không có Binary và lộ `secret` tài khoản máy. Quy trình A4 (T-OFFB) ⏳ chưa làm | `node infra/medplum/experiments/tenant-lifecycle.mjs`; `ke-hoach` mục 3.2 dòng 3, 4; bảng 11.3 dòng T-OFFB | 02/10/2026 (thử nghiệm phát hiện vấn đề) |
| T8 | Tìm 4 số cuối và tên không dấu, p95 ≤ 200 ms trên dữ liệu T2, kết quả đúng | **Đạt trên 20.000 bệnh nhân một phòng khám, chưa đo trên dữ liệu T2.** Qua BFF: p95 tuần tự 19–31 ms, kiểm tính đúng (M0-3). Dữ liệu T2 (500 × 5.000) chưa dựng | `node infra/medplum/experiments/bff-search.mjs`; `ke-hoach` mục 2 "Tìm bệnh nhân qua BFF: tiêu chí M0-3" | 04/10/2026 |
| T9 | Thị trường: 8–10 phỏng vấn, 4 buổi quan sát, ≥ 5 phòng mạch cam kết dùng thử bằng văn bản, đo thời gian thao tác hiện tại | **Chưa xác minh.** Kho không có ghi chép phỏng vấn, phiếu quan sát hay thư cam kết. Bài diễn tập ghi rõ phần "thư cam kết" không có trong ứng dụng | `docs/kich-ban-trinh-dien.md` (mục không tự động hóa được) | chưa đo |
| T10 | Pháp lý: văn bản hoặc căn cứ rõ cho Q1–Q5 và Q8 (mục 3.4) | **Chưa đạt.** Q1, Q2, Q3, Q4, Q5, Q8 đều ghi "Mở" ở mục 3.4; kho không có thư cơ quan hay ý kiến luật sư. T-LEGAL 👤 | `ke-hoach` mục 3.4; bảng 11.3 dòng T-LEGAL | chưa đo |

Tóm lại theo bằng chứng trong kho: T6 vế 1 đạt, vế 2 (40 ca ≤ 60 s) đo được nhưng chưa đạt; T8 (ở quy mô 20.000) có số đo đạt; T1, T3, T5, T9, T10 chưa đo; T2 chỉ có số sơ bộ, ở 200 đồng thời vượt ngưỡng; T4 chưa xác minh; T7 chưa có quy trình, thử nghiệm cho thấy cách làm mặc định không đạt.

## 2. Luồng demo (M0-1 đến M0-6)

Bằng chứng chính: bài diễn tập tự động `pnpm demo:rehearsal` (`infra/demo-rehearsal.mjs` chạy `apps/clinic-web/e2e/demo-rehearsal.mjs`) trên bản build, đi hết 7 nhịp của kịch bản 5.3 bằng giao diện thật. Chạy ở mỗi lần CI, job e2e, bước "Diễn tập trình diễn M0-6".

- Lần gần nhất trên `main`: commit `a29a82e`, [lần chạy 49267685975](https://github.com/hunglv3h-svg/phongmach/actions/runs/49267685975), 14/12/2026: **"Đạt 25/25 bước (đủ 7 nhịp của kịch bản 5.3)"**, tổng 16,9 giây.
- Lần đầu: [lần chạy 48812974685](https://github.com/hunglv3h-svg/phongmach/actions/runs/48812974685) trên head `48367ca` của PR #36, 11/12/2026, 25/25.
- Bài **không** phủ: máy in thật (chỉ kiểm PDF A5 một trang), video dự phòng, chi phí hạ tầng theo số đo, thư cam kết, rủi ro và phương án B (`docs/kich-ban-trinh-dien.md`).
- Không ổn định đã biết: CI `main` ở `b4a343d` (14/12/2026) đỏ ở `e2e:conflict` bước 5 (đọc giao diện quá sớm), PR #42 sửa; lần chạy sau xanh. PR #39 (M0-6 chập chờn) đã đóng, phần sửa ứng dụng chuyển sang PR #44 (merge 16/12/2026, `6c48a00`).

| # | Tiêu chí | Trạng thái | Lệnh hoặc file chứng minh | Ngày đo |
|---|---|---|---|---|
| M0-1 | 3 bác sĩ thật, ≥ 10 lượt mỗi người: p50 ≤ 60 s, p90 ≤ 120 s | **Chưa đo** (cần người thật). Số p50 57 s / p90 116 s ở bước 22 của bài diễn tập là **dữ liệu demo mô phỏng**, có nhãn "M0-1 với bác sĩ thật chưa đo"; không dùng làm số M0-1 | `pnpm trial setup`, `pnpm trial queue`, `pnpm trial export`; `docs/phien-thu-bac-si.md`; diễn tập kỹ thuật `pnpm trial:rehearsal` | chưa đo |
| M0-2 | 20 lần ngắt/khôi phục: 0 mất, 0 trùng | **Đạt** | `pnpm e2e:cycles`; CI [49267685975](https://github.com/hunglv3h-svg/phongmach/actions/runs/49267685975): 14/14, hạt giống 2743291044 | 14/12/2026 (CI) |
| M0-3 | Tìm 4 số cuối và tên không dấu, p95 ≤ 200 ms trên 20.000 bệnh nhân | **Đạt**: p95 tuần tự 19–31 ms | `node infra/medplum/experiments/bff-search.mjs` | 04/10/2026 |
| M0-4 | Cách ly phòng khám: 0 lỗi đọc/tìm/sửa chéo | **Đạt ở CI**: job tích hợp xanh (gồm `tenant.test.ts`); bước 21 bài diễn tập: phòng Nhi không thấy bệnh nhân phòng Nội | `services/bff/test/integration/tenant.test.ts`; `infra/medplum/smoke-test.mjs`; CI [49267685975](https://github.com/hunglv3h-svg/phongmach/actions/runs/49267685975) | 14/12/2026 (CI) |
| M0-5 | Mọi phần mô phỏng có nhãn; có trang "đã thật / mô phỏng / chưa làm" | **Đạt ở bài tự động**: bước 10–12 (Zalo, liên thông có nhãn MÔ PHỎNG), bước 23 (trang "Phạm vi") | `apps/clinic-web/e2e/demo-rehearsal.mjs`; CI [49267685975](https://github.com/hunglv3h-svg/phongmach/actions/runs/49267685975) | 14/12/2026 (CI) |
| M0-6 | Bản dự phòng: video quay sẵn và máy dự phòng; diễn tập hai lần | **Phần code đạt** (25/25 ở CI). **Chưa có:** video quay sẵn, diễn tập hai lần với người thật, máy dự phòng vật lý và thử máy in A5 | `pnpm demo:rehearsal`; `docs/kich-ban-trinh-dien.md`; `README.md` mục "Danh sách kiểm tra máy dự phòng" | 14/12/2026 (CI) |

## 3. Việc cần người thật

| Việc | Ai | Chặn gì | Nguồn |
|---|---|---|---|
| **M0-1:** phiên thử với 3 bác sĩ thật, ≥ 10 lượt khám mỗi người, xuất p50/p90. Trước buổi thử cần chốt Q15–Q18 (chuyên khoa, nơi chạy, mốc dừng đồng hồ, ngưỡng áp cho từng người hay số gộp, cố vấn y khoa duyệt bộ ca) | Chủ dự án, 3 bác sĩ, cố vấn y khoa | Con số M0-1 duy nhất còn thiếu của M0 | `ke-hoach` mục 5.9 đoạn "M0-THU", mục 9 Q15–Q18; `docs/phien-thu-bac-si.md` |
| **QT11-V12:** chủ phòng khám đọc và duyệt quy trình phòng khám v1.2. Tệp nằm ngoài kho (`D:\My Documents D\UNIGIS\PM\Quy-trinh-phong-mach-PHONGMACH-v1.2.docx`, sửa lần cuối 11/11/2026); kho không có ghi nhận đã duyệt | Chủ phòng khám | CHOT-Q và mọi việc M1 về giá, kho, thu tiền, chỉ định | bảng 11.3 dòng QT11-V12 (🔍 Chờ duyệt) |
| **CHOT-Q:** chốt Q19–Q24 (kho thuộc ai; chuyên khoa và lấy ảnh nội soi; kê thuốc ngoài kho; ai thu tiền, ai đặt giá; đổi danh sách cắt M1; lưu kho/giá/sổ thu ở đâu) | Chủ dự án, PO, chủ phòng khám | T-PRICE, T-STOCK, T-CASH, T-ORDER, T-RESULT, T-EXAM, T-RXSTOCK, T-PHARM, T-BOOK | `ke-hoach` mục 9 Q19–Q24; bảng 11.3 dòng CHOT-Q |
| Quay video dự phòng, diễn tập hai lần với người thật, chuẩn bị máy dự phòng vật lý và thử máy in A5 | Người trình bày | M0-6 phần còn lại | bảng 11.3 dòng M0-6 |
| Biên bản hoặc kết quả cuộc họp GO-1311 (đi / không đi / dời) ghi vào kho | Chủ dự án | Xác định trạng thái GO-1311 | bảng 11.3 dòng GO-1311 |
| Thị trường (T9) và pháp lý (T10): phỏng vấn, quan sát, thư cam kết; thư cơ quan hoặc ý kiến luật sư cho Q1–Q5, Q8 | PO, luật sư | T9, T10 | mục 5.4, 3.4 |
