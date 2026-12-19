# Trạng thái chức năng PHONGMACH — đã làm gì, còn phải làm gì

> **Xác minh sâu theo code tại commit `1d2eb63349659a2123b19e81b5667c35c8be3fdd` ngày 2026-10-13.**
> Mỗi ô ✅/🟡/🔧/⬜ dưới đây đã được đối chiếu trực tiếp với mã nguồn (tên file/hàm ghi ở cột Ghi chú),
> không chỉ chép lại từ tài liệu. Bất biến "web không import `@medplum/*`" đã kiểm: 0 import trong `apps/clinic-web/src`.
>
> Bản đầu: 13/10/2026. Bảng này **tổng hợp** trạng thái chức năng của toàn bộ phần mềm,
> gom từ các chỗ rải rác trong `docs/ke-hoach-trien-khai.md` (mục 5.2, 5.6–5.9, 6, 7, 8),
> `README.md` và trang "Phạm vi" trong ứng dụng, thành một chỗ dễ liếc. Mỗi dòng dẫn nguồn
> về tài liệu gốc; khi có mâu thuẫn, **tài liệu gốc là đúng**, hãy sửa bảng này cho khớp.
>
> Đây là bảng **chức năng** (phần mềm làm được gì), KHÁC với **tiêu chí nghiệm thu**
> (M0-1…M0-6, đo chất lượng/hiệu năng — xem `ke-hoach-trien-khai.md` mục 5.3). Theo quyết
> định của chủ dự án: **hoàn chỉnh đầy đủ chức năng trước, rồi mới làm phần tiêu chí nghiệm thu.**
>
> Cập nhật 17/10/2026 theo commit `ae1f908`: dòng xác thực nhân viên, OTP qua SMS và hạn mức FHIR đã đối chiếu lại với mã ở
> commit đó (T-IDP ở PR #26, T-QUOTA ở PR #25). Các dòng khác giữ kết quả xác minh ngày 13/10.
>
> **Bổ sung 04/11/2026 (đối chiếu code tại commit `2bd557f`):** thêm các chức năng theo tài liệu quy trình phòng khám v1.1
> (QT11): chỉ định, thủ thuật, kho và giá, thu tiền tại quầy, lịch hẹn, sổ khám, doanh thu. Mốc "M1 (đề xuất)" lấy từ
> `ke-hoach-trien-khai.md` mục 6.4, **chưa chốt** (Q23).
>
> **Cập nhật 11/12/2026 (đối chiếu code tại `origin/main` = `8053a29`, cùng `gh pr list --state all` và `git`):** T-TEN (PR #32),
> T-SEC0 (PR #33), đăng ký khám từ xa và nhắc giờ chờ mô phỏng (PR #35), M0-6 (PR #36) đã vào `main`; các dòng của chúng đối
> chiếu với mã ở `8053a29`. Chức năng có bản sửa nằm ở PR còn mở (#30, #34) chỉ ghi số PR và mã việc; trạng thái của PR đó xem
> bảng 11.3 của `ke-hoach-trien-khai.md`. Mục "Tiến độ M0 / việc tiếp theo" nằm ngay sau phần ký hiệu.
>
> **Cập nhật 16/12/2026 (`origin/main` = `a29a82e`, cùng `gh pr list --state all` và `git`):** M0-S3.5c (PR #30, kèm #31 của
> T-IDEM-2a) và OFF-8-R3 (PR #34) đã vào `main` ngày 13/12/2026; các ghi chú "chưa vào `main`" của chúng ở bảng 5 và 10 đã sửa theo.
> #43 và #44 (OUTBOX-NOW) vào `main` ngày 16/12/2026 (`origin/main` = `8db14ea`, sau cả #41 PR30-NITS và #46 T6-40). #46 (T6-40) cũng vào `main` cùng ngày (`8db14ea`). Tên hàm trong các ghi chú đó đã kiểm có mặt ở `a29a82e` bằng grep; không đọc lại toàn bộ mã.
>
> **Bổ sung 17/12/2026 (`origin/main` = `e6ac018`, `gh pr list`):** PR #47 (đo lại T6-40 trên stack Medplum riêng, chuẩn bị M0-1) và #49 (container demo khởi động không cần mạng) đã vào `main`. SYNC-PAR có PR #48 (CI xanh, chờ duyệt): `pnpm e2e:burst` 10,0–15,2 giây trên Medplum riêng; số đo này **chưa vào `main`**.

## Ký hiệu trạng thái

| Ký hiệu | Nghĩa |
|---|---|
| ✅ | **Đã làm thật** — chạy thật trên Medplum, có kiểm thử |
| 🟡 | **Mô phỏng (có nhãn trên màn hình)** — demo được nhưng chưa nối hệ thật |
| 🔧 | **Làm một phần** — có phần lõi, còn thiếu một số nhánh (ghi rõ ở cột Ghi chú) |
| ⬜ | **Chưa làm** |

Cột **Mốc**: M0 = MVP trình nhà đầu tư (hạn 13/11/2026); M1 = pilot (đến 03/2027);
GĐ2 = 04–07/2027; GĐ3 = 08–12/2027. Nguồn mốc: `ke-hoach-trien-khai.md` mục 5–8.

## Tiến độ M0 / việc tiếp theo

Trích từ bảng 11.3 của `ke-hoach-trien-khai.md`, là **nguồn trạng thái duy nhất**: các việc M0 và năm việc tiếp theo của
`.agents/tasks/project-status-next-5-tasks.md` (mục 5), theo cùng mã việc. Khi hai bảng lệch nhau, bảng 11.3 đúng.
Cập nhật 17/12/2026, `origin/main` = `e6ac018`.

Ký hiệu của **bảng này** theo bảng 11.3, khác với ký hiệu chức năng ở trên: **✅ DONE** = PR đã vào `main` (kèm ngày và
commit merge), 🔍 = có PR, chờ duyệt, 🚧 = bị chặn, ⏳ = chưa làm và làm được ngay, 👤 = việc của người. Ở bảng này ✅ DONE
không có nghĩa "chức năng chạy thật, có kiểm thử"; nghĩa đó chỉ dùng ở các bảng chức năng từ mục 1.

| Mã việc (11.3) | Việc | Trạng thái | PR | Ghi chú |
|---|---|---|---|---|
| DAT-LICH | Đăng ký khám từ xa, giữ chỗ nhẹ, giờ khám ước tính, xem trước nhắc giờ SMS/Zalo (mô phỏng) | ✅ DONE 11/12/2026 (`a18d568`); e2e S1 vào `main` ở #38 (14/12/2026, `93dbfcf`) | #35, #38 | Việc 2 (11/12/2026, stack Medplum riêng): `pnpm e2e` trên bản build 73/73 xanh (gồm ca âm S1 mới ở `e2e:visit` bước 28), integration 105/105, test 719/719. Ca âm S1 (phụ tá gửi `remote:true, priority:'urgent'`) đỏ khi tạm gỡ bản sửa `aa83069`, xanh khi khôi phục. Nhắc giờ: **chủ dự án đã duyệt (11/12/2026) giữ mô phỏng cho M0, không nối worker (`reminder-send` chưa có đường gửi, để cho M1)**. Bằng chứng: `.agents/tasks/phongmach-dat-lich-e2e-s1-2026-12-11/` |
| M0-6 | Diễn tập tự động, kịch bản 10 phút, checklist máy dự phòng | ✅ DONE phần code 11/12/2026 (`8053a29`); 👤 phần còn lại | #36 | `pnpm demo:rehearsal` chạy ở CI (job e2e), đạt 25/25 bước ở [lần chạy 48812974685](https://github.com/hunglv3h-svg/phongmach/actions/runs/48812974685); lần gần nhất trên `main` (`a29a82e`, 14/12/2026) cũng 25/25 ([lần chạy 49267685975](https://github.com/hunglv3h-svg/phongmach/actions/runs/49267685975)). Video dự phòng chưa có; diễn tập hai lần với người và máy dự phòng vật lý là việc của người |
| M0-S3.5c | Hai bản sửa của lát 5 | ✅ DONE 13/12/2026 (`d79d14e`) | #30 | Ba điểm nhỏ của review #30: PR30-NITS, #41, merge 16/12/2026 (`400c703`) |
| PR30-NITS | Ba điểm nhỏ của review PR #30 | ✅ DONE 16/12/2026 (`400c703`) | #41 | |
| OFF-8-R3 | 401 đúng lúc ký làm kho đóng trước khi kịp chuyển mục | ✅ DONE 13/12/2026 (`b07b097`) | #34 | Hai điểm LOW còn lại của review #34: #43, merge 16/12/2026 (`ce598d1`) |
| OUTBOX-NOW | Mang hai bản sửa ứng dụng của PR #39: đơn mới ký được gửi ngay theo giờ máy chủ; hàng chờ trên máy không hiện lại "Đang chờ" cho lượt vừa khám | ✅ DONE 16/12/2026 (`6c48a00`) | #44 | Thay cho #39 (bước 9 và tài liệu của #39 không mang sang). Bằng chứng: CI của PR #44 xanh cả 4 job ([lần chạy 49781113936](https://github.com/hunglv3h-svg/phongmach/actions/runs/49781113936)); ghi chép kiểm chứng chi tiết (đột biến, kiểm thử tích hợp) chỉ có ở máy cục bộ, không có trong kho |
| M0-1 | Phiên thử 3 bác sĩ thật, đo p50/p90 | 👤 Chưa đo; công cụ sẵn sàng (diễn tập 11/11 ngày 16/12/2026), kịch bản 1 trang `docs/phien-thu/kich-ban-1-trang.md` | #47 (merge 17/12/2026, `e6ac018`) | Việc 4 |
| T6-40 | Đo vế "đồng bộ 40 ca ≤ 60 giây" của T6 | ✅ DONE 16/12/2026 (`8db14ea`), không đạt 60 giây. Đo 16/12/2026: 114,9–202,9 giây (stack dùng chung, 3 lần) và 66,4–424,6 giây, p50 261,6 (stack riêng, 5 lần), không đạt 60 giây; 0 mất, 0 trùng; đột biến mất/trùng đều đỏ (PR #47, merge 17/12/2026, `e6ac018`) | #46, #47 | Việc 4. Việc tiếp theo: SYNC-PAR (PR #48, chờ duyệt) |
| SYNC-PAR | Gửi song song có giới hạn để đồng bộ dồn 40 lượt khám ≤ 60 giây (vế 2 của T6) | 🔍 Chờ duyệt | #48 | Gửi song song tối đa 4 lời ghi, cấp số vẫn tuần tự theo `seq` (`sync.ts`); `complete` bỏ bước đọc lại cuối, không đổi thứ tự ghi F11/F13 (`medplum.ts`). `pnpm e2e:burst` 3 lần trên Medplum riêng 8403: **11,1 / 15,2 / 10,0 giây**, cả 3 lần 14/14, 0 mất, 0 trùng, 0 phản hồi 503/429; trên Medplum dùng chung 8103: 105,6 / 120,1 / 60,0 giây. Đột biến bộ lập lịch 6/6 đỏ, phản hồi dựng sẵn 3/3 đỏ. Sau review (17/12/2026): mục cấp số không bao giờ gửi được (mục trước được đánh dấu đã xử lý) không còn chặn cấp số sau (`mayGo`); đọc bệnh nhân lỗi lúc ký thì đọc lại lượt khám như trước và không để lỗi không ai bắt làm BFF dừng; chẩn đoán theo thứ tự bác sĩ nhập ở mọi đường đọc (`diagnosisViews`: phản hồi ký, in lại, lịch sử, gói gửi cổng), tờ in ngay sau khi ký khớp tờ in lại và tờ in khi mất mạng; `e2e:burst` 11,8 giây khi máy rảnh, 46,6 giây khi máy tải nặng (container dự án khác chiếm CPU), 14/14, 0 mất, 0 trùng. Còn mở: `send` trong trình duyệt không có thời hạn, một lời ghi treo làm đồng bộ đứng mãi (có từ trước); mục của lượt khám bị bỏ lại sau khi "đánh dấu đã xử lý" mục bệnh nhân kẹt ở "chờ gửi" mãi (có từ trước, chờ chủ dự án quyết) |
| GO-1311 | Họp đi/không đi 13/11, gói bằng chứng T1–T10 | 👤 | — | Việc 3: gói bằng chứng lập 16/12/2026 ở `.agents/tasks/goi-bang-chung-go-1311.md`; kho không có biên bản họp |
| Q-ROW | Chữa gốc chuyện dòng hàng chờ bị dựng lại liên tục | ✅ DONE 18/12/2026 (`dc73215`): dòng hàng chờ khóa theo `clientUuid` của lần cấp số | #51 | Việc 5 |
| T-IDEM-2a | Phần nhỏ còn lại sau PR #14 (429, "Mất mạng" khi 5xx, log) | ✅ DONE 13/12/2026 (`d79d14e`, vào cùng #30) | #31 qua #30 | Việc 5 |
| T-IDEM-2b | Bộ quét lượt khám đã đóng mà thiếu bản ghi | ✅ DONE 18/12/2026 (`41a6b2b`): route quét chỉ owner, chỉ báo | #52 | Việc 5 |
| T-EGR | Kiểm soát kết nối ra ngoài (egress), phần BFF | ✅ DONE 18/12/2026 (`5ac50fb`): `EGRESS_ALLOW`, chặn mặc định | #53 | Việc 5 |
| T-EGR-2 | Kiểm soát kết nối ra ngoài, phần Medplum (proxy egress ở Compose, F2, F7) | ✅ Xanh cục bộ 18/12/2026, chờ CI và merge: mạng internal + proxy squid, allowlist chỉ HIBP, chặn kiểm tra phiên bản | #54 | Việc 5 |
| T-APPT | Lịch hẹn và danh sách đến hẹn | 🔍 Chờ duyệt | #PRNUM | Lịch hẹn thật, danh sách đến hẹn để nhắc tay, cấp số tự gắn ưu tiên |
| T-TEN | Cấp phòng khám đầy đủ | ✅ DONE 07/12/2026 (`9b86ed0`) | #32 | |
| T-SEC0 | Vô hiệu tài khoản mặc định, quản lý bí mật | ✅ DONE 07/12/2026 (`cd12c7f`) | #33 | Stack Medplum dev dùng chung đã đổi siêu quản trị bằng `secure-admin.mjs` ngày 11/12/2026 (`check-security.mjs` 3/3) |

Việc 1 trong năm việc (đưa hai nhánh đã review lên PR) không có mã ở bảng 11.3; nó xong khi #35 và #36 vào `main` ngày 11/12/2026.

---

## 1. Tiếp đón & hàng chờ

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Tìm bệnh nhân: SĐT, 4 số cuối, CCCD, tên không dấu | ✅ | M0 | `services/bff/src/medplum.ts` `searchPatients` (5 nhánh: cccd/phone/phone-fragment/name/name+number) + `packages/fhir-vn-model` `foldName`/`search.ts`. Tốc độ+tính đúng (04/10) |
| Tạo bệnh nhân nhanh (không trùng) | ✅ | M0 | `medplum.ts` `createPatient` dùng `createResourceIfNoneExist` theo `clientUuidQuery`; màn `components/Reception.tsx`, `PatientForm.tsx` |
| Cấp số thứ tự | ✅ | M0 | `packages/clinical/src/queue.ts` `nextNumber`/`buildCheckIn`; `medplum.ts` `checkIn` tạo có điều kiện theo mã lượt |
| Màn hình chờ (gọi số, chỉ số + chữ cái đầu) | ✅ | M0 | `queue.ts` `toDisplayBoard`/`initialsOf`; `components/Display.tsx` |
| Ưu tiên cấp cứu/đã hẹn/thường (quy tắc cơ bản) | ✅ | M0 | `queue.ts` `sortQueue` (`PRIORITY_RANK` urgent/appointment/normal). Mức "đã hẹn" do BFF tự gắn khi có lịch hẹn hôm đó (`medplum.ts` `checkIn`, T-APPT, PR #PRNUM), không còn chọn tay; trong nhóm đã hẹn vẫn gọi theo số, chưa theo giờ hẹn |
| Hủy lượt chờ (chỉ khi đang chờ) | ✅ | M0 | `medplum.ts` `cancelVisit` (chặn nếu không ở trạng thái `arrived`); `components/Queue.tsx` |
| Báo "còn người trùng tên" khi >20 kết quả | ✅ | M0 | `medplum.ts` `searchPatients` trả `hasMore`; UI nhắc khi tràn. (Trước ghi ⬜/M1 — đã làm, nâng ✅) |
| Gõ lẫn tên và số trong một lần tìm ("an 5678") | ✅ | M0 | `packages/fhir-vn-model/src/search.ts` `classifyQuery` nhánh `name+number`; `medplum.ts` tìm tên AND đuôi số. (Trước ghi ⬜/M1 — đã làm, nâng ✅; `ke-hoach` dòng 186 "chưa gõ lẫn" đã cũ) |
| Đăng ký khám từ xa (lễ tân cấp số trước khi khách tới), giữ chỗ nhẹ, giờ khám ước tính | ✅ | M0 | PR #35 (merge 11/12/2026). Lượt `planned`, BFF luôn ép ưu tiên "đã hẹn" (`POST /api/queue` với `remote:true`); khách chưa tới thì bác sĩ "gọi tiếp", số không mất; chỉ khách đã lỡ lượt rồi tới check-in mới chen ngay sau ca đang khám cùng chuyên khoa, khách tới đúng lượt giữ thứ tự theo số (`queue.ts` `sortQueue`, `returnedAt`). Route `POST /api/queue/:id/checkin`, `.../no-show` (`routes/clinical.ts`, `If-Match`, 412 → 409). Giờ ước tính `packages/clinical/src/eta.ts` `estimateEta` (p50 bác sĩ hoặc hằng số dự phòng nhi 8, nội 10 phút, nhãn "ước tính thô"). Màn `queue/RemoteRegister.tsx`; `e2e:visit` có đoạn đăng ký từ xa, giữ chỗ và nhắc giờ. Ca âm S1 (client gửi `priority` khi đăng ký từ xa bị bỏ qua): `test/integration/remote.test.ts` và `e2e:visit` bước 28. Khách tự đăng ký từ xa: M1 |
| Đặt lịch qua Zalo, check-in QR, nhập Excel | ⬜ | M1 (Excel), GĐ2 (lịch) | mục 5.2 "Không làm ở M0"; T-MIG, T-ZALO |
| Lịch hẹn thật (ngày giờ) + danh sách đến hẹn để gọi/nhắn tay | ✅ | M1 | T-APPT, PR #PRNUM (chờ duyệt). FHIR Appointment (`packages/clinical/src/appointment.ts`), route `/api/appointments` (`services/bff/src/routes/appointments.ts`), màn `components/Appointments.tsx`. Đặt, đổi (`If-Match`, 412 → 409), hủy, "đã nhắc"; trùng giờ vẫn đặt, hiện số người cùng giờ; ngày theo giờ Việt Nam. Cần mạng. Không tự gửi tin (T-ZALO), chưa đặt lịch trực tuyến (BOOK-ONLINE) |

## 2. Khám

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Màn hình khám một trang (sinh hiệu, lý do, triệu chứng) | ✅ | M0 | `apps/clinic-web/src/visit/{Visit,ExamForm,PatientSide}.tsx`; `packages/clinical/src/vitals.ts`; BFF `routes/clinical.ts` `completeBody` |
| Chẩn đoán ICD-10 gõ tắt | ✅ | M0 | `packages/catalogs/src/icd10.ts` (tập con có nhãn minh họa) + `search.ts`; `components/Typeahead.tsx` |
| Dị ứng, tiền sử, lịch sử khám | ✅ | M0 | `packages/clinical/src/notes.ts` (`buildAllergy`/`buildHistoryItem`/`withdraw*`); `components/Allergies.tsx`; `medplum.ts` `listAllergies`/`listHistory`/`patientVisits` |
| Hai chuyên khoa (nội tổng quát, nhi) | ✅ | M0 | `packages/clinical/src/dto.ts` `SPECIALTIES = [noi, nhi]`; quy tắc nhi theo tuổi/cân nặng ở `rules/check.ts` |
| Đo thời gian phiên khám (đồng hồ mở hồ sơ → in) | ✅ | M0 | `packages/clinical/src/{time,clientTime}.ts` (`measureVisit`, `percentile`); `components/Metrics.tsx`; `medplum.ts` `finishedVisits`. Mất mạng: đo bằng đồng hồ máy khách (OFF-3). Nhãn "số từ dữ liệu demo mô phỏng, M0-1 chưa đo" (`Metrics.tsx` `metrics-demo-note`, `Scope.tsx`): PR #36 (merge 11/12/2026) |
| Mẫu khám tự thiết kế, ảnh đính kèm, ký phiếu khám | ⬜ | M1 (S4) | mục 5.2 "Không làm ở M0"; lịch 6.3 |
| Chuyên khoa khác (ngoài 2 khoa) | ⬜ | M1+ | mục 5.2 |
| Bệnh án điện tử đầy đủ + khóa sau ký | ⬜ | GĐ2 | mục 7; T-EMR |
| Chỉ định (xét nghiệm, chiếu chụp, thủ thuật) + in phiếu chỉ định kèm vật tư | ⬜ | M1 (đề xuất) | Chưa có trong mã lẫn kế hoạch cũ. QT11 bước ③; T-ORDER, `ke-hoach` 6.4 |
| Ghi nhận thực hiện, sổ thủ thuật, phiếu kết quả có ảnh | ⬜ | M1 (đề xuất) | QT11 bước "Thực hiện"; T-ORDER, T-RESULT (gộp "ảnh đính kèm" ở M1 S4). Lấy ảnh từ máy nội soi chờ Q20 |
| Hẹn tái khám | ✅ | M0 (số ngày trên đơn), M1 (ngày giờ) | Ô "Tái khám sau N ngày" in trên đơn (`visit/PrescriptionEditor.tsx`, `followUpDays`); ngày ký + N ngày là ngày gợi ý ở màn kết quả ký và hồ sơ bệnh nhân (`suggestFollowUpDay`). T-APPT, PR #PRNUM (chờ duyệt) |
| Sổ khám theo ngày, xuất Excel/in | 🔧 | M0 (một phần) → M1 (đề xuất) | Có lịch sử khám từng bệnh nhân (`medplum.ts` `patientVisits`); chưa có sổ theo ngày và xuất. QT11 "Ghi / trích sổ khám"; T-BOOK |

## 3. Kê đơn

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Đơn mẫu, kê lại một nút | ✅ | M0 | `packages/catalogs/src/templates.ts` (13 đơn mẫu minh họa); `visit/PrescriptionEditor.tsx` |
| Quy tắc: trùng hoạt chất, dị ứng, số ngày tối đa (30/90) | ✅ | M0 | `packages/rules/src/check.ts` (`duplicate-ingredient`, `allergy`, `max-days` 30/mạn tính 90); chạy ở client (`visit/RulesPanel.tsx`) và chạy lại ở BFF `routes/clinical.ts` khi ký |
| Quy tắc trường bắt buộc (CCCD, chẩn đoán) | ✅ | M0 | `check.ts` `no-diagnosis`/`no-cccd`; gồm `cccd-unknown` + `allergy-unknown` cho ca mở offline (PR #20); `judge` buộc xác nhận kèm lý do ≥5 ký tự |
| In đơn A5 có mã QR | ✅ | M0 | `packages/print/src/prescription.ts` `renderPrescriptionHtml` (QR SVG, CSP `default-src 'none'`, thoát HTML `esc`) |
| Ký số | 🟡 | M0 → M1 | "Ký số MÔ PHỎNG" (băm nội dung), nhãn ở `print` (`.sim`), `visit/SignResult.tsx`, `Scope.tsx`, `DemoBanner.tsx`; T-SIGN (M1 nối nhà cung cấp thật) |
| Tương tác thuốc đầy đủ, đơn thuốc cổ truyền | ⬜ | GĐ3 | mục 5.2; GĐ3 cần nguồn dữ liệu có bản quyền |
| Quy tắc kê đơn theo TT 26/2025 (đầy đủ) | 🔧 | M1 (S4) | M0 có tập quy tắc lõi; đầy đủ theo thông tư ở M1 — T-RULE |
| Đơn bác sĩ in ra không ghi tiền | ✅ | M0 | `packages/print/src/prescription.ts` không có trường giá nào. Khớp QT11 bước ④ |
| Kê đơn gắn kho (chọn thuốc có trong kho, cảnh báo hết hàng, "mua ngoài") | ⬜ | M1 (đề xuất) | Danh mục thuốc hiện là minh họa (`packages/catalogs`), chưa nối kho. QT11 mục 4; T-RXSTOCK, Q21 |
| Đơn có giá cho khách (quầy thuốc in, hoặc đồng bộ sang phần mềm nhà thuốc) | ⬜ | M1 (đề xuất) | QT11 bước ④ "đồng bộ sang CSDL độc lập"; T-PHARM, chờ Q19 |

## 4. Liên thông cổng đơn thuốc quốc gia

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Bộ nối (giao diện chuẩn `Gateway`), hàng đợi gửi, trạng thái từng đơn | ✅ | M0 | `services/bff/src/gateway.ts` (interface `Gateway`), `outbox.ts`; `medplum.ts` `dueSends`/`claim`/`complete`/`fail`; trạng thái signed/sending/retry/sent/failed (`GATEWAY_LABEL`) |
| Thử lại (tự động + thủ công), màn hình "đơn chưa gửi được" | ✅ | M0 | `medplum.ts` `pendingPrescriptions`/`retryPrescription`; `components/Gateway.tsx`; outbox có backoff (`isDue`). OUTBOX-NOW (PR #44, merge 16/12/2026): Task gửi cổng mới không còn mốc `nextAttempt` = giờ ký (`packages/clinical/src/outbox.ts` `buildSendTask`), nên đơn ký lúc mất mạng trên máy có đồng hồ chạy nhanh được gửi ngay theo giờ máy chủ |
| Cổng quốc gia (gửi thật) | 🟡 | M0 → M1 | `SimulatedGateway` (gateway.ts): có nút bật/tắt (`mode up/down`) và chèn lỗi (`failNext`), mã quốc gia tiền tố `SIM-`, idempotent theo `localCode`; nhãn ở `SignResult.tsx`/`Scope.tsx`. Gửi thật = T-RX (chờ tài liệu API + sandbox, TL34 Q1) |
| Outbox đối soát idempotent theo mã đơn (đầy đủ) | ✅ | M0 | `medplum.ts` `reconcilePrescriptions` quét List `prescription` thiếu Task `send-prescription` (khoảng trống ghi kép A2/F11) rồi tạo lại Task qua `createResourceIfNoneExist` theo mã đơn (idempotent); route `POST /api/prescriptions/reconcile` (`routes/clinical.ts`, CLINICAL_ROLES, nhật ký `prescription-reconcile` không PII); nút "Quét đối soát" ở `components/Gateway.tsx`; test đột biến `test/unit/reconcile.test.ts` (đã quan sát ĐỎ) + tích hợp `test/integration/clinical.test.ts` (A2) |

## 5. Ngoại tuyến (offline)

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Tiếp đón/khám/kê đơn/ký/in khi mất mạng (theo từng máy) | ✅ | M0 | `apps/clinic-web/src/local/*` (`store.ts` IndexedDB + `crypto.ts` AES-GCM-256 `extractable:false`, IV mới mỗi lần, AAD=bảng+id); in qua `whileLocalStoreQuiet` (F12). Rủi ro còn lại OFF-8-R3 (401 đúng lúc ký làm kho đóng trước khi kịp chuyển mục) đã sửa trên `main`: PR #34, merge 13/12/2026 (`b07b097`); hai điểm LOW còn lại của review ở PR #43 (merge 16/12/2026, `ce598d1`). Bản sửa gồm phần sửa sau review (#34): lượt gửi dừng trước mỗi mục khi đăng xuất hoặc đổi phiên, 401 của phiên cũ không đăng xuất phiên mới, kho đóng cưỡng bức sau 20 s nếu lượt gửi treo |
| Đồng bộ khi có mạng, 0 mất / 0 trùng | ✅ | M0 | `local/sync.ts` `SyncEngine`; `clientUuid` + `createResourceIfNoneExist` ở BFF; `infra/e2e-cycles.mjs` 20 chu kỳ (M0-2). M0-S3.5c (PR #30, merge 13/12/2026): `SyncEngine.schedule` hẹn lượt kế ngay cho mục "thử lại" hết thời gian chờ giữa lượt đang chạy; hàng chờ một dòng cho một lượt khám sau khi mất phản hồi ở "Cấp số" (`QueueItem.clientUuid` từ `packages/clinical/src/queue.ts` `checkInUuidOf`; `local/cache.ts` `adoptedVisits`/`mergeQueue`). OUTBOX-NOW (PR #44, merge 16/12/2026): `mergeQueue` áp cả mục "mở hồ sơ"/"ký" máy chủ đã nhận lên ảnh chụp hàng chờ cũ, nên lượt vừa khám không hiện lại "Đang chờ" kèm nút "Gọi vào khám"; mục người dùng đã đóng (`resolved`) vẫn bỏ qua. Vế "đồng bộ 40 ca ≤ 60 giây" (T6-40, `pnpm e2e:burst`, PR #46, merge 16/12/2026) đo 16/12/2026: 114,9–202,9 giây cho 40 lượt dồn, **chưa đạt** 60 giây (gửi tuần tự, `complete` chậm; kế hoạch mục 5.4 dòng T6); 0 mất, 0 trùng. PR30-NITS (PR #41, merge 16/12/2026): gửi lại sau 503 `busy` không sớm hơn Retry-After; "Cấp số" mà máy chủ đã có lượt (mất phản hồi) báo số thật, không "(tạm)". SYNC-PAR (PR #48, chờ duyệt): gửi song song 4 lời ghi (cấp số vẫn tuần tự), `completeVisit` dựng phản hồi từ bản ghi vừa ghi, `e2e:burst` 10,0–15,2 giây trên Medplum riêng; chưa vào `main` |
| Tạo bệnh nhân / cấp số tạm / in lại khi mất mạng | ✅ | M0 | `local/client.ts`, `visit/OfflineSignResult.tsx` (`recordLocalPrint`); cấp số tạm `medplum.ts` `checkIn` (`proposedNumber`/`arrivedAt`). T-IDEM-2a (PR #31, vào `main` cùng PR #30 ngày 13/12/2026): máy chủ lỗi tạm lúc có mạng thì màn hình báo "Máy chủ chưa nhận", không báo "Mất mạng"; đồng bộ dừng hoặc mục bị giữ thì báo "Chưa gửi lên máy chủ được" (`client.ts` `notSent`) |
| Tự thoát "Mất mạng" khi máy chủ hồi (thăm dò /api/health) | ✅ | M0 | `local/OfflineProvider.tsx` (`probe: api.health`, đọc lại `navigator.onLine`); PR #22; `.agents/tasks/fix-offline-stuck.md` |
| Phát hiện, báo & xử lý tay xung đột sửa đồng thời + chạy lại quy tắc khi đồng bộ | 🔧 | M0 (phát hiện + xử lý tay) → GĐ2 (hợp nhất tự động) | `local/deps.ts` `needsAttention` (conflict/rules/error → held, không tự bỏ/ghi đè, N3). Xử lý tay (M0): 422 xác nhận lý do gửi lại (`syncActions.ts` `acknowledge`); xung đột 409/lỗi dữ liệu xem chi tiết lý do, in lại đơn đã lưu (`reprint` qua `whileLocalStoreQuiet`), và **đánh dấu "đã xử lý"** để mục rời danh sách (`syncActions.ts` `markHandled` → `sync.ts` `resolveByUser` → trạng thái `resolved`, có xác nhận hai nhịp ở `SyncPanel.tsx`, KHÔNG gửi/ghi đè máy chủ). GĐ2: hợp nhất/đưa bản khám lên máy chủ tự động |
| Chờ ký & gửi cổng khi mất mạng ở mức đầy đủ | ⬜ | M1 (T-OFF-2) | mục 5.2 "Không làm ở M0" |
| Cache toàn bộ 20.000 bệnh nhân khi offline | ⬜ | GĐ2 (T-OFF-3) | M0 chỉ cache vài chục hồ sơ |
| Hai máy thấy nhau khi phòng khám mất Internet | ⬜ | GĐ2 (T-OFF-3) | N5: offline là của từng máy |
| Mã PIN cho kho trên máy | ⬜ | M1 | quyết định 02/10; `README` mục Giới hạn (OFF-5) |

## 6. Zalo

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Nút "Gửi đơn qua Zalo" (bản xem trước tin nhắn) | 🟡 | M0 → M1 | Chỉ hiện bản xem trước, **không gửi**, không gọi mạng, không ghi nhật ký. Nhãn `MÔ PHỎNG` (`ZALO_SIMULATED_LABEL`). `packages/clinical/src/zalo.ts` (`zaloPrescriptionMessage`, không có thuốc/chẩn đoán), `visit/ZaloPreview.tsx` |
| Nhắc giờ chờ qua SMS/Zalo (bản xem trước) | 🟡 | M0 → M1 | PR #35 (merge 11/12/2026). Chỉ xem trước, **không gửi**: nhãn "MÔ PHỎNG: không có tin nhắn nào được gửi" (`queue/ReminderPreview.tsx`, `GET /api/queue/:id/reminder-preview`). Chống spam `packages/clinical/src/reminder.ts` `decideReminder` (lệch 20 phút, im lặng 15 phút, trần 4 tin/lượt); tin không có dữ liệu sức khỏe, số đã che. Hành động nhật ký `reminder-send` có trong kiểu (`audit.ts`) nhưng chưa có đường gửi, không có worker hay cờ bật/tắt. Quyết định cho M0 (finding L1): **chủ dự án đã duyệt phương án 2 (11/12/2026)**: giữ mô phỏng, không nối worker T5; cờ cảnh báo lệch ETA > 15 phút chưa hoạt động vì chưa có đường ghi; nối bộ gửi cùng nhà cung cấp thật ở M1 (`.agents/tasks/phongmach-dat-lich-e2e-s1-2026-12-11/reminder-decision.md`). Gửi thật: T-ZALO |
| Gửi ZNS thật (đơn thuốc) | ⬜ | M1 (S6) | Cần bệnh nhân đồng ý + mẫu ZNS duyệt + pháp chế; T-ZALO, T-CONSENT |
| Nhắc lịch, hẹn tái khám qua ZNS | ⬜ | GĐ2 | mục 6.2 danh sách cắt |

## 7. Thu tiền

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Thu tiền tại quầy (tiền khám lúc tiếp đón; chỉ định, thủ thuật, vật tư cuối lượt) + sổ thu ngày | ⬜ | M1 (đề xuất) | QT11 bước ①; T-CASH (tách sổ thu khỏi T-PAY), Q22 |
| Thanh toán QR tự xác nhận | ⬜ | M1 (S6) | T-PAY (payOS/Casso), ghi vào sổ thu của T-CASH |
| Hóa đơn điện tử (NĐ 70/2025) | ⬜ | GĐ2 | T-INV |
| Báo cáo doanh thu | ⬜ | GĐ2 → M1 (đề xuất, bản đơn giản) | mục 6.2 danh sách cắt; QT11 "Dịch vụ sau khám" muốn có; T-BOOK, Q23 |

## 8. Kho và giá

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Bảng giá dịch vụ, thuốc, vật tư; chỉ chủ phòng khám nhập/sửa giá | ⬜ | M1 (đề xuất) | Vai trò `owner` đã có (`services/bff/src/tenants.ts` `ROLES`), chưa có bảng giá. QT11 mục 4; T-PRICE |
| Kho thuốc và vật tư: nhập (giá nhập, lô, hạn dùng), tồn, xuất, kiểm kê | ⬜ | M1 (đề xuất) | QT11 mục 4; T-STOCK. Đề xuất lưu bảng quan hệ do BFF quản lý, không trên FHIR (Q24). Phần thuốc chờ Q19 |
| Tự xuất vật tư theo chỉ định | ⬜ | M1 (đề xuất) | QT11 bước ③; T-ORDER + T-STOCK |

## 9. Tuân thủ & bảo mật

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Cách ly đa tenant (mỗi phòng khám một Project) | ✅ | M0 | Tenant lấy từ phiên JWT đã ký (`services/bff/src/session.ts`), KHÔNG từ tham số request; `infra/medplum/smoke-test`; tiêu chí M0-4. Từ T-TEN: tài khoản máy có AccessPolicy (không đọc được bí mật tài khoản máy của project danh mục dùng chung, không tạo Subscription/Bot/AccessPolicy; kế hoạch F14); bộ cách ly chạy cả trên phòng khám vừa cấp (`test/integration/tenant.test.ts`) |
| Nhật ký truy cập (fail-closed, không PII) + màn hình xem | ✅ | M0 | `services/bff/src/audit.ts` (`NdjsonAuditSink`, `h.sync()` trước khi trả; `AuditEntry` không chứa nội dung truy vấn/tên/token); ghi trước khi trả dữ liệu ở `routes/context.ts`; `components/AuditLog.tsx` |
| Trang "Phạm vi" (đã thật / mô phỏng / chưa làm) | ✅ | M0 | `components/Scope.tsx` (3 nhóm REAL/SIMULATED/MISSING) + `DemoBanner.tsx`; tiêu chí M0-5 |
| Xác thực nhân viên thật (đăng nhập, MFA) | ✅ | M0 | T-IDP, PR #26 (Phương án B: IdP tối giản nhúng trong BFF). `AUTH_MODE=real` hoặc `demo`, không có mặc định (`services/bff/src/config.ts`). Mật khẩu Argon2id (`identity/crypto.ts`), TOTP bắt buộc cho chủ phòng khám và bác sĩ (`identity/totp.ts`, `MFA_REQUIRED_ROLES`), kho phiên và refresh xoay-một-lần trên SQLite (`sessionStore.ts` `SqliteSessionStore`); màn `components/Login.tsx`. Chế độ `demo` (chọn người dùng, không mật khẩu, chỉ localhost) giữ cho dev, e2e và buổi thử. IdP OIDC tách rời: M1 |
| Khóa tài khoản siêu quản trị mặc định Medplum, tắt tự đăng ký, bí mật ngoài kho mã | ✅ | M1 (S1) | T-SEC0, PR #33 (merge 07/12/2026). Stack mới: `infra/medplum/setup.mjs` đặt `defaultSuperAdminEmail/Password` nên không có `admin@example.com` (F1); stack cũ: `infra/medplum/secure-admin.mjs` đổi email và mật khẩu không gọi HIBP (F2), `--rotate` để đổi định kỳ; `dev-up.sh` tự chạy. Script dev đọc tài khoản qua `infra/medplum/admin-credentials.mjs`, không còn mật khẩu mặc định. Smoke test `infra/medplum/check-security.mjs` (tài khoản mặc định, `/auth/newuser`, `/auth/newproject` bị từ chối) và `pnpm scan:secrets` chạy ở CI. Stack dev dùng chung đã khóa bằng `secure-admin.mjs` ngày 11/12/2026 (`check-security.mjs` 3/3). Kho bí mật thật cho production: T-IAC |
| OTP qua SMS, thiết bị tin cậy | 🟡 | M0 → M1 | `identity/connectors.ts` `SimulatedSmsOtp`: không gửi gì ra ngoài. Thiết bị tin cậy cũng mô phỏng có nhãn (README, mục "Giới hạn"). TOTP là MFA thật |
| Nhật ký bất biến ngoài Medplum | ⬜ | M1 (S5) | M0 ghi file cục bộ; T-AUD |
| Đồng ý điện tử đầy đủ, xuất/xóa theo yêu cầu, DPIA | ⬜ | M1 | T-CONSENT, T-OFFB, T-LEGAL |
| Mã hóa cấp trường (CCCD, chỉ số mù) | ⬜ | M1 | T-ENC |
| Phân quyền chi tiết (nhiều cơ sở) | ⬜ | GĐ2 | mục 7 |

## 10. Hạ tầng & vận hành

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Medplum 5.2.0 + PostgreSQL 16 + Redis (Docker Compose) | ✅ | M0 | `infra/medplum/` (Compose, smoke-test) |
| BFF là lớp duy nhất gọi Medplum | ✅ | M0 | **Đã kiểm**: `apps/clinic-web/src` 0 import `@medplum/*`, web chỉ gọi `/api` qua `api.ts`. Lời gọi Medplum thật nằm ở `services/bff/src/medplum.ts`; `@phongmach/{clinical,fhir-vn-model}` chỉ dùng *kiểu* FHIR của `@medplum/*` để dựng tài nguyên |
| Ghi nhiều bản ghi chạy lại được (idempotent, chốt cuối) + chịu xung đột giao dịch | ✅ | M0 | `medplum.ts` `completeVisit`/`writeAll` (kiểm `failedEntries` từng mục dù HTTP 200, chốt đóng lượt khám cuối cùng — F11); `conflict.ts` `retryOnConflict` cho 40001 (`05af7cb`). T-IDEM-2a (PR #31, vào `main` cùng PR #30 ngày 13/12/2026): hết hạn mức FHIR (429) thành 503 `busy` kèm Retry-After (`medplum.ts` `quotaAsBusy`), dòng log thử lại có kiểm thử (`loggedConflictRetry`) |
| Cấp phòng khám tự động (Project/Client/AccessPolicy), tạm khóa, mở lại | ✅ | M1-S1 | T-TEN, PR #32 (merge 07/12/2026): `pnpm tenant create` / `suspend` / `reopen` / `list` (`services/bff/scripts/tenant.ts`, lõi `scripts/medplum-admin.ts` `provisionTenant`): Project + `Project.link` tới danh mục dùng chung + hạn mức FHIR riêng + AccessPolicy `phongmach-bff` + tài khoản máy + chủ phòng khám đầu tiên; chạy lại không tạo trùng; cả quy trình ~0,1 giây. Tạm khóa ở sổ phòng khám (`tenants.ts` `status`, `watchTenantsFile`): BFF từ chối mọi yêu cầu kể cả phiên đang mở (`app.ts` `requireSession`). Kiểm thử: `test/integration/tenant.test.ts`, `test/unit/tenant.test.ts`. Xóa phòng khám: T-OFFB |
| Hạ tầng dạng mã (dựng lại < 1 giờ) | 🔧 | M0 (staging) → M1 | T-IAC |
| Hạn mức FHIR theo project (nâng cho nhập liệu) | 🔧 | M0 (phần T6) → M1 | T-QUOTA, PR #25: phòng khám thử của `e2e:cycles` và buổi thử đặt `userFhirQuota` và `totalFhirQuota` = 1.000.000 điểm/phút (`services/bff/scripts/e2e-clinic.ts`, `scripts/trial/clinic.ts`); T6 100 chu kỳ chạy xanh, 0 kết quả 429. Từ T-TEN mọi phòng khám cấp bằng `pnpm tenant create` (cả seed và kiểm thử) đặt cùng mức này (`scripts/medplum-admin.ts` `FHIR_QUOTA`). Còn lại M1: tài khoản nhập dữ liệu hạn mức cao, proxy chuyển IP thật cho hạn mức đăng nhập |
| Chạy nhiều bản Medplum (HA) | ⬜ | GĐ2 | T-HA |
| Sao lưu liên tục + vùng dự phòng (PITR, DR) | ⬜ | GĐ2 | T-DR (RPO 15 phút, RTO 1 giờ) |
| Quan sát (OpenTelemetry, cảnh báo) | ⬜ | M1 | T-OBS (đã có móc) |

## 11. Giai đoạn 3 (đầu việc, chưa chi tiết)

| Chức năng | Trạng thái | Mốc | Ghi chú / nguồn |
|---|---|---|---|
| Sổ sức khỏe điện tử / VNeID | ⬜ | GĐ3 | mục 7; phụ thuộc hướng dẫn kỹ thuật (TL34 Q5) |
| Nhà thuốc trực thuộc | ⬜ | GĐ3 | mục 7 |
| Khám từ xa, trợ lý AI | ⬜ | GĐ3 | mục 7 |
| ISO 27001, API mở | ⬜ | GĐ3 | mục 7 |

---

## Tóm tắt một dòng

- **M0 (demo nhà đầu tư):** luồng lõi tiếp đón → hàng chờ → khám → kê đơn → in A5/QR → liên thông,
  cộng ngoại tuyến từng máy và cách ly tenant, **đã chạy thật**. Ba thứ còn **mô phỏng có nhãn**:
  ký số, cổng đơn thuốc quốc gia, Zalo (cùng nhắc giờ chờ qua SMS/Zalo, PR #35).
- **Xác thực nhân viên thật** (mật khẩu + TOTP) đã có từ PR #26; OTP qua SMS và thiết bị tin cậy còn mô phỏng.
- **Còn phải làm để thành sản phẩm thật (M1 trở đi):** nối thật cổng đơn thuốc + ký số + Zalo + thanh
  toán, ngoại tuyến đầy đủ (chờ ký, hai máy thấy nhau), bệnh án điện tử đầy đủ, hóa đơn điện tử, HA/DR.
- **Theo quy trình phòng khám v1.1 (đề xuất đưa vào M1, chờ chốt):** chỉ định và thủ thuật, kho và giá,
  thu tiền tại quầy, sổ khám, doanh thu; lịch hẹn đã có ở T-APPT (`ke-hoach-trien-khai.md` mục 6.4).
- Chi tiết lịch và công việc kỹ thuật: `ke-hoach-trien-khai.md` mục 6 (M1), 7 (GĐ2/3), 8 (danh mục T-*).
