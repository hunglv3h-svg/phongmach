# T-IDEM-2b — bằng chứng (17/12/2026)

Bộ quét `scanClosedVisits(limit)` (`services/bff/src/medplum.ts`) và route `GET /api/visits/scan-closed?limit=` (chỉ owner).
Quét `limit` Encounter `finished` mới nhất theo lô 25, mỗi lô 3 truy vấn (Condition, MedicationRequest, List đơn thuốc theo
`encounter=`) và 2 truy vấn theo đơn (Provenance `target=`, Task gửi cổng `focus=`). Bất biến lấy từ `planCompletion` và route
hoàn tất: ít nhất một chẩn đoán; có thuốc thì có đơn; đơn trỏ tới thuốc còn tồn tại; đơn có chữ ký (Provenance); đơn có việc gửi
cổng. Chỉ báo `{ scanned, gaps: [{ encounterId, missing }] }`, không ghi bù. Nhật ký truy cập: `visit-scan`, `resultCount` = số
lượt thiếu, không id.

| Bằng chứng | Kết quả |
|---|---|
| Bài tích hợp mới (`clinical.test.ts`, "quét lượt khám đã đóng…"): 7 lượt khám thật qua API (đủ có đơn, đủ không đơn, 5 lượt mỗi lượt xóa đúng một loại bản ghi) | 1/1 xanh; báo đúng 5 loại, không báo 2 lượt đủ; bác sĩ 403 |
| `mutations.txt` đột biến 1–5: gỡ từng phép kiểm | mỗi lần bài ĐỎ |
| đột biến 6: route mở cho cả bác sĩ | ĐỎ |
| `typecheck-test.txt`: `pnpm typecheck && pnpm test` | exit 0 |
| `integration.txt`: bộ tích hợp BFF trên Medplum riêng 8503 | 6 tệp, 106 bài xanh |
| `e2e-t2b-1.txt`: `pnpm e2e` trên Vite dev 5590 + BFF 8530 + Medplum 8503 | 13/13, 30/30, 18/18, 14/14 |

Medplum dùng chung 8103 không trả lời trong lúc làm (xem PR #51); mọi bài chạy trên Medplum riêng `phongmach-medplum-qrow`
(8503, `.agents/tasks/q-row-2026-12-17/stack.ps1`).
