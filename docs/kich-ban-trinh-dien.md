# Kịch bản trình diễn PHONGMACH — 10 phút (M0-6)

> Mục tiêu: lát cắt dọc chạy **thật trên Medplum**, trung thực về phần nào mô phỏng.
> Nền của kịch bản này là mục "Đi qua kịch bản trình diễn" trong `README.md` (bước 1–5) và mục "Giới hạn".
> Dữ liệu, cổng đăng nhập và số liệu kỳ vọng khớp với bài diễn tập tự động `pnpm demo:rehearsal`
> (`apps/clinic-web/e2e/demo-rehearsal.mjs`): mỗi nhịp dưới đây đều được bài đó lái và kiểm trên demo `:8081`.

## Chuẩn bị trước khi lên sân khấu

- Demo chạy bằng Docker, phục vụ ở **http://localhost:8081**:
  ```bash
  docker compose -p phongmach-demo -f infra/demo/docker-compose.yml up -d --build
  ```
  (Với project `phongmach-demo` thì `up -d --build` là ĐÚNG. Seed mất ~2 phút 38 giây với `SEED_PATIENTS=300`.)
- Stack Medplum (project `phongmach-medplum`) phải đang chạy — xem checklist cuối tài liệu. **Không bao giờ** `docker compose up/down` cho project đó.
- Mở sẵn hai tab trình duyệt (hoặc hai cửa sổ) ở `http://localhost:8081`: một cho **phụ tá/lễ tân**, một cho **bác sĩ**. Để sẵn DevTools (F12) ở tab bác sĩ cho nhịp ngoại tuyến.
- Chạy `pnpm demo:rehearsal` một lần ngay trước buổi để chắc mọi nhịp còn lái được và dữ liệu còn đúng kỳ vọng.

## Số liệu kỳ vọng (đã đo trên demo, dùng để nói đúng con số)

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
- **Bấm:** "Cấp số" cho một bệnh nhân; thêm người ưu tiên "Đã hẹn" → người đã hẹn được gọi trước. Mở **Hàng chờ**: thấy **6 ca** trạng thái trộn (1 đang khám, 3 chờ, 2 xong). Mở **Màn hình chờ**: chỉ số thứ tự và chữ cái đầu, không có họ tên.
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

Có một lỗi **đã được đo** trong ứng dụng (báo cáo đầy đủ: `.agents/tasks/dieu-tra-che-do-mat-mang.md` ở repo gốc): chế độ **"Mất mạng" KHÔNG tự thoát khi hàng đợi đồng bộ rỗng**. Cơ chế: cờ "có mạng" là phép AND của `browserOnline` (chỉ đổi theo sự kiện `online`/`offline` của trình duyệt) và `sync.online`; khi hết mục chờ, bộ máy đồng bộ không hẹn lượt chạy nào nữa nên không có nguồn nào đặt lại "có mạng". Đã tái hiện: sau khi mạng hồi, trang gửi **0 yêu cầu /api trong 90 giây**, vẫn hiện "Mất mạng", nút "Đồng bộ ngay" bị khóa.

**Lỗi này KHÔNG được sửa ở nhánh này** (thuộc một nhánh khác). Cách né:

- **Ngắt mạng CHỈ bằng tắt Wi-Fi hoặc DevTools → Network → Offline.** Hai cách này làm trình duyệt phát sự kiện `offline`/`online`, nên bật lại là thoát bình thường, **không dính lỗi**.
- **TUYỆT ĐỐI KHÔNG** ngắt bằng cách dừng container BFF/demo hay chặn cổng: cách đó giữ Wi-Fi còn mà máy chủ mất, trình duyệt không phát sự kiện nào, và ứng dụng **kẹt "Mất mạng" không có nút nào thoát**.

**Xử lý sự cố giữa buổi:** nếu thanh trên kẹt ở **"Mất mạng" dù mạng đã ổn** (có thể do Wi-Fi hội trường chập một nhịp làm một yêu cầu lỗi lúc hàng đợi rỗng), cách thoát là **F5 (tải lại trang)** — mất khoảng **5 ms**. Người trình diễn phải biết trước điều này; không có nút nào khác thoát được.

---

## Checklist máy dự phòng và sự cố đã xảy ra

### Chuẩn bị trước (advance setup)
- [ ] Máy chính và **máy dự phòng** đều cài sẵn Docker Desktop, đã `up -d --build` project `phongmach-demo`, mở được `http://localhost:8081`.
- [ ] **Video quay sẵn** bản chạy thật đi hết kịch bản (phương án cuối nếu cả hai máy hỏng). Tạo bằng:
  ```bash
  RECORD_VIDEO=1 pnpm demo:rehearsal
  ```
  Lệnh in ra đường dẫn file `.webm` (trong `apps/clinic-web/e2e/video/`). **Chép file đó ra USB/đám mây và điền đường dẫn thật vào đây trước buổi:**
  - Đường dẫn video dự phòng: `__________________________` (ví dụ `apps/clinic-web/e2e/video/page@….webm`, không commit vào git — xem ghi chú cuối).
- [ ] Chạy `pnpm demo:rehearsal` trên **cả hai máy** và xác nhận 13/13 nhịp xanh.
- [ ] Hai tab trình duyệt mở sẵn (phụ tá + bác sĩ), DevTools sẵn ở tab bác sĩ.

### Kiểm tra ngay trước giờ diễn (pre-show)
- [ ] Docker Desktop **đang mở** (nếu không, container không chạy).
- [ ] 3 container Medplum **Up** (xem sự cố "Medplum down" bên dưới).
- [ ] `http://localhost:8081/api/session/demo-users` trả 2 tenant.
- [ ] Chạy `pnpm demo:rehearsal` một lần cuối: 13/13 nhịp xanh, hàng chờ demo không đổi.

### Quy trình chuyển sang máy dự phòng / video
1. Nếu máy chính kẹt (ứng dụng treo, mất mạng không thoát): **F5** trước. Vẫn kẹt → chuyển màn hình sang **máy dự phòng** (đã mở sẵn `:8081`), tiếp tục từ nhịp đang dở.
2. Nếu cả hai máy không dùng được: chuyển sang **video quay sẵn** ở đường dẫn ghi trên, thuyết minh theo dàn nhịp.

### Sự cố ĐÃ xảy ra và cách xử lý
- **Medplum down** (đã từng tắt 32 giờ mà không ai biết): kiểm `docker ps -a --filter name=medplum`. Ba container phải Up:
  - `6bdd98a57bb8` phongmach-medplum-medplum-server-1 (cổng 8103)
  - `396bce70e6ed` phongmach-medplum-postgres-1
  - `75c24bc8cbaf` phongmach-medplum-redis-1

  Nếu Exited: `docker start 396bce70e6ed 75c24bc8cbaf`, chờ healthy, rồi `docker start 6bdd98a57bb8`, rồi chờ `http://localhost:8103/healthcheck` trả `{"ok":true}`. **TUYỆT ĐỐI KHÔNG** `docker compose up/down/down -v` cho project `phongmach-medplum` (recreate làm mất container id, mất dữ liệu). Chỉ `docker start`.
- **Hạn mức đăng nhập Medplum: 5 lần/phút theo IP.** Đăng nhập dồn (hoặc chạy diễn tập liền mấy lần) có thể gặp **429** — chờ 1 phút rồi thử lại. **Không phải lỗi mã.**
- **Cổng 5173 bận** (nếu chạy bản dev thay vì demo Docker): giao diện tự chạy ở **5183**, khi đó bài e2e cần đặt `E2E_URL` cho đúng cổng. (Demo Docker luôn ở `:8081`, không dính việc này.)
- **Docker Desktop chưa mở:** `up`/`start` sẽ báo lỗi daemon. Mở Docker Desktop, chờ nó sẵn sàng, thử lại.
- **Thanh trên kẹt "Mất mạng" dù mạng ổn:** **F5** (xem mục "Ngắt mạng an toàn"). ~5 ms.

---

## Bài diễn tập tự động

```bash
pnpm demo:rehearsal                 # đi hết kịch bản trên demo :8081, ASSERT từng nhịp, in thời lượng từng nhịp + tổng
RECORD_VIDEO=1 pnpm demo:rehearsal   # như trên, kèm quay video bản chạy thật; in đường dẫn file .webm
E2E_URL=http://localhost:8081 pnpm demo:rehearsal   # trỏ chỗ khác nếu cần
```

Bài **chỉ đọc** và **tự dọn** (gọi `resetQueue()` ở đầu và cuối), không tạo/ký/cấp số vào hai phòng khám demo nên không làm hỏng thứ tự hàng chờ. Khi một nhịp hỏng, bài in **tên nhịp** hỏng và chụp màn hình (`apps/clinic-web/e2e/screenshots/demo-FAILED.png`).

### Ghi chú về quay video (kết quả thực tế trong môi trường này)
Đã chạy `RECORD_VIDEO=1 pnpm demo:rehearsal` trên môi trường phát triển (Windows, chrome-headless-shell của Playwright): **quay được** file `.webm` của bản chạy thật đi hết 13 nhịp, Playwright in đường dẫn file ra stdout. File video **không commit vào git** (thư mục `apps/clinic-web/e2e/video/` đã nằm trong `.gitignore`): nó là nhị phân sinh ra khi chạy, hãy chép ra USB/đám mây cho buổi diễn và điền đường dẫn vào checklist ở trên.
