# T-EGR (phần BFF) — bằng chứng (17/12/2026)

Lớp duy nhất của BFF gọi ra ngoài là `MedplumClient` (`services/bff/src/medplum.ts`, `MedplumTenants.login`); bộ nối danh tính
là mô phỏng, cổng đơn thuốc là `SimulatedGateway`. Bọc `fetch` của `MedplumClient` bằng `egressFetch` (`src/egress.ts`):

- `EGRESS_ALLOW` (`host[:port]`, phẩy ngăn cách, viết thường). Không đặt: chỉ host của `MEDPLUM_URL`.
- Host ngoài danh sách (kể cả khác cổng) và URL không đọc được: ném `EgressBlockedError` trước khi mở kết nối; log BFF
  `what: egress-blocked` chỉ ghi host (không đường dẫn FHIR, có thể mang id bệnh nhân).
- `EGRESS_ALLOW` không có host của `MEDPLUM_URL`: `loadConfig` ném, BFF không khởi động (`startup-refused.txt`, exit 1).

| Bằng chứng | Kết quả |
|---|---|
| `test/unit/egress.test.ts` (mới) | 5/5 xanh |
| `mutations.txt` đột biến 1: `egressFetch` không kiểm host | 3 bài ĐỎ |
| đột biến 2: không chặn khởi động khi thiếu host của Medplum | 1 bài ĐỎ |
| đột biến 3: `MedplumClient` không đi qua `egressFetch` | 1 bài ĐỎ |
| `typecheck-test.txt`: `pnpm typecheck && pnpm test` | exit 0 (BFF 220 bài) |
| `integration.txt`: bộ tích hợp BFF trên Medplum riêng 8503 | 6 tệp, 105 bài xanh |
| `e2e-egr-1.txt`: `pnpm e2e` (BFF chạy với danh sách mặc định) | 13/13, 30/30, 18/18, 14/14 |
| `startup-refused.txt`: `EGRESS_ALLOW=cong.example.vn` | BFF thoát mã 1 với thông báo rõ |

Ngoài phạm vi (T-EGR-2): Medplum tự gọi ra ngoài (HIBP F2, kiểm tra phiên bản F7) cần mạng nội bộ + proxy egress ở Compose. Các
script dev (`seed`, `medplum-admin`, `tenant`) tạo `MedplumClient` riêng và không đi qua lớp này: chúng không chạy trong BFF.
