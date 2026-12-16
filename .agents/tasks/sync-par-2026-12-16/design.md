# SYNC-PAR — đo trước khi sửa và đề xuất thiết kế (16/12/2026)

Nhánh `feat/sync-par` xếp chồng trên `feat/t6-40` (PR #46 chưa merge).

## 1. Đo trước khi sửa

`pnpm e2e:burst` một lần (hạt giống 1548971556, BFF 8121, giao diện 4184), có gắn đo tạm vào `completeVisit`
(bản vá: `complete-steps-instrumentation.diff.txt`, không commit vào mã). Kết quả: đồng bộ **168,8 giây**, 200 lời ghi,
0 gửi lại, 0 503/429, nhiều nhất 1 lời ghi một lúc. Máy đang chạy song song các container diễn tập của dự án khác
(ttchgis), nên số đo dao động như ở T6-40 (115–203 giây).

Thời gian phục vụ lời ghi (`measure-before-bff-timing.txt`), tổng 164 giây:

| Đường | n | trung vị | tổng |
|---|---|---|---|
| `POST /visits/:id/complete` | 40 | 1 724 ms | 118,3 s |
| `POST /visits/:id/open` | 40 | 334 ms | 16,1 s |
| `POST /queue` | 40 | 314 ms | 14,3 s |
| `POST /patients` | 40 | 198 ms | 10,5 s |
| `POST /prescriptions/:id/printed` | 40 | 98 ms | 4,9 s |

Tách `complete` theo bước ghi Medplum (`measure-before-complete-steps.txt`, tổng 111,6 s):

| Bước | trung vị | p90 | tổng | % |
|---|---|---|---|---|
| đọc Encounter | 39 ms | 116 ms | 3,6 s | 3 |
| lô `records` (7 mục tạo có điều kiện: Condition, Observation, ClinicalImpression, MedicationRequest…) | 904 ms | 3 732 ms | 56,0 s | 50 |
| tạo `List` đơn thuốc | 172 ms | 516 ms | 19,5 s | 17 |
| lô `signed` (2 mục: Provenance, Task) | 235 ms | 1 201 ms | 16,1 s | 14 |
| đóng Encounter (`If-Match`) | 84 ms | 394 ms | 6,6 s | 6 |
| đọc lại lượt khám (`loadVisits`, revinclude) | 126 ms | 500 ms | 9,7 s | 9 |

Nhận xét:
- Không có bước nào "hỏng": lô `records` chậm vì mỗi mục là một lời tạo có điều kiện (tìm rồi ghi) chạy tuần tự trong Medplum.
  Đuôi dài (p90 gấp 4 trung vị) là do máy bận, không do mã.
- Dù `complete` về 0, bốn loại lời ghi còn lại vẫn tốn ~46 s tuần tự. **Chỉ rút `complete` không đủ 60 giây**; phải gửi song song.
- Cắt bước trong `complete` (gộp `List` với `signed`, bỏ `loadVisits`) đụng thứ tự ghi F11/F13 và hợp đồng phản hồi; lợi ~25%.
  Đề xuất để làm sau, chỉ khi song song chưa đủ.

## 2. Đề xuất thiết kế (chờ chủ dự án duyệt)

`deps` hiện tại đã là các chuỗi theo lượt khám: `patient → checkin → open → complete → printed` (`client.ts` 361, 406, 481,
505). Hai lượt khám khác nhau không phụ thuộc nhau, trừ khi cùng bệnh nhân (khi đó `checkin` phụ thuộc mục `patient`, đã có trong `deps`).

Đổi trong `SyncEngine.runOnce` (chỉ ở đó):

1. **Bộ lập lịch có giới hạn**: thay vòng `for … await send()` bằng một vòng "lấp chỗ": còn chỗ (ít hơn `CONCURRENCY` lời ghi
   đang bay) thì lấy mục sẵn sàng có `seq` nhỏ nhất (cùng điều kiện như hôm nay: chưa thử trong lượt, không terminal/không ATTENTION,
   `nextAt`, `depState = ready`, `resolveIds` đủ) rồi gửi; mỗi lời xong thì xử lý kết quả **y hệt** hôm nay (commit `done` + effects /
   `retry` / ATTENTION) và lấp chỗ tiếp. `CONCURRENCY = 4` (hằng số, tham số `opts.concurrency` cho kiểm thử).
2. **`checkin` giữ tuần tự theo `seq`** trên toàn hàng đợi: không gửi `checkin` khi còn một `checkin` khác đang bay hoặc một `checkin`
   có `seq` nhỏ hơn còn chờ gửi trong lượt này. Lý do: BFF giữ số tạm khi số đó ≤ số kế tiếp (`checkIn`, OFF-2); cấp số song song sẽ
   tranh số, đổi thứ tự số so với giờ đến và có thể hết `CHECK_IN_ATTEMPTS` (503). Bước kiểm 8 của bài burst ("40 số liền nhau") giữ được.
3. **Dừng**: gặp `network` hoặc `paused` (401) hoặc phiên đổi / bộ máy dừng thì không khởi động lời mới; các lời đang bay chạy hết và
   ghi kết quả của chính nó như hôm nay (lời đang bay đã rời máy, nên ghi `retry` cho nó là đúng như khi gửi tuần tự mất mạng giữa chừng).
   `settleFocus`, `refreshCounts`, `schedule` chỉ chạy sau khi mọi lời đang bay đã xong.
4. **Bất biến giữ nguyên**:
   - Không mất: mỗi mục chỉ đổi trạng thái qua đúng các commit hiện có; mục chưa gửi vẫn `pending`.
   - Không trùng: mỗi mục gửi nhiều nhất một lần trong một lượt (tập `tried` đặt trước khi gửi); máy chủ vẫn chống trùng bằng `clientUuid`.
   - Thứ tự trong chuỗi: mục chỉ gửi khi mọi `deps` đã `done` (đúng `depState`), nên trong một lượt khám vẫn tuần tự.
   - Web Locks: cả lượt (kể cả mọi lời đang bay) vẫn nằm trong `locks.request(lockName, runOnce)`; một tab gửi; `closeAfterSync`
     vẫn chờ được hết.
   - `emit({ sending })`: đổi thành mục mới nhất đang bay (hoặc `undefined` khi hết) — chỉ dùng để hiển thị.
5. **Kiểm**: đơn vị cho bộ lập lịch (giới hạn K lời đang bay, thứ tự trong chuỗi, `checkin` tuần tự, mất mạng giữa chừng không mở lời
   mới và không mất mục, 401 dừng), đột biến cho chốt không mất / không trùng (bỏ `tried`, bỏ kiểm `depState`, bỏ chặn `checkin`);
   `pnpm e2e:burst` 3 lần, `pnpm e2e:cycles`, `pnpm e2e`.

Rủi ro: Medplum dùng chung một tiến trình Node; nếu nó đã bão hòa CPU thì song song 4 có thể chỉ được ~2–3 lần. Khi đó bước sau là
cắt bước trong `complete` (mục 1) — sẽ hỏi lại trước khi làm vì đụng F11/F13.
