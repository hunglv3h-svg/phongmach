# Kịch bản trình diễn PHONGMACH — 10 phút (M0-6)

> Mục tiêu: lát cắt dọc chạy **thật trên Medplum**, trung thực về phần nào mô phỏng.
> Nền của kịch bản này là mục "Đi qua kịch bản trình diễn" trong `README.md` (bước 1–5) và mục "Giới hạn".
> Đây là bản chi tiết cho người nói của kịch bản 7 nhịp ở `docs/ke-hoach-trien-khai.md`, mục 5.3. Bài diễn tập tự động
> `pnpm demo:rehearsal` (`apps/clinic-web/e2e/demo-rehearsal.mjs`) đi hết 7 nhịp đó bằng giao diện thật, trên **bản build**
> (`vite preview`, http://127.0.0.1:4173), và thoát mã khác 0 nếu một nhịp hỏng. Danh sách kiểm tra máy dự phòng nằm ở mục
> "Danh sách kiểm tra máy dự phòng" của `README.md`.

## Chuẩn bị trước khi lên sân khấu

- Stack Medplum (project `phongmach-medplum`) phải đang chạy — xem mục "Sự cố đã xảy ra" cuối tài liệu. **Không bao giờ** `docker compose up/down` cho project đó.
- Dựng BFF và giao diện rồi mở **bản build**, không phải bản dev (bản dev của React gọi mọi hiệu ứng hai lần nên nhật ký có dòng "Mở hồ sơ" đôi):
  ```bash
  infra/dev-up.sh                                                                           # Medplum, dữ liệu demo, BFF (cổng 8110)
  pnpm --filter @phongmach/clinic-web build && pnpm --filter @phongmach/clinic-web preview   # http://127.0.0.1:4173
  ```
  Phương án khác: demo Docker ở http://localhost:8081 (`docker compose -p phongmach-demo -f infra/demo/docker-compose.yml up -d --build`), cũng là bản build.
- Mở sẵn hai tab trình duyệt (hoặc hai cửa sổ) ở địa chỉ bản build: một cho **phụ tá/lễ tân**, một cho **bác sĩ**. Để sẵn DevTools (F12) ở tab bác sĩ cho nhịp ngoại tuyến.
- Chạy `pnpm demo:rehearsal` một lần ngay trước buổi để chắc mọi nhịp còn lái được. Bài tự nạp một cặp phòng khám demo mới và chạy BFF riêng ở cổng 8114, nên không làm lệch hàng chờ và số thứ tự của hai phòng khám bạn sẽ trình diễn.

## Số liệu kỳ vọng (đã đo trên demo, chỉ để tham khảo)

> **Bảng này chỉ là con số tham khảo: người trình bày đọc số trên màn hình, không đọc từ bảng.** Không bài kiểm thử nào đối chiếu bảng
> với hai phòng khám dùng chung trên sân khấu: `pnpm demo:rehearsal` chạy trên cặp phòng khám tạm của chính nó (12 bệnh nhân mỗi phòng),
> nên nó xác nhận các luồng chạy được, không xác nhận các con số dưới đây. Số lượt khám, p50/p90 và số dòng nhật ký đổi theo số bệnh
> nhân đã nạp, theo ngày và theo các lần e2e hay người trong đội đã khám trên hai phòng khám đó.

| Thứ | Giá trị kỳ vọng |
|---|---|
| Phòng khám | 2 tenant: **noi-tong-quat** (Nội tổng quát), **nhi** (Nhi) |
| Hàng chờ hôm nay | **6 ca mỗi phòng**, trạng thái trộn: 1 đang khám, 3 đang chờ, 2 đã xong |
| Thời gian khám (Nội, 14 ngày) | ~20 lượt, p50 ~58 giây / p90 ~110 giây |
| Thời gian khám (Nhi, 14 ngày) | ~13 lượt, p50 ~56 giây / p90 ~90 giây |
| Nhật ký truy cập | Nội ~50–100 dòng, Nhi ~36–41 dòng |
| Tìm "nguyen van" | nhiều kết quả phân biệt được (≥ 9) |
| Tìm 4 số cuối | ví dụ `5678` → tìm theo đoạn số điện thoại, ra kết quả |

> Con số p50/p90 ở trên là **từ dữ liệu demo mô phỏng**, không phải số đo nghiệm thu M0-1 với bác sĩ thật (xem Nhịp 7 và trang "Phạm vi").

---

## Dàn nhịp theo phút

### Phút 0:00–0:40 — Mở đầu (người trình diễn)
- **Nói:** "Đây là PHONGMACH — phần mềm quản lý phòng mạch tư nhân. Toàn bộ chạy thật trên nền FHIR (Medplum). Dữ liệu là giả, và mọi phần mô phỏng đều có nhãn trên màn hình." Chỉ vào **dải nhãn** ở đầu màn hình: "Bản trình diễn M0 · Dữ liệu hoàn toàn là giả · Mô phỏng: chữ ký số, cổng đơn thuốc quốc gia, Zalo".
- **Màn hình:** trang đăng nhập (`/`), thấy hai phòng khám demo.
- **Câu hỏi hay gặp — "Đây có phải sản phẩm thật không?":** "Lát cắt lõi là thật và chạy trên FHIR. Ba thứ còn mô phỏng — ký số, cổng quốc gia, Zalo — đều có nhãn và được liệt kê ở trang Phạm vi. Không có gì ở giữa."

### Phút 0:40–2:30 — Tiếp đón, hàng chờ (tab phụ tá)
- **Ai:** phụ tá **Nguyễn Thị Lan** (đăng nhập `noi-assistant`, phòng Nội).
- **Mở:** tab **Tiếp đón**.
- **Bấm/gõ:** gõ `nguyen van` vào ô tìm → ra **nhiều kết quả phân biệt được**; gõ tiếp `nguyen van an` → thấy **dị ứng Penicillin** đã ghi. Thử tìm theo **4 số cuối** số điện thoại (ví dụ `5678`): ô ghi tìm theo đoạn số, vẫn ra bệnh nhân.
- **Bấm:** "Cấp số" cho một bệnh nhân; với **Trần Thị Bình**, ở ô "Lịch hẹn" đặt lịch hôm nay rồi "Cấp số" → hệ thống tự gắn "Đã hẹn", Bình được gọi trước. Mở **Hàng chờ**: thấy **6 ca** trạng thái trộn (1 đang khám, 3 chờ, 2 xong). Mở **Màn hình chờ**: chỉ số thứ tự và chữ cái đầu, không có họ tên.
- **Số sẽ hiện:** hàng chờ 6 dòng; màn hình chờ chỉ số + chữ đầu (ví dụ "N.V.A").
- **Câu hỏi hay gặp — "Tìm nhanh và không trùng thế nào?":** "Tìm theo tên không dấu, số điện thoại, 4 số cuối hoặc CCCD; người khớp đúng từng từ được xếp lên đầu. Tạo mới có chống trùng bằng định danh xác định."

### Phút 2:30–5:00 — Khám một trang, kê đơn có quy tắc (tab bác sĩ)
- **Ai:** **BS. Lê Thị Thu Hà** (đăng nhập `noi-doctor`).
- **Mở:** **Hàng chờ** → "Gọi vào khám".
- **Bấm/gõ:** nhập sinh hiệu; gõ tắt `viem hong` → chọn chẩn đoán **J02.9** bằng bàn phím; chọn đơn mẫu "Viêm họng cấp có chỉ định kháng sinh".
- **Số/điều sẽ hiện:** hệ thống **cảnh báo dị ứng** (amoxicillin) và nếu thêm paracetamol hai dạng thì **cảnh báo trùng hoạt chất**. Nút "Ký & In" **bị khóa** cho tới khi nhập **lý do** (lý do dưới 2 ký tự không được chấp nhận).
- **Bấm:** nhập lý do → "Ký & In" → mở hộp in **đơn A5 có mã QR**, có **nhãn mô phỏng** cho chữ ký số.
- **Câu hỏi hay gặp — "Quy tắc kê đơn chạy ở đâu?":** "Chạy ở máy khách để cảnh báo nhanh, và **chạy lại ở máy chủ khi ký** — không tin dữ liệu client. Lý do xác nhận được lưu cùng đơn."

### Phút 5:00–5:40 — In A5 + QR, và phần MÔ PHỎNG (ký số, Zalo)
- **Mở:** hộp in đơn A5 (vừa bật ở nhịp trước); màn kết quả ký.
- **Chỉ vào:** mã QR trên đơn, mã đơn, **nhãn "MÔ PHỎNG"** cho chữ ký số.
- **MÔ PHỎNG — câu nói nguyên văn (BẮT BUỘC):**
  - Chữ ký số: **"Chữ ký số ở đây là MÔ PHỎNG: chúng tôi băm nội dung đơn và gắn nhãn, chưa gọi nhà cung cấp ký số thật. Nhãn này luôn hiện trên màn hình."**
  - Zalo: bấm "Gửi đơn qua Zalo" → chỉ mở **bản xem trước**. Nói: **"Nút Zalo là MÔ PHỎNG: không có tin nhắn nào được gửi. Bản xem trước không chứa thuốc hay chẩn đoán, số điện thoại đã che (091****678)."**
- **Câu hỏi hay gặp — "Đơn in ra có giá trị pháp lý chưa?":** "Chưa, khi chữ ký số và cổng còn mô phỏng. Giá trị pháp lý của đơn in khi chưa liên thông là câu hỏi mở, giải ở M1."

### Phút 5:40–6:40 — Liên thông cổng đơn thuốc quốc gia (MÔ PHỎNG)
- **Ai:** vẫn BS. Hà (hoặc chủ phòng khám). *Lưu ý: phụ tá không mở được màn này — cần quyền bác sĩ/chủ phòng khám.*
- **Mở:** tab **Liên thông**.
- **Số/điều sẽ hiện:** bảng điều khiển có **nhãn "CỔNG QUỐC GIA: MÔ PHỎNG"** và dòng trạng thái ("Trạng thái: đang chạy · cổng đã nhận N đơn").
- **Bấm:** "Mất kết nối cổng" rồi kê tiếp một đơn bằng "Kê lại đơn này": đơn đã ký hiện **"Chờ gửi lại"** kèm lý do, **không mất đơn**. Bật lại cổng ("Cổng đang chạy"): đơn **tự gửi được**, danh sách trống.
- **MÔ PHỎNG — câu nói nguyên văn:** **"Cổng đơn thuốc quốc gia là MÔ PHỎNG: bộ nối giả có nút chèn lỗi, dùng chung giao diện với bộ nối thật. Chưa có tài liệu API và sandbox của cổng thật, nên chưa gửi gì ra ngoài."**
- **Câu hỏi hay gặp — "Mất mạng cổng thì mất đơn không?":** "Không. Mỗi đơn đã ký ghi vào hộp thư đi cùng lúc với đơn; cổng lỗi thì đơn nằm lại và tự thử lại. Không mất đơn."

### Phút 6:40–7:40 — Ngoại tuyến trên một máy (nhịp quan trọng)
- **Ai:** BS. Hà, trên **một máy** (ngoại tuyến tính theo từng máy).
- **CÁCH NGẮT MẠNG — CHỈ dùng một trong hai (xem mục "Ngắt mạng an toàn" bên dưới):**
  - **Tắt Wi-Fi của máy trình diễn**, hoặc
  - **DevTools (F12) → tab Network → chọn "Offline"**.
  - **TUYỆT ĐỐI KHÔNG** ngắt bằng cách dừng container BFF/demo hay chặn cổng.
- **Điều sẽ hiện:** thanh trên đổi từ "Có mạng" → **"Mất mạng"**.
- **Bấm/gõ:** Tiếp đón → gõ tên người đang chờ: ô tìm ghi "Mất mạng: chỉ tìm trong N hồ sơ trên máy này", vẫn thấy dị ứng đã nạp. Tạo bệnh nhân mới → "Cấp số": số có nhãn **"(tạm)"**. Hàng chờ → "Gọi vào khám" → khám → "Ký & In": đơn A5 có nhãn **"KÝ KHI MẤT MẠNG"**, mã đơn sinh ngay trên máy; thanh trên ghi số mục chờ đồng bộ.
- **Thoát ngoại tuyến:** bỏ "Offline" (hoặc bật lại Wi-Fi): các mục **tự gửi**, thanh trên về "Có mạng"/"Đã đồng bộ hết". Máy chủ có đúng một bệnh nhân, một lượt khám, một đơn trùng mã đã in — **không mất, không trùng**.
- **Lưu ý sân khấu:** làm nhịp này trên bản **build/preview** (có service worker giữ vỏ ứng dụng) nếu muốn tải lại trang lúc mất mạng. Trên demo `:8081` (đã là bản build) thì được.
- **Câu hỏi hay gặp — "Hai máy có thấy nhau khi mất Internet không?":** "Không ở M0. Ngoại tuyến là của từng máy; người được cấp số ở máy lễ tân chỉ hiện ở máy bác sĩ khi có mạng lại. Đồng bộ nhiều máy là phần ở 'Chưa làm'."

### Phút 7:40–9:00 — Thời gian khám + Nhật ký truy cập (tab chủ phòng khám)
- **Ai:** chủ phòng khám (đăng nhập `noi-owner`).
- **Mở:** tab **Thời gian khám**.
- **Số sẽ hiện:** bảng p50/p90 theo bác sĩ và dòng "Toàn phòng khám" (ví dụ ~20 lượt, p50 ~58s / p90 ~110s), so với mục tiêu 60/120 giây.
- **BẮT BUỘC nói khi mở màn này (nhãn trung thực):** **"Các con số p50/p90 này tính từ DỮ LIỆU DEMO MÔ PHỎNG, không phải số đo nghiệm thu M0-1 với bác sĩ thật. M0-1 đòi 3 bác sĩ thật mỗi người ≥10 lượt và CHƯA ĐO. Màn hình có ghi đúng câu này ngay dưới tiêu đề, và trang Phạm vi liệt kê M0-1 ở mục 'Chưa làm'."**
- **Mở:** tab **Nhật ký truy cập**: nhiều dòng (cấp số, mở hồ sơ, ký đơn, in, gửi cổng), **không chứa** tên bệnh nhân, thuốc, chẩn đoán.
- **Câu hỏi hay gặp — "Đã đạt mục tiêu 60 giây chưa?":** "Chưa khẳng định được: số đang xem là từ dữ liệu demo. Việc đo thật với bác sĩ (M0-1) là mục còn lại, công cụ đã sẵn sàng (`pnpm trial:up`)."

### Phút 9:00–9:40 — Trang "Phạm vi" + cách ly đa tenant
- **Mở:** tab **Phạm vi**: ba khối — **Đã làm thật / Mô phỏng (có nhãn) / Chưa làm ở M0**. Chỉ vào: ký số và cổng quốc gia ở "Mô phỏng"; **M0-1 (đo với 3 bác sĩ thật) ở "Chưa làm"**.
- **Chuyển tenant:** đăng nhập `nhi-owner` (phòng Nhi): hàng chờ 6 ca riêng, Metrics riêng, **không thấy** bệnh nhân/hàng chờ của phòng Nội.
- **Câu hỏi hay gặp — "Dữ liệu các phòng khám có tách nhau không?":** "Có. Mỗi phòng khám là một Medplum Project riêng; tenant lấy từ phiên đã ký (JWT), không từ tham số request. Nhật ký ghi trước khi trả dữ liệu, fail-closed."

### Phút 9:40–10:00 — Chốt
- **Nói:** "Lát cắt lõi — tiếp đón, hàng chờ, khám, kê đơn có quy tắc, in A5+QR, liên thông, ngoại tuyến — chạy thật trên FHIR. Ký số, cổng quốc gia, Zalo là mô phỏng có nhãn. Việc còn lại cho M0 là đo thời gian với bác sĩ thật (M0-1)."

---

## Ngắt mạng an toàn ở nhịp ngoại tuyến (ĐỌC KỸ)

- **Ngắt mạng CHỈ bằng tắt Wi-Fi hoặc DevTools → Network → Offline.** Hai cách này làm trình duyệt phát sự kiện `offline`/`online`, nên bật lại là về "Có mạng" ngay. Bài diễn tập tự động ngắt bằng `context.setOffline`, cùng cơ chế.
- **TUYỆT ĐỐI KHÔNG** ngắt bằng cách dừng container BFF/Medplum hoặc chặn cổng: trình duyệt không phát sự kiện nào, và dừng container Medplum có thể làm mất dữ liệu.
- Trường hợp "Wi-Fi còn nhưng máy chủ không tới được" (không có sự kiện trình duyệt): ứng dụng tự thăm dò `GET /api/health` mỗi ~12 giây và tự về "Có mạng" khi máy chủ hồi, kể cả khi hàng đợi rỗng; nút "Thử kết nối lại" trong danh sách Chờ đồng bộ bấm được để thử ngay. Bài `e2e:offline` kiểm đúng ca này.
- **Nếu thanh trên vẫn kẹt "Mất mạng" dù mạng đã ổn:** bấm "Thử kết nối lại", hoặc **F5** (tải lại trang). Dữ liệu chờ đồng bộ nằm trong kho mã hóa trên máy nên không mất khi tải lại.

---

## Checklist trước buổi và sự cố đã xảy ra

Danh sách kiểm tra máy dự phòng đầy đủ (cài đặt, dữ liệu demo, tắt/bật mạng, máy in) nằm ở mục **"Danh sách kiểm tra máy dự phòng" của `README.md`**. Dưới đây chỉ là phần riêng của buổi diễn.

### Video quay sẵn: CHƯA CÓ
Phương án cuối nếu cả hai máy hỏng là một video quay màn hình bản chạy thật đi hết kịch bản. **Video này chưa được quay**; quay là việc của người, và bài diễn tập tự động không thay thế nó. Khi quay xong, điền đường dẫn thật ở đây và cất file ngoài kho (USB hoặc đám mây, không commit):
- Đường dẫn video dự phòng: `__________________________` (chưa có)

### Kiểm tra ngay trước giờ diễn (pre-show)
- [ ] Docker Desktop **đang mở**; 3 container Medplum **Up** (xem sự cố "Medplum down" bên dưới).
- [ ] Bản build mở được ở địa chỉ trình diễn và đăng nhập được `noi-assistant`, `noi-doctor`, `noi-owner`.
- [ ] Chạy `pnpm demo:rehearsal` một lần cuối: `Đạt 25/25 bước`.

### Quy trình chuyển sang máy dự phòng
1. Nếu máy chính kẹt (ứng dụng treo, mất mạng không thoát): **F5** trước. Vẫn kẹt → chuyển màn hình sang **máy dự phòng** (đã mở sẵn bản build), tiếp tục từ nhịp đang dở.
2. Nếu cả hai máy không dùng được: dùng video quay sẵn **nếu đã có** (hiện CHƯA CÓ); nếu chưa, trình bày bằng ảnh chụp ở `apps/clinic-web/e2e/screenshots/` (do bài diễn tập sinh ra, không commit) và nói rõ với người nghe đây không phải bản chạy trực tiếp.
### Sự cố ĐÃ xảy ra và cách xử lý
- **Medplum down** (đã từng tắt 32 giờ mà không ai biết): kiểm `docker ps -a --filter name=medplum`. Ba container phải Up:
  - `6bdd98a57bb8` phongmach-medplum-medplum-server-1 (cổng 8103)
  - `396bce70e6ed` phongmach-medplum-postgres-1
  - `75c24bc8cbaf` phongmach-medplum-redis-1

  Nếu Exited: `docker start 396bce70e6ed 75c24bc8cbaf`, chờ healthy, rồi `docker start 6bdd98a57bb8`, rồi chờ `http://localhost:8103/healthcheck` trả `{"ok":true}`. **TUYỆT ĐỐI KHÔNG** `docker compose up/down/down -v` cho project `phongmach-medplum` (recreate làm mất container id, mất dữ liệu). Chỉ `docker start`.
- **Nạp dữ liệu lỗi vì thiếu tài khoản siêu quản trị Medplum** (làm đỏ lần chạy `pnpm demo:rehearsal` đầu tiên của M0-6): bước nạp dừng với "Không tìm thấy thông tin đăng nhập siêu quản trị cho http://localhost:8103" hoặc "`infra/medplum/.env` chưa có MEDPLUM_ADMIN_EMAIL/MEDPLUM_ADMIN_PASSWORD" (stack dựng trước T-SEC0). Tạo Project chỉ siêu quản trị làm được. Cách xử lý: đặt `MEDPLUM_ADMIN_EMAIL` và `MEDPLUM_ADMIN_PASSWORD` trong môi trường, hoặc chạy `node infra/medplum/secure-admin.mjs` một lần để khóa tài khoản mặc định và ghi tài khoản mới vào `.env` của stack, rồi chạy lại. Không in mật khẩu ra màn hình hay vào log.
- **Hạn mức đăng nhập Medplum: 5 lần/phút theo IP.** Đăng nhập dồn (hoặc chạy diễn tập liền mấy lần) có thể gặp **429** — chờ 1 phút rồi thử lại. **Không phải lỗi mã.**
- **Cổng 5173 bận** (nếu chạy bản dev): giao diện tự chạy ở **5183**, khi đó bài e2e cần đặt `E2E_URL` cho đúng cổng. `pnpm demo:rehearsal` dùng cổng 4173 (bản build) và 8114 (BFF); cổng đang bị tiến trình lạ giữ thì lệnh dừng và báo, đặt `DEMO_WEB_PORT`/`DEMO_BFF_PORT` sang cổng trống.
- **Docker Desktop chưa mở:** `up`/`start` sẽ báo lỗi daemon. Mở Docker Desktop, chờ nó sẵn sàng, thử lại.
- **Thanh trên kẹt "Mất mạng" dù mạng ổn:** "Thử kết nối lại" hoặc **F5** (xem mục "Ngắt mạng an toàn").

---

---

## Bài diễn tập tự động

```bash
pnpm demo:rehearsal                                  # ở gốc kho; cần stack Medplum đang chạy
DEMO_SKIP_BUILD=1 pnpm demo:rehearsal                # dùng apps/clinic-web/dist đang có, bỏ bước build
DEMO_WEB_PORT=4180 DEMO_BFF_PORT=8120 pnpm demo:rehearsal   # đổi cổng nếu 4173/8114 bận
```

Lệnh `infra/demo-rehearsal.mjs`: (1) nạp một cặp phòng khám demo mới (Nội tổng quát + Nhi, dữ liệu giả của `pnpm seed`, `DEMO_SEED_PATIENTS` mặc định 12) vào tệp phòng khám tạm ở `services/bff/.data/demo-rehearsal/`, (2) build giao diện, (3) chạy một BFF riêng ở cổng 8114 và `vite preview` ở **http://127.0.0.1:4173**, (4) chạy `apps/clinic-web/e2e/demo-rehearsal.mjs`, (5) dừng hai tiến trình do nó chạy, (6) chạy xanh thì xóa cặp phòng khám tạm: thu hồi tài khoản máy (`clientId`/`secret`), `$expunge` hai Project, xóa tệp phòng khám tạm và nhật ký truy cập của lần chạy. Chạy đỏ thì cặp đó được giữ lại để xem; lần chạy sau tự dọn trước khi nạp cặp mới, hoặc dọn tay bằng `pnpm demo:rehearsal:clean`. Hai phòng khám demo dùng chung không bị đụng tới. Cần tài khoản siêu quản trị Medplum (đăng nhập 2 lần mỗi lần chạy: nạp và dọn). Mất khoảng 3 phút, phần lớn là nạp dữ liệu (hạn mức FHIR mặc định của Medplum). CI chạy bài này ở job e2e trên Medplum thật, dùng lại bản build (`DEMO_SKIP_BUILD=1`).

Bài đi hết 7 nhịp của kịch bản 5.3 bằng giao diện (bấm, gõ như người dùng) và kiểm từng nhịp: (1) tiếp đón: tìm theo tên không dấu và 4 số cuối, cấp số, màn hình chờ; (2) bác sĩ khám, cảnh báo dị ứng và trùng hoạt chất, sửa, "Ký & In", A5 + QR (PDF đúng một trang), đồng hồ phiên khám, Zalo (mô phỏng); (3) liên thông: "Đã gửi", chèn lỗi cổng, "Chờ gửi lại", tự gửi lại; (4) ngắt mạng trên một máy: tìm trong bộ đệm, tạo bệnh nhân, số tạm, khám, ký, in "KÝ KHI MẤT MẠNG", bật mạng, đúng 1 bệnh nhân/lượt khám/đơn; (5) cách ly phòng Nhi và nhật ký truy cập không có PII; (6) "Thời gian khám" kèm nhãn dữ liệu demo mô phỏng; (7) trang "Phạm vi" và bảng T1–T10 trong kế hoạch. Nhịp nào hỏng thì bài in bước đã hỏng, chụp ảnh `apps/clinic-web/e2e/screenshots/demo-FAILED.png` và thoát mã 1.

Không tự động hóa được (người trình bày làm): chi phí hạ tầng trên mỗi phòng khám theo số đo, thư cam kết, rủi ro và phương án B (nội dung tài liệu); máy in thật (bài chỉ kiểm PDF A5). Bài **không quay video**.