# Review độc lập PR #48 (head 37fec34): phản hồi ký thiếu bản ghi đã gắn lượt khám từ trước

Ngày 17/12/2026.

## Câu hỏi

`completedVisit` (`services/bff/src/medplum.ts`) dựng phản hồi ký chỉ từ bản ghi của lần gọi `complete` hiện tại. Trước PR, `loadVisits` lấy mọi Condition, Observation, ClinicalImpression, MedicationRequest và List gắn với Encounter qua `_revinclude`. Câu hỏi: lượt khám có thể mang bản ghi ngoài tập vừa ghi không?

## Kết luận: CÓ xảy ra được [Đã kiểm trong mã]

1. **Định danh có điều kiện phụ thuộc nội dung**, không chỉ phụ thuộc `clientUuid`:
   - Condition: `dx:${code}` (`packages/clinical/src/visit.ts:96`).
   - Observation: `obs:${code}` (`visit.ts:91`).
   - Thuốc: `mr:${i}` (`visit.ts:135`).

   Vì vậy khi sửa chẩn đoán rồi ký lại cùng `clientUuid`, máy chủ tạo Condition mới. Condition cũ không bị xóa.
2. **`clientUuid` gắn với bản nháp:**
   - Sinh một lần ở `apps/clinic-web/src/visit/draft.ts:60` và giữ qua các lần bấm ký (`local/client.ts:481` `opId = draft.clientUuid`).
   - `SyncEngine.enqueue` cập nhật nội dung của mục đã có (`local/sync.ts`, nhánh `existing`).
3. **Sau khi ghi dở, biểu mẫu vẫn sửa được:**
   - Bản ghi được ghi trước; sau đó máy chủ trả 503 `incomplete` (`services/bff/src/routes/clinical.ts:370`), ví dụ khi lô `signed` lỗi hoặc gặp 412 lúc đóng.
   - Giao diện chỉ báo lỗi (`Visit.tsx:158` `setError`). `draft` vẫn trong state, bác sĩ sửa được rồi bấm ký lại.
4. **Đường thứ hai: `clientUuid` khác.** Bác sĩ mở lượt khám ở máy khác hoặc mất bản nháp sau khi ghi dở. Bản nháp mới có `clientUuid` mới, nên mọi bản ghi của lần trước đều nằm ngoài phản hồi.
5. **Không có bước nào khác ghi bản ghi gắn Encounter.** Các nơi dựng tài nguyên `encounter: Encounter/...` chỉ được gọi từ `planCompletion`:
   - `prescription.ts:56`;
   - `vitals.ts:63`;
   - `visit.ts:105/120/149`.

   Condition ở `notes.ts:61` là `problem-list-item` và không gắn Encounter.

Ví dụ: lần ký đầu ghi R50.9 rồi gặp `incomplete`. Bác sĩ sửa thành J02.9 và ký lại. Phản hồi (tờ in ngay sau khi ký) chỉ có J02.9, còn tờ in lại có cả R50.9 lẫn J02.9.

Việc lượt khám còn giữ R50.9 là lỗi có từ trước PR (dữ liệu thừa sau khi sửa). Chỉ phần phản hồi lệch với tờ in lại là do PR gây ra.

## Sửa

`completeVisit` tìm `Encounter?_id=…&_revinclude=…` (giống `loadVisits`) song song với lời ghi đầu, nên không thêm thời gian chờ. Lỗi của lần tìm được bắt ngay.

Sau khi đóng lượt khám:
- Mọi bản ghi tìm thấy đều nằm trong tập vừa ghi: dựng phản hồi như trước.
- Có bản ghi ngoài tập vừa ghi, hoặc lần tìm lỗi: đọc lại bằng `loadVisits` như trước PR.

Lần tìm có thể thấy bản ghi của chính lần ghi này (chạy chồng lên nhau). Những bản ghi đó có trong tập vừa ghi nên không làm hỏng phép so.

Đã kiểm trên Medplum thật (8403): các mục `_revinclude` mang `search.mode: 'include'`.

## Kiểm

- `services/bff/test/unit/complete-response.test.ts`:
  - bài "lượt khám đã có bản ghi từ lần ký trước": đỏ trước khi sửa (phản hồi chỉ có J02.9), xanh sau;
  - bài "không tìm được bản ghi đã gắn lượt khám".
- Đột biến (`mutate-review.py`, `mutations-review.txt`): 8/8 đỏ, gồm "bỏ kiểm bản ghi cũ" và "tìm lỗi thì coi như không có".
- Typecheck và `pnpm test` xanh (`typecheck.txt`, `test.txt`).
- Bài tích hợp `clinical.test.ts` trên Medplum riêng 8403: 28/28 (`review3-integration.txt`).
- `e2e:burst` trên 8403 (bản build mới): đồng bộ 15,0 giây, 14/14, 0 mất, 0 trùng, 0 phản hồi 503/429 (`review3-burst.txt`); trước đó 10,0–15,2 giây.
