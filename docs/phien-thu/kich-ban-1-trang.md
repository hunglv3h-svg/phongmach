# Buổi đo M0-1: kịch bản 1 trang cho điều phối viên

Bản rút gọn của [`docs/phien-thu-bac-si.md`](../phien-thu-bac-si.md). Phiếu phản hồi (mục 8), phiếu quan sát (mục 9), mẫu biên bản (mục 10) và cách xử lý sự cố (mục 5) nằm ở đó. **Không ghi số M0-1 nào vào tài liệu trước khi 3 bác sĩ thật khám xong.** Số của bài diễn tập là số chạy thử kỹ thuật.

**Mục tiêu:** 3 bác sĩ thật, mỗi người ≥ 10 lượt tính số đo; p50 ≤ 60 giây, p90 ≤ 120 giây. Đồng hồ chạy từ lúc bấm "Gọi vào khám" đến lúc máy chủ nhận "Ký & In".

## 1. Trước buổi đo (vài ngày)

- [ ] Chủ dự án trả lời Q15–Q18: chuyên khoa từng bác sĩ (`noi`/`nhi`), máy cục bộ hay staging, đồng hồ tính đến lúc ký hay lúc in, ngưỡng áp cho từng người hay số gộp.
- [ ] Cố vấn y khoa duyệt bộ ca ([`ca-mo-phong.md`](ca-mo-phong.md)). Chưa duyệt thì chưa đo.
- [ ] In phiếu: `pnpm trial sheets`, mở `services/bff/.data/trial/phieu-ca/phieu-ca-noi.html` (và `-nhi`), in A4. Mỗi bác sĩ một bộ phiếu ca, một phiếu phản hồi (mục 8), một phiếu quan sát (mục 9).
- [ ] Trên **chính máy sẽ dùng**: `pnpm trial:rehearsal` phải in `Đạt 11/11`.
- [ ] Phân vai: 1 điều phối viên (chạy lệnh, đọc kết quả khám, bấm giờ in), 1–2 người đóng vai bệnh nhân, 1 người ghi phiếu quan sát.

## 2. Sáng hôm đo (15 phút)

Git Bash, ở gốc kho, Docker Desktop đang chạy:

```bash
pnpm install
pnpm stack:up        # nếu Medplum chưa chạy
pnpm trial:up        # giữ cửa sổ này mở; giao diện ở http://127.0.0.1:4175
```

Chrome hoặc Edge, cửa sổ rộng từ 1280 px, một tab, tắt tự điền và dịch trang. Cắm sạc, tắt thông báo và chế độ ngủ. Mở cửa sổ Git Bash thứ hai cho các lệnh dưới.

## 3. Mỗi bác sĩ (khoảng 45 phút; lần lượt bs1, bs2, bs3)

| # | Lệnh hoặc việc | Phút |
|---|---|---|
| 1 | Đón: dữ liệu giả, đang thử phần mềm chứ không chấm bác sĩ, ký số và cổng đơn thuốc là mô phỏng. Ghi "thông tin chung" của phiếu phản hồi. Không nêu mục tiêu 60 giây | 3 |
| 2 | `pnpm trial queue bs1 noi warmup` (3 ca làm quen; `nhi` nếu khám nhi). Bác sĩ đăng nhập "Bác sĩ thử 1" | |
| 3 | Hướng dẫn trên 3 ca làm quen cho tới khi bác sĩ nói đã quen. Chưa quen: `pnpm trial queue bs1 noi warmup round=2` | 10 |
| 4 | `pnpm trial clear` rồi `pnpm trial queue bs1 noi` (12 ca tính số đo) | |
| 5 | 12 ca: người đóng vai cầm phiếu, bác sĩ bấm "Gọi vào khám", điều phối viên đọc kết quả khám. Không gợi ý; kẹt quá 2 phút mới gợi ý và ghi lại. Bấm giờ tay từ "Ký & In" tới lúc giấy ra ở 3 ca | 20–25 |
| 6 | `pnpm trial clear` (báo lượt dở nếu có; `force` để hủy) | |
| 7 | Bác sĩ điền phiếu phản hồi ngay | 5–8 |
| 8 | Bác sĩ bấm "Đăng xuất" trước khi người sau vào | |

Bác sĩ 2, 3: thay `bs1` bằng `bs2`, `bs3`. Ba bác sĩ: 36 lượt tính số đo (mỗi người dư 2 so với mức 10).

## 4. Xuất và đọc số đo (ngay sau bác sĩ cuối)

```bash
pnpm trial export days=1     # days=1 nếu cả buổi nằm trong hôm nay; mặc định 30 ngày
```

Lệnh in bảng ra màn hình và ghi 3 tệp vào `services/bff/.data/trial/m0-1/export/`: `…-tom-tat.md` (bảng để chép vào biên bản), `…-luot-kham.csv` (mỗi lượt một dòng, mở bằng Excel), `…-tom-tat.json`.

Đọc bảng "Theo từng bác sĩ":

- **Số lượt** phải ≥ 10 ở cả ba dòng (cột "Đủ 10 lượt"). Ca làm quen đã tự bị loại.
- **p50, p90** (giây) và hai cột so với 60/120. Dòng "Gộp" là ba người cộng lại; chủ dự án đã chọn áp cho từng người hay cho số gộp (Q18).
- **Đo ở máy khám**, **Loại: giờ không hợp lý**, **Loại: dài hơn 30 phút**, **Mở rồi không ký**: khác 0 thì đối chiếu phiếu quan sát và ghi lý do vào biên bản.

Đối chiếu trước khi tin: đăng nhập "Điều phối viên", mở "Thời gian khám", chọn cùng khoảng ngày. Bảng trên màn hình phải trùng từng ô với bảng "Đối chiếu với màn hình" của bản xuất.

## 5. Ghi kết quả

1. Điền biên bản theo mẫu ở `docs/phien-thu-bac-si.md` mục 10: số lấy từ `…-tom-tat.md`, kèm commit đang chạy (`git rev-parse --short HEAD`), máy, trình duyệt. Đính kèm `…-tom-tat.md`, CSV và ba phiếu phản hồi. Tên thật của bác sĩ chỉ ghi ở biên bản, không đưa vào hệ thống.
2. Sau khi có biên bản: ghi số vào kế hoạch (mục 5.3 dòng M0-1, mục 5.9 đoạn "M0-THU", bảng 11.3 dòng M0-1) và `trang-thai-chuc-nang.md`; đổi dòng M0-1 ở trang "Phạm vi" (`apps/clinic-web/src/components/Scope.tsx`) từ "Chưa làm" sang kết quả đo.
3. `Ctrl+C` ở cửa sổ `pnpm trial:up`. Dữ liệu của phiên `m0-1` còn trong Medplum; chạy lại `pnpm trial:up` để tiếp tục hoặc xuất lại.
