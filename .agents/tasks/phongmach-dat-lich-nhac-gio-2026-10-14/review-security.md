# Đăng ký khám từ xa với ETA và nhắc giờ mô phỏng

Thay đổi mở rộng hàng chờ bằng lượt `planned`, check-in tại quầy, đánh dấu chưa có mặt, ETA theo chuyên khoa và bản xem trước SMS/Zalo. Cách triển khai tái sử dụng cấp số idempotent, giữ Medplum sau BFF, lấy tenant từ phiên đã ký và dùng cập nhật có điều kiện cho các chuyển trạng thái đơn. Finding chặn của vòng trước — client có thể tự nâng lượt từ xa thành `urgent` — đã được đóng bằng cưỡng chế `appointment` ở BFF và một integration test mutation đã đỏ khi khôi phục hành vi lỗi. Không còn finding chặn trong phạm vi bất biến an toàn, kiến trúc và quyền riêng tư được yêu cầu.

Watch for: không có finding mới hoặc finding cũ chưa xử lý; phạm vi M0 vẫn cố ý chỉ xem trước SMS/Zalo, không phát tin thật.

**Verdict**: APPROVED

## High-level view

Luồng từ xa dùng chung `POST /api/queue` để giữ `clientUuid` và conditional create; check-in, no-show và preview đều nằm trong BFF. Store được chọn từ `req.session.tenant` sau xác minh JWT, không từ body, query hay path.

Mọi response có dữ liệu hoặc xác nhận thành công chờ `ctx.record(...)`. Bốn audit action mới chỉ nhận id/count; preview đọc ngữ cảnh tối thiểu, lọc tên bằng `zaloField` và che recipient bằng `maskPhone`.

Đăng ký dùng `createResourceIfNoneExist`; các chuyển trạng thái là update một resource với `If-Match`, đổi precondition failure thành 409 thay vì dựa vào rollback. Web mới chỉ gọi `/api`, không import Medplum, và công khai cả trạng thái mô phỏng lẫn giả định ETA một bác sĩ mỗi chuyên khoa.

`verification.md` có bằng chứng typecheck, unit, build, integration mục tiêu và E2E thật. Review này chỉ đọc code/diff, grep các ranh giới bắt buộc và xác nhận worktree sạch; không chạy lại suite.

<details>
<summary>Issues (0)</summary>

Không có concern cần hành động trong phạm vi review này.

</details>

<details><summary>Details</summary>

## Ranh giới BFF, tenant và quyền ưu tiên từ xa

`RemoteRegister`, hàng chờ và dialog preview gọi bốn method trong `api.ts`, tất cả trỏ tới `/api`. Grep toàn `apps/clinic-web` trả 0 import `@medplum/*`; hai file UI mới chỉ import type từ package dùng chung, còn nhãn và phép tính tuổi runtime nằm trong `queue/labels.ts`. Runtime import còn lại trong `Queue.tsx` đã có trên `main`, không do diff này thêm.

Hook `requireSession` xác minh JWT trước route; `ctx.store(req)` và branding của preview đều dùng `req.session!.tenant`. Không route mới nào nhận tenant từ request. Nhánh remote cưỡng chế `const priority = remote ? 'appointment' : body.priority`, nên phụ tá gửi `priority:'urgent'` vẫn tạo Encounter `appointment`; test đọc lại resource Medplum đã đỏ khi khôi phục hành vi tin client.

## Audit fail-closed và allow-list nội dung nhắc

Đăng ký ghi `remote-register` trước khi làm giàu/trả item; check-in/no-show ghi trước `{ok:true}`; preview ghi `reminder-preview` trước cả hai nhánh response. Tất cả đều `await ctx.record`, và union `AuditAction` chứa đủ `remote-register`, `remote-arrive`, `remote-no-show`, `reminder-preview`; payload audit chỉ có id/count.

`reminderContext` chỉ đọc Encounter và Patient rồi giữ id, họ tên, SĐT; preview từ chối item ngoài `plannableVisits`. `reminderMessage` chỉ nhận tên phòng khám, tên khách tùy chọn, số thứ tự, ETA và milestone; chuỗi tên qua `zaloField`, recipient qua `maskPhone`, không có trường chẩn đoán, triệu chứng, lý do khám hay thuốc.

Integration khẳng định audit mới không chứa SĐT, họ bệnh nhân hoặc nội dung tin. Test logger hiện có chặn query, CCCD, tên, token và Bearer; mutation riêng bảo vệ `zaloField`/`maskPhone`; E2E kiểm preview không xuất hiện mã chẩn đoán, thuốc hay triệu chứng.

## Conditional create và optimistic concurrency thay rollback

`checkIn` tìm replay theo `clientUuid` và gọi `createResourceIfNoneExist` theo `visitCode`; nhánh remote không thêm `PUT` theo id client. Test gửi lại cùng UUID xác nhận cùng id/số với `created:false`.

`arriveRemote`, `markNoShow` và `cancelVisit` mỗi lần chỉ gọi một `updateResource(..., ifMatch(enc))`; xung đột phiên bản trở thành 409. Không thao tác mới nào dùng transaction nhiều mục hay giả định rollback, và chuyển `planned → arrived` giữ `origin`, reminder state cùng `period.start`.

## Nhãn mô phỏng và bằng chứng vòng sửa

Nút và dialog đều ghi `MÔ PHỎNG`; `DemoBanner` và `Scope.tsx` liệt kê SMS/Zalo là chỉ xem trước. Trang Phạm vi nêu ETA thô và điều kiện một bác sĩ hoạt động tuần tự mỗi chuyên khoa; Zalo thật, sender và worker nền vẫn là ranh giới M1 đã chốt trong thiết kế.

`verification.md` ghi typecheck xanh 8/8 gói, unit xanh, `remote.test.ts` 10/10 và E2E 29/29 ở vòng có thay đổi UI. Mutation finding cũ làm đỏ đúng assertion `urgent → appointment`; bảng mutation còn có no-PII audit, `zaloField`, `maskPhone`, idempotence và chặn preview sai trạng thái. Không suite nào được chạy lại trong review này.

</details>

<details>
<summary>File map</summary>

- `README.md` — cập nhật giới hạn và phạm vi remote/nhắc giờ.
- `apps/clinic-web/e2e/visit.mjs` — thêm luồng remote, no-show, preview và assertion nhãn.
- `apps/clinic-web/src/api.ts` — thêm hợp đồng `/api` cho đăng ký, arrive, no-show và preview.
- `apps/clinic-web/src/components/DemoBanner.tsx` — công khai nhắc SMS/Zalo chỉ xem trước.
- `apps/clinic-web/src/components/PatientDetail.tsx` — gắn form đăng ký từ xa vào tiếp đón.
- `apps/clinic-web/src/components/Queue.tsx` — hiển thị planned/no-show/ETA và thao tác điều phối.
- `apps/clinic-web/src/components/Scope.tsx` — mô tả phần thật, mô phỏng và giả định ETA.
- `apps/clinic-web/src/format.ts` — thêm nhãn audit action mới.
- `apps/clinic-web/src/queue/ReminderPreview.tsx` — dialog preview có nhãn mô phỏng.
- `apps/clinic-web/src/queue/RemoteRegister.tsx` — form cấp số và ETA từ xa.
- `apps/clinic-web/src/queue/labels.ts` — nhãn và logic hiển thị web-local.
- `docs/ke-hoach-trien-khai.md` — cập nhật kế hoạch và trạng thái tính năng.
- `packages/clinical/src/dto.ts` — mở rộng DTO hàng chờ và trạng thái remote.
- `packages/clinical/src/eta.ts` — tính số người trước cùng chuyên khoa và ETA hai lớp.
- `packages/clinical/src/index.ts` — xuất API miền mới.
- `packages/clinical/src/queue.ts` — dựng Encounter planned, ánh xạ trạng thái và sort recall.
- `packages/clinical/src/reminder.ts` — mẫu tin, chống spam và reminder state.
- `packages/clinical/test/eta.test.ts` — phủ công thức ETA và ranh giới chuyên khoa.
- `packages/clinical/test/queue.remote.test.ts` — phủ origin, planned và thứ tự quay lại.
- `packages/clinical/test/reminder.test.ts` — phủ lọc nội dung, che số và chống spam.
- `packages/fhir-vn-model/src/identifiers.ts` — thêm extension remote/reminder.
- `services/bff/src/audit.ts` — thêm audit action.
- `services/bff/src/medplum.ts` — persistence remote, no-show, p50 và reminder context.
- `services/bff/src/routes/clinical.ts` — route, ETA enrichment và preview.
- `services/bff/src/store.ts` — mở rộng hợp đồng store.
- `services/bff/test/integration/remote.test.ts` — integration thật và kiểm audit/PII.
- `services/bff/test/unit/helpers.ts` — cập nhật fake store.

Full diff: `git -C "d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio" diff main...feat/dat-lich-nhac-gio`.

</details>
