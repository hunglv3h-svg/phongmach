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

## 3. Sau khi sửa (được duyệt 16/12/2026; `SYNC_CONCURRENCY = 4`)

Kiểm thử đơn vị: 2 bài mới trong `sync.test.ts` ("gửi song song có giới hạn (SYNC-PAR)"); 3 bài cũ giả định gửi tuần tự được chỉnh
(Web Locks chờ cả hai mục đang bay; hai bài "hẹn lượt sau" đặt `concurrency: 1` vì kịch bản của chúng cần thứ tự tuần tự; bài đăng xuất
ở `useLocalStore.test.tsx` dùng `SYNC_CONCURRENCY + 2` mục). Đột biến (`mutations.txt`, `mutate.py`): 6/6 đỏ.
`pnpm typecheck` và `pnpm test` xanh (`typecheck.txt`, `test.txt`).

`pnpm e2e:burst` 3 lần (bản build, BFF 8121, giao diện 4184, Medplum dùng chung 8103):

| Lần | Hạt giống | Đồng bộ | Kết quả | Lời ghi đồng thời | Tổng phục vụ lời ghi | `complete` trung vị |
|---|---|---|---|---|---|---|
| 1 | 494019875 | 105,6 s | ✗ 13/14 | 4 | 413,9 s | 4 543 ms |
| 2 | 645214399 | 120,1 s | ✗ 13/14 | 4 | 465,7 s | 6 030 ms |
| 3 | 200460627 | **60,0 s** | ✓ 14/14 | 4 | 227,8 s | 3 928 ms |

Cả 3 lần: 40/40 lượt khám, 200 lời ghi, 0 gửi lại, 0 phản hồi 503 và 429, 0 mất, 0 trùng, số thứ tự 1–40 liền nhau.

Nhận xét:
- Gửi song song làm thời gian giảm từ 115–203 giây xuống 60–120 giây, nhưng **chưa đạt ở cả 3 lần**. Medplum là nút thắt: mỗi lời ghi
  chậm đi 2–3 lần khi 4 lời chạy cùng lúc (tổng thời gian phục vụ 228–466 giây so với 164 giây khi gửi tuần tự).
- Số đo bị nhiễu nặng: trong lúc đo, máy có các container ttchgis (camsim ~70% CPU mỗi cái), stack `phongmach-medplum-t640`, và một
  phiên khác (worktree `metrics-t6-40-m0-1-2e4f06`) chạy `e2e:burst` trên **cùng Medplum 8103**. Docker có 8 CPU.
- Thử 8 lời cùng lúc (`burst-k8-experiment*.txt`, sửa tạm, không commit): tệ hơn hẳn. `complete` trung vị 37 giây; sau 170/200 lời ghi
  thì 2 lời (`POST /api/queue`, `POST /api/visits/:id/complete`) treo ở Medplum 17 phút không trả lời, nên đồng bộ đứng (cấp số tuần tự
  nên mọi lượt sau chờ). Đã dừng tay. Không có giao dịch Postgres nào treo; nguyên nhân treo chưa rõ.
- Phát hiện kèm theo (có từ trước, không do SYNC-PAR): `send` trong trình duyệt không có thời hạn, nên một lời ghi treo ở máy chủ làm
  đồng bộ đứng mãi (khi gửi tuần tự cũng vậy).

Hồi quy sau khi sửa: `pnpm e2e:cycles` đạt 14/14 (hạt giống 2452710423, 20 chu kỳ, 0 mất, 0 trùng; `cycles.txt`);
`pnpm e2e` trên bản build (BFF 8122, preview 4185, `run-e2e.ps1`) đạt cả bốn bài, bài cuối 14/14 (`e2e.txt`).

## 4. Bỏ bước đọc lại trong `complete` và đo trên Medplum riêng (duyệt 16/12/2026)

Gộp `List` vào lô `signed` KHÔNG làm: Provenance và Task phải trỏ `List` bằng `urn:uuid:` trong một lô không nguyên tử (F11), mục `List`
lỗi thì hai mục kia trỏ tới id không tồn tại và gửi lại không sửa được. Chỉ làm bước an toàn: `completeVisit` dựng phản hồi bằng
`completedVisit` từ chính các bản ghi Medplum trả về khi ghi (cùng `toVisitSummary`), thiếu bản ghi nào thì đọc lại như trước.
Bài tích hợp `clinical.test.ts` so phản hồi dựng sẵn với phản hồi đọc lại (lần gửi lại); đột biến 3/3 đỏ (`mutations-bff.txt`).

Medplum riêng `phongmach-medplum-syncpar` (cổng 8403, `start-medplum.ps1`, volume mới), cùng máy, máy vẫn có container ttchgis chạy.
Sau khi rebase lên `origin/feat/t6-40` mới (đã gộp `main`):

| Lần | Hạt giống | Đồng bộ | Kết quả | `complete` trung vị | Tổng phục vụ lời ghi |
|---|---|---|---|---|---|
| 1 | 1784359176 | **11,1 s** | ✓ 14/14 | 582 ms | 40,7 s |
| 2 | 1943516678 | **15,2 s** | ✓ 14/14 | 806 ms | 55,8 s |
| 3 | 2543424143 | **10,0 s** | ✓ 14/14 | 524 ms | 36,6 s |

Cả 3 lần: 200 lời ghi, 0 gửi lại, 0 phản hồi 503 và 429, 0 mất, 0 trùng (`final-burst-run*.txt`, `final-run*-bff-timing.txt`).
Trước khi rebase cũng 3 lần 11,3 / 16,4 / 10,5 s (`private-burst-run*.txt`).

Đối chứng mã cũ (gửi tuần tự, mã ở `25fc221`) trên cùng stack riêng: **24,7 s**, đạt 14/14 (hạt giống 3120868955,
`private-baseline-sequential.txt`). SYNC-PAR rút khoảng 2 lần so với mã cũ trên cùng stack (24,7 → 10–15 s).

Sửa kết luận (17/12/2026, khi gộp `main`): bản trước ghi "mức 115–203 s ở T6-40 chủ yếu do Medplum dùng chung 8103". Không đứng vững:
PR #47 đo cùng mã cũ trên một stack riêng khác được 66–425 s (p50 261,6 s), gấp 3–17 lần con số 24,7 s ở đây. Lần chạy sau review
cũng thấy cùng mã SYNC-PAR 11,8 s khi máy rảnh và 46,6 s khi container của dự án khác chiếm CPU (`review-nits-docker-load.txt`,
mọi endpoint chậm đều 3–4 lần). Nghi tải chung của máy dev là yếu tố lớn [Suy luận]; chưa đo tải máy song song với từng lần chạy nên
chưa tách được phần của tải máy và phần của Medplum 8103.

Hồi quy trên mã đã rebase (Medplum dùng chung 8103): `pnpm e2e:cycles` 14/14 (hạt giống 4204611069, `cycles.txt`); `pnpm e2e`
13/13, 30/30, 18/18, 14/14 (`e2e.txt`); `pnpm typecheck`, `pnpm test` xanh; đột biến bộ lập lịch 6/6 đỏ.

Còn mở: `send` trong trình duyệt không có thời hạn (lời ghi treo ở máy chủ làm đồng bộ đứng mãi, có từ trước); thời gian đồng bộ biến
thiên mạnh theo tải máy dev (xem đoạn sửa kết luận ở trên), chưa đo được tách bạch.
