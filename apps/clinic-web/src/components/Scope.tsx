const REAL = [
  'Tìm bệnh nhân theo tên không dấu, số điện thoại, 4 số cuối, CCCD; tạo nhanh; không tạo trùng',
  'Hàng chờ có cấp số, ưu tiên người đã hẹn/cấp cứu, màn hình chờ (chỉ số thứ tự và chữ cái đầu)',
  'Lịch hẹn tái khám có ngày giờ: gợi ý ngày theo "tái khám sau N ngày" trên đơn, đặt/đổi/hủy, danh sách đến hẹn theo ngày để gọi hoặc nhắn tay và đánh dấu đã nhắc (hệ thống không tự gửi tin); trùng giờ vẫn đặt được và hiện số người cùng giờ; người có hẹn hôm đó được tự ưu tiên khi cấp số; cần mạng',
  'Đăng ký khám từ xa (lễ tân cấp số trước khi khách tới) với giữ chỗ nhẹ: tới lượt mà khách chưa tới thì gọi tiếp, số không mất, khi khách đã lỡ lượt tới thì được chen ngay sau ca đang khám (khách tới đúng lượt giữ thứ tự theo số); giờ khám ước tính = số người chờ cùng chuyên khoa × thời gian một lượt (p50 theo bác sĩ khi lượt đã gán bác sĩ, nếu không dùng hằng số dự phòng theo chuyên khoa) — ước tính thô, giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự; thứ tự "chen sau ca đang khám" bảo đảm đúng khi mỗi chuyên khoa chỉ một bác sĩ hoạt động tại một thời điểm',
  'Khám một trang: sinh hiệu, triệu chứng, chẩn đoán ICD-10 gõ tắt, dị ứng, tiền sử, lịch sử khám',
  'Kê đơn: đơn mẫu, "kê lại" một nút, kiểm tra trùng hoạt chất, dị ứng, số ngày tối đa (30 ngày, mạn tính 90 ngày), thiếu CCCD; xác nhận kèm lý do được lưu',
  'In đơn A5 có mã QR; hộp thư đi không mất đơn khi cổng lỗi; trạng thái từng đơn; thử lại tự động và thủ công',
  'Bộ quét đối soát tìm đơn đã ký nhưng chưa được xếp hàng gửi (khoảng trống ghi kép) và tự xếp lại hàng gửi, idempotent theo mã đơn (không tạo đơn trùng)',
  'Đồng hồ phiên khám đo ở máy chủ, lượt làm lúc mất mạng đo bằng đồng hồ máy khám và đếm riêng (mục tiêu 60 giây); nhật ký truy cập; cách ly giữa hai phòng khám',
  'Đăng nhập nhân viên bằng mật khẩu (băm Argon2id) và xác thực hai bước TOTP bắt buộc cho chủ phòng khám và bác sĩ; vòng đời phiên có cấp, gia hạn (refresh xoay một lần) và thu hồi; tenant lấy từ phiên đã ký, không từ tham số request',
  'Ngoại tuyến trên từng máy: mất mạng vẫn tìm trong hồ sơ đã có trên máy, tạo bệnh nhân, cấp số tạm, gọi vào khám, khám, ký (chữ ký vẫn là mô phỏng) và in đơn có nhãn "ký khi mất mạng"; có mạng lại thì tự đồng bộ, không mất, không trùng (kiểm thử tự động 100 chu kỳ ngắt và khôi phục mạng)',
  'Dữ liệu trên máy (bản nháp, hàng đợi đồng bộ, bộ đệm hồ sơ) được mã hóa; thao tác bị máy chủ từ chối khi đồng bộ (xung đột, quy tắc kê đơn) luôn được báo, không tự bỏ, không ghi đè; bác sĩ xem được lý do, in lại tờ đơn đã lưu, và đánh dấu "đã xử lý" để mục rời danh sách (không gửi lên máy chủ, không ghi đè dữ liệu máy chủ)',
  'Chọn chủ đề giao diện Sáng / Tối ở góc trên bên phải; lựa chọn được nhớ trên từng máy (tùy chọn hiển thị, không phải dữ liệu bệnh nhân)',
];
const SIMULATED = [
  'Chữ ký số: băm nội dung đơn và gắn nhãn, chưa gọi nhà cung cấp ký số (T1)',
  'Cổng đơn thuốc quốc gia: bộ nối giả có nút chèn lỗi, cùng giao diện với bộ nối thật (chưa có tài liệu API và sandbox, TL34 Q1)',
  'Danh mục ICD-10, thuốc và đơn mẫu: tập con minh họa, chưa được cố vấn y khoa duyệt, chưa phải danh mục chính thức',
  'MFA qua OTP tin nhắn (SMS) và "thiết bị tin cậy": bộ nối giả cùng giao diện với bộ nối thật, chưa gửi tin thật (M1); TOTP là xác thực hai bước THẬT',
  'Gửi đơn qua Zalo: nút ở màn hình kết quả ký chỉ mở bản xem trước tin nhắn, không gửi gì; tin nhắn không có thuốc hay chẩn đoán (gửi thật cần bệnh nhân đồng ý và mẫu tin ZNS được duyệt, M1)',
  'Nhắc giờ chờ qua SMS/Zalo: chỉ hiện bản xem trước, không gửi; chống spam (ngưỡng lệch, im lặng tối thiểu, trần số tin); tin không chứa dữ liệu sức khỏe (gửi SMS thật cần brandname + đồng ý nhận tin, M1)',
];
/** Chỉ hiện khi số "Thời gian khám" đúng là từ dữ liệu demo mô phỏng (xem metricsSource.ts), không ở phòng khám thử M0-1. */
const M01_MISSING = 'M0-1 (đo thời gian mở hồ sơ đến in đơn với 3 bác sĩ thật, mỗi người ≥10 lượt) chưa đo: số p50/p90 ở màn "Thời gian khám" hiện tính từ dữ liệu demo mô phỏng';
const MISSING = [
  'Ngoại tuyến, phần chưa có: hai máy thấy nhau khi phòng khám mất Internet (mỗi máy tự làm, có mạng lại mới thấy nhau); hợp nhất tự động khi xung đột (bản này phát hiện, báo và cho xử lý tay — bác sĩ liên hệ bệnh nhân rồi đánh dấu đã xử lý; chưa tự đưa bản khám lên máy chủ)',
  'Ngoại tuyến, phần chưa có: chờ ký số và gửi cổng khi mất mạng ở mức đầy đủ; lưu toàn bộ danh sách bệnh nhân trên máy (chỉ có người trong hàng chờ hôm nay, hồ sơ đã mở trong ngày và người tạo trên máy này); mã PIN cho kho trên máy (khóa mã hóa nằm cùng máy với dữ liệu)',
  'Zalo, phần chưa có: gửi SMS/Zalo thật, kể cả tự nhắc người có lịch hẹn; khách tự đăng ký hoặc đặt lịch trực tuyến; khung giờ hẹn cứng',
  'Thu tiền, hóa đơn điện tử, bệnh án điện tử đầy đủ, tương tác thuốc, đơn thuốc cổ truyền',
  'Đồng ý điện tử, xuất/xóa dữ liệu theo yêu cầu, phân quyền chi tiết, nhiều cơ sở',
];

export function Scope({ simulatedMetrics }: { simulatedMetrics: boolean }) {
  const block = (title: string, items: string[], tone: string) => (
    <section className="card scope" aria-label={title}>
      <h2><span className={`badge ${tone}`}>{title}</span></h2>
      <ul>{items.map((i) => <li key={i}>{i}</li>)}</ul>
    </section>
  );
  return (
    <main className="page" data-testid="scope">
      <h1>Phạm vi bản trình diễn M0</h1>
      <p className="muted">Mọi thứ trên màn hình hoặc là thật, hoặc có nhãn "mô phỏng", hoặc nằm trong danh sách "chưa làm". Không có mục nào ở giữa.</p>
      <div className="scope-grid">
        {block('Đã làm thật', REAL, 'ok')}
        {block('Mô phỏng (có nhãn trên màn hình)', SIMULATED, 'warn')}
        {block('Chưa làm ở M0', simulatedMetrics ? [M01_MISSING, ...MISSING] : MISSING, 'muted')}
      </div>
    </main>
  );
}
