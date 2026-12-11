# Yêu cầu — Đặt lịch / đăng ký khám từ xa + nhắc giờ chờ

> Tính năng: **"Bốc số từ xa"**. Lễ tân cấp ngay cho khách một **số thứ tự** và một **giờ khám ước tính**, gửi qua **SMS (chính) / Zalo (phụ)**. Khi gần tới lượt, hệ thống nhắc tiếp. Khi khách tới quầy, lễ tân check-in và khách vào luồng khám hiện có.
>
> Phạm vi tài liệu: nghiệp vụ + phi chức năng. Mọi đường dẫn tương đối với `phongmach/`. Mốc: **M0 = demo 13/11/2026** (mọi kênh gửi **MÔ PHỎNG CÓ NHÃN**), **M1 = pilot** (gửi thật, khách tự đăng ký).

## 1. Tóm tắt

Phòng mạch tư (đặc biệt bác sĩ nhi) đông nghẹt khung 18–21h. Cha mẹ đi làm về, kẹt giờ cơm, không muốn tới nơi rồi ngồi chờ vài tiếng. Tính năng cho phép **đăng ký khám từ xa trước khi tới**: mỗi người đăng ký nhận một số thứ tự + giờ khám ước tính và được nhắc khi gần tới lượt, để chủ động thời gian ra khỏi nhà.

Hai nguyên tắc nghiệp vụ cốt lõi do người dùng chốt:

1. **Không chen hàng.** Người đăng ký từ xa được xếp theo thứ tự cấp số. Khách vãng lai tới quầy = chưa đăng ký = nhận số kế tiếp ở **cuối** hàng, không chen giữa. Chỉ **bác sĩ** được đẩy một ca lên ưu tiên (cấp cứu/khẩn) qua cơ chế `priority = 'urgent'` đã có.
2. **Giữ chỗ nhẹ.** Khi tới lượt số N mà N chưa có mặt tại quầy, bác sĩ **gọi tiếp** số kế; N **không mất**, bị đánh dấu "chưa có mặt". Khi N tới quầy, lễ tân check-in và N được chen vào **ngay sau** ca đang khám (không bị đẩy xuống cuối hàng).

Nhắc giờ tuân **luật chống spam**: không bắn tin mỗi khi lệch 15 phút. Hệ thống liên tục ước tính giờ khám dự kiến; chỉ gửi tin khi dự kiến **lệch vượt ngưỡng** so với tin gần nhất, có **thời gian im lặng tối thiểu** giữa 2 tin và **trần số tin mỗi ca**. "15 phút" chỉ là ngưỡng hiển thị **cảnh báo cho lễ tân**, không phải ngưỡng bắn tin.

## 2. Thuật ngữ

| Thuật ngữ | Nghĩa |
|---|---|
| **Đăng ký từ xa** | Lễ tân (M0) tạo một lượt khám cho khách chưa tới quầy. Lượt ở trạng thái `Encounter.status = 'planned'`: đã có số, chưa check-in vật lý. |
| **Số giữ chỗ (số đăng ký)** | Số thứ tự cấp cho người đăng ký từ xa, tái dùng cơ chế `queueNumber` của `Encounter` hiện có. |
| **Check-in tại quầy** | Lễ tân chuyển một lượt `planned` sang luồng hiện tại (`arrived` → ... → `finished`) khi khách tới. |
| **Chưa có mặt (no-show tạm)** | Tới lượt số N mà N chưa check-in. N bị đánh dấu, bác sĩ gọi tiếp số kế. N không mất. |
| **Giờ khám ước tính (ETA)** | `giờ hiện tại + (số người thực sự còn trước mặt CÙNG CHUYÊN KHOA × thời gian khám trung bình một lượt)`. Thời gian một lượt = **p50 theo bác sĩ** của lượt (nếu lượt đã gán bác sĩ và bác sĩ đó đủ số liệu — lấy từ `VisitMetrics.doctors[]`), nếu không thì **hằng số dự phòng theo chuyên khoa**. KHÔNG dùng `all.p50` (trộn nhi+nội → sai lệch). |
| **Tin nhắc lịch** | Tin SMS/Zalo (M0: xem trước, không gửi) báo số thứ tự + ETA + mốc ("sắp tới lượt" / "trễ đáng kể"). |

## 3. User stories & tiêu chí nghiệm thu (EARS)

### 3.1 Đăng ký khám từ xa (cấp số trước khi tới)

**US-1.** Là **lễ tân**, tôi muốn đăng ký khám từ xa cho khách gọi điện tới, để khách nhận số thứ tự và giờ ước tính mà không phải có mặt ngay.

- **AC-1.1** WHEN lễ tân đăng ký từ xa cho một bệnh nhân với một chuyên khoa, THEN hệ thống SHALL tạo một lượt khám ở trạng thái `planned`, cấp **số thứ tự kế tiếp trong ngày** (dùng chung bộ đếm với check-in tại quầy), và trả về số + mã lượt (`YYYYMMDD-NNN`).
- **AC-1.2** WHEN lượt đăng ký từ xa được tạo, THEN hệ thống SHALL đặt `priority = 'appointment'` để phân biệt với khách thường (`normal`) trên hàng chờ và màn hình lễ tân.
- **AC-1.3** IF cùng một thao tác đăng ký được gửi lại (cùng `clientUuid`), THEN hệ thống SHALL trả về đúng lượt đã tạo (`created = false`), KHÔNG tạo lượt trùng, KHÔNG cấp thêm số.
- **AC-1.4** IF hai lễ tân cùng cấp số một lúc, THEN mỗi người SHALL nhận một số khác nhau (không hai lượt cùng số trong ngày); nếu tranh số quá nhiều vòng, hệ thống SHALL trả lỗi tạm thời `busy` để máy khách gửi lại cùng `clientUuid`.
- **AC-1.5** WHEN đăng ký từ xa, THEN hệ thống SHALL ghi nhật ký truy cập hành động đăng ký **trước khi** trả dữ liệu; nếu ghi nhật ký lỗi thì yêu cầu lỗi và không dữ liệu nào rời BFF.
- **AC-1.6** IF bệnh nhân chưa tồn tại, THEN lễ tân SHALL tạo bệnh nhân (luồng tạo nhanh hiện có) trước khi đăng ký; đăng ký từ xa SHALL nhận một `patientId` đã có.
- **AC-1.7** Ở **M0**, đăng ký từ xa SHALL **chỉ** do lễ tân/nhân viên phòng khám thao tác (qua điện thoại). Trang để **khách tự đăng ký** để M1 (cần chống spam số ảo + định danh khách) — xem Ngoài phạm vi.

### 3.2 Giờ khám ước tính (ETA)

**US-2.** Là **khách đăng ký**, tôi muốn biết giờ khám ước tính, để chủ động thời gian ra khỏi nhà.

- **AC-2.1** WHEN cần tính ETA cho một lượt đang chờ, THEN hệ thống SHALL tính `ETA = giờ hiện tại + (số người thực sự còn trước mặt lượt đó CÙNG CHUYÊN KHOA × thời gian khám trung bình một lượt)`, với "thời gian khám trung bình một lượt" lấy theo AC-2.3.
- **AC-2.2** "Số người thực sự còn trước mặt" SHALL đếm theo **thứ tự gọi thực tế** (hàm `sortQueue`) và **chỉ các lượt cùng chuyên khoa** với lượt đang xét: các lượt `in-exam` và các lượt đã tới quầy đang chờ đứng trước; KHÔNG đếm lượt đã `done`/`cancelled` và KHÔNG đếm lượt khác chuyên khoa (giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự — nhiều bác sĩ song song cùng chuyên khoa để M1).
- **AC-2.3** Thời gian khám trung bình một lượt SHALL lấy theo **đúng hai lớp** (nguồn thật của `services/bff/src/metrics.ts`, vốn chỉ phân rã theo **bác sĩ** + nhóm tổng `all`, KHÔNG có phân rã theo chuyên khoa):
  - **Lớp 1 — p50 theo bác sĩ**: nếu lượt **đã gán bác sĩ** và bác sĩ đó **đủ số liệu** (`VisitMetrics.doctors[]` có `p50Seconds`), dùng p50 của chính bác sĩ đó.
  - **Lớp 2 — hằng số dự phòng theo chuyên khoa**: mọi trường hợp còn lại (chưa gán bác sĩ, hoặc bác sĩ chưa đủ số liệu) dùng một hằng số theo chuyên khoa (nhi/nội — nêu rõ giá trị trong thiết kế, cấu hình được).
  - KHÔNG có lớp "p50 theo chuyên khoa": `metrics.ts` không cung cấp p50 theo chuyên khoa và M0 KHÔNG sửa `metrics.ts`. TUYỆT ĐỐI KHÔNG dùng `all.p50` cho ETA (trộn nhi+nội gây sai lệch).
  - Lưu ý vận hành: lượt **đang chờ thường CHƯA gán bác sĩ** (bác sĩ chỉ được gán khi `markCalled`/mở hồ sơ), nên **phần lớn lượt chờ ở đường hàng chờ dùng Lớp 2 (hằng số dự phòng theo chuyên khoa)** — đây là **chủ ý**, không phải thiếu sót. Lớp 1 (p50 theo bác sĩ) chủ yếu áp dụng cho lượt đã có bác sĩ gán.
- **AC-2.4** IF p50 đang được dùng là hằng số dự phòng (chưa đủ số liệu đo thật), THEN hệ thống SHALL đánh dấu ETA là **"ước tính thô"** để lễ tân/khách biết độ tin cậy thấp.
- **AC-2.5** ETA SHALL được tính lại mỗi khi hàng chờ đổi trạng thái (có người xong, bị gọi tiếp, có người chen vào sau check-in) hoặc theo chu kỳ nền của worker nhắc lịch.

### 3.3 Giữ chỗ nhẹ (no-show tạm, chen ngay sau ca đang khám)

**US-3.** Là **bác sĩ**, khi tới lượt số N mà khách chưa có mặt, tôi muốn gọi tiếp người kế mà không làm mất lượt của N.

- **AC-3.1** WHEN tới lượt một số đăng ký mà bệnh nhân chưa check-in tại quầy, THEN bác sĩ SHALL **gọi tiếp** lượt kế tiếp; lượt chưa có mặt SHALL vẫn ở trạng thái chờ (`planned`), được đánh dấu **"chưa có mặt"**, KHÔNG bị hủy, KHÔNG bị đẩy xuống cuối hàng.
- **AC-3.2** WHEN khách của số N (đã đánh dấu "chưa có mặt") tới quầy và lễ tân check-in, THEN hệ thống SHALL xếp N vào **ngay sau ca đang khám** (ưu tiên hơn các lượt chờ khác cùng nhóm), KHÔNG đẩy N xuống cuối hàng.
- **AC-3.3** Thứ tự gọi SHALL giữ nguyên bất biến hiện có: `in-exam` trước, rồi `urgent` → `appointment`/giữ-chỗ → `normal`; cùng nhóm sắp theo số thứ tự. Việc chen "ngay sau ca đang khám" SHALL chỉ áp dụng trong nhóm ưu tiên của lượt đó (không vượt mặt một ca `urgent`).
- **AC-3.4** IF một số đã check-in rồi (đã `arrived`/`in-progress`), THEN KHÔNG áp dụng đánh dấu "chưa có mặt" cho lượt đó.
- **AC-3.5** WHEN lễ tân xem hàng chờ, THEN các lượt đã đánh dấu "chưa có mặt" SHALL hiển thị rõ nhãn để lễ tân biết chủ động liên hệ khách.

### 3.4 Nhắc giờ chờ (chống spam)

**US-4.** Là **khách đăng ký**, tôi muốn được nhắc khi gần tới lượt hoặc khi bị trễ đáng kể, nhưng không bị dội tin liên tục.

- **AC-4.1** Hệ thống SHALL gửi tối đa các mốc tin sau cho mỗi lượt: (a) **xác nhận đăng ký** (số + ETA ban đầu), (b) **"sắp tới lượt"** khi còn khoảng 2–3 người trước mặt, (c) **"trễ đáng kể"** khi ETA lùi vượt ngưỡng so với tin gần nhất, (d) **"đã qua lượt, mời quay lại quầy"** khi lượt bị đánh dấu "chưa có mặt" (no-show tạm).
- **AC-4.2** WHEN ETA mới được tính, THEN hệ thống SHALL CHỈ gửi tin nhắc nếu TẤT CẢ các điều kiện đúng: (1) chênh lệch so với ETA của **tin gần nhất đã gửi** vượt **ngưỡng lệch** (ví dụ ≥ 20 phút — chốt trong thiết kế); (2) đã qua **thời gian im lặng tối thiểu** kể từ tin gần nhất (ví dụ ≥ 15 phút); (3) **số tin đã gửi cho lượt** chưa đạt **trần mỗi ca** (ví dụ ≤ 4).
- **AC-4.3** "15 phút" SHALL CHỈ là ngưỡng để hiển thị **cờ cảnh báo cho lễ tân** trên màn hình, KHÔNG phải ngưỡng gửi tin.
- **AC-4.4** WHEN gửi tin mốc "sắp tới lượt", THEN điều kiện im lặng tối thiểu và trần số tin SHALL vẫn áp dụng (mốc này cũng tính vào trần).
- **AC-4.5** IF một lượt đã `done`/`cancelled`, THEN hệ thống SHALL KHÔNG gửi thêm tin nhắc cho lượt đó.
- **AC-4.8** WHEN một lượt bị đánh dấu "chưa có mặt" (no-show tạm) và chưa quay lại check-in, THEN hệ thống SHALL gửi **đúng một** tin mốc "đã qua lượt, mời quay lại quầy" (vẫn chịu thời gian im lặng và trần số tin), rồi **tạm dừng** các tin ETA ("sắp tới lượt"/"trễ đáng kể") cho tới khi lượt được check-in trở lại; WHEN lượt check-in trở lại (quay lại sau no-show), THEN tin ETA ("trễ đáng kể") tiếp tục bình thường, KHÔNG gửi lại tin "đã qua lượt", VÀ hệ thống SHALL **giữ nguyên cờ `sentSoon`** (KHÔNG đặt lại) để **không phát lại** tin "sắp tới lượt" — khách đã tới quầy nên không cần nhắc "sắp tới lượt" nữa.
- **AC-4.6** Hệ thống SHALL ghi lại ETA và thời điểm của **tin gần nhất đã gửi** cho mỗi lượt, để lần tính sau so sánh được (trạng thái bền, chịu được khởi động lại BFF).
- **AC-4.7** WHEN worker nhắc lịch chạy, THEN mỗi lần gửi (dù mô phỏng) SHALL sinh một dòng nhật ký truy cập; worker SHALL idempotent (không gửi trùng một mốc cho một lượt) và KHÔNG chạy chồng.

### 3.5 Kênh gửi & nội dung tin (SMS chính, Zalo phụ, M0 mô phỏng)

**US-5.** Là **phòng khám**, tôi muốn gửi tin qua SMS (ưu tiên) rồi Zalo, với nội dung tối giản không lộ dữ liệu sức khỏe.

- **AC-5.1** Hệ thống SHALL chọn kênh theo thứ tự ưu tiên **SMS → Zalo** (ưu tiên SMS nếu có số điện thoại hợp lệ).
- **AC-5.2** Ở **M0**, cả SMS lẫn Zalo SHALL là **mô phỏng có nhãn** (bản xem trước, không gửi thật), nhất quán với cách Zalo mô phỏng hiện có.
- **AC-5.3** Nội dung tin nhắc lịch SHALL CHỈ gồm: tên phòng khám, (tùy chọn) tên khách, số thứ tự, giờ ước tính, mốc nhắc. Tin SHALL KHÔNG chứa bất kỳ dữ liệu sức khỏe nào (chẩn đoán, triệu chứng, thuốc, lý do khám).
- **AC-5.4** Mọi trường do người dùng nhập đưa vào tin SHALL được lọc ký tự định dạng/điều khiển (tái dùng `zaloField`) để không chèn dòng giả hay đảo chiều chữ.
- **AC-5.5** IF bệnh nhân chưa có số điện thoại hợp lệ, THEN bản xem trước SHALL ghi rõ "sẽ không gửi được" và hệ thống SHALL KHÔNG tạo việc gửi cho lượt đó.
- **AC-5.6** Mọi phần mô phỏng (SMS, Zalo) SHALL có **nhãn trên màn hình** và được liệt kê ở trang "Phạm vi".

### 3.6 Hiển thị cho lễ tân & khách tới quầy

**US-6.** Là **lễ tân**, tôi muốn thấy ai đã đăng ký từ xa, số thứ tự, ETA, trạng thái "chưa có mặt", và cờ cảnh báo trễ, để điều phối hàng chờ.

- **AC-6.1** WHEN lễ tân mở hàng chờ, THEN mỗi lượt SHALL hiển thị số thứ tự, trạng thái (`đã đăng ký-chưa tới` / `đang chờ` / `đang khám` / `xong` / `hủy`), ETA, và nhãn "chưa có mặt" nếu có.
- **AC-6.2** IF ETA của một lượt đang chờ lệch quá **15 phút** so với giờ đã báo cho khách gần nhất, THEN hàng chờ SHALL hiển thị **cờ cảnh báo** để lễ tân chủ động liên hệ.
- **AC-6.3** WHEN khách đăng ký từ xa tới quầy, THEN lễ tân SHALL check-in bằng cách chọn lượt `planned` đó (ví dụ tra theo số thứ tự hoặc bệnh nhân) để chuyển sang `arrived`; luồng khám sau đó không đổi.
- **AC-6.4** Màn hình chờ công cộng SHALL tiếp tục chỉ hiển thị số thứ tự + chữ cái đầu (không họ tên đầy đủ, không ETA cá nhân) — giữ bất biến tối thiểu hóa dữ liệu nơi công cộng.

## 4. Yêu cầu phi chức năng

- **NFR-1 (Kiến trúc).** BFF là lớp **duy nhất** gọi Medplum. Web KHÔNG import `@medplum/*`, chỉ gọi `/api/...` và chỉ import *type* từ package dùng chung.
- **NFR-2 (Tenant).** Phòng khám (tenant) lấy từ phiên JWT đã ký, KHÔNG từ tham số request.
- **NFR-3 (Nhật ký fail-closed, không PII).** Ghi nhật ký trước khi trả dữ liệu; log không chứa SĐT/tên/nội dung truy vấn/token.
- **NFR-4 (Idempotent & giao dịch không nguyên tử).** Mọi ghi dùng `createResourceIfNoneExist` theo định danh xác định (`clientUuid` + `ifNoneExist`), KHÔNG `PUT` theo id client; nếu ghi nhiều bản ghi thì phải chạy lại được và kiểm `failedEntries` từng mục.
- **NFR-5 (Chi phí FHIR).** Thêm đăng ký/nhắc lịch SHALL cân nhắc hạn mức ~2.500 điểm/lượt và ~50.000 điểm/phút/tài khoản máy; worker nhắc lịch SHALL gom truy vấn (một lần đọc hàng chờ/ngày cho mọi lượt) thay vì đọc từng lượt.
- **NFR-6 (Mô phỏng có nhãn).** Mọi kênh gửi mô phỏng ở M0 phải có nhãn màn hình + liệt kê ở trang "Phạm vi"; cập nhật `DemoBanner` tương ứng.
- **NFR-7 (Kiểm thử).** Logic hẹn giờ/nhắc lịch SHALL kiểm bằng **thời gian ảo** (không `sleep`); mỗi biện pháp an toàn (chống spam, không-PII, idempotent) SHALL có test **đỏ-khi-gỡ** (mutation testing). Lưu ý hạn mức đăng nhập Medplum 5 lần/phút/IP khi chạy integration.
- **NFR-8 (Tương thích hàng chờ hiện có).** Thay đổi `sortQueue`/trạng thái SHALL không phá vỡ hành vi đã có của luồng khám, màn hình chờ, số đo thời gian khám, và các bài e2e hiện tại.

## 5. Ngoài phạm vi (Out of Scope)

- **Khung giờ cứng / lịch hẹn thật** (FHIR `Appointment`/`Slot`/`Schedule`): KHÔNG dùng. Mô hình chỉ là cấp số + ETA.
- **Khách tự đăng ký qua web/Zalo** (self-service): để **M1** (cần chống spam số ảo + định danh khách).
- **Gửi SMS/Zalo thật**: để **M1** (SMS cần nhà cung cấp brandname VN + chi phí + sự đồng ý nhận tin; Zalo cần mẫu ZNS được duyệt + ý kiến pháp chế).
- **Ưu tiên hàng chờ theo giờ hẹn** (xếp lại thứ tự theo thời điểm hẹn): để M1 — M0 giữ nguyên tắc cấp số tuần tự.
- **ETA cho nhiều bác sĩ song song trong cùng một chuyên khoa**: để M1. M0 giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự; ETA đếm số người chờ cùng chuyên khoa.
- **Thanh toán QR, hóa đơn, nhắc tái khám tự động**: ngoài tính năng này.

## 6. Giả định (ghi rõ để review bắt lỗi)

- **GĐ-1.** `priority = 'appointment'` (đã có trong enum) được dùng cho người đăng ký từ xa; không thêm giá trị priority mới. (Thiết kế xác nhận cách phân biệt "giữ chỗ-chen-sau-ca-đang-khám".)
- **GĐ-2.** Người đăng ký từ xa dùng `Encounter.status = 'planned'`; `toQueueItem`/`STATUS` hiện đã ánh xạ `planned → 'waiting'` nên lượt `planned` đã lọt vào hàng chờ — thiết kế cần phân biệt rõ "đã đăng ký-chưa tới" với "đã tới-đang chờ".
- **GĐ-3.** Ngưỡng chống spam cụ thể (lệch 20 phút, im lặng 15 phút, trần 4 tin, "sắp tới lượt" khi còn 2–3 người) là **đề xuất mặc định**; con số cuối chốt trong thiết kế và để cấu hình được.
- **GĐ-4.** Tin nhắc lịch mô phỏng ở M0 **không đi qua hàng đợi gửi thật**; chỉ cần sinh bản xem trước + ghi mốc ETA đã báo + nhật ký. (Thiết kế quyết định có dựng worker nền hay chỉ tính on-demand cho M0 — xem phân tách M0/M1.)
