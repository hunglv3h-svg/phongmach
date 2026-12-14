// Giờ của "sân khấu hôm nay" trong seed-demo.ts: hàm THUẦN, tách riêng để bài unit import được
// (seed-demo.ts gọi main() ngay khi được nạp).
//
// Vì sao phải kẹp cả giờ KÝ: `planCompletion` tạo Task gửi cổng với `nextAttempt` = giờ ký (`buildSendTask({ now })`),
// và vòng gửi chỉ lấy Task có `nextAttempt ≤ giờ thật`. Nếu seed ký một lượt ở TƯƠNG LAI thì Task đó nằm trong
// "Đơn chưa gửi được" ở trạng thái "Đã ký" cho tới giờ ký ⇒ bài e2e chờ danh sách trống phải chờ 40–60+ giây
// (seed chạy trong khoảng 00:00 – 00:06 giờ VN; xem .agents/tasks/phongmach-outbox-resend-2026-12-12/diagnosis.md).
import { vnDay } from '@phongmach/clinical';

/** Mốc ms của 00:00 giờ VN của ngày chứa `now`. */
export function vnDayStart(now: Date): number {
  return Date.parse(`${vnDay(now)}T00:00:00+07:00`);
}

/**
 * Giờ đến của một lượt hôm nay: `now − minutesAgo`, kẹp HAI ĐẦU. Sàn là 00:05 giờ VN của hôm nay (để
 * listQueue(vnDay(now)) vẫn thấy lượt đó), trần là `now` (seed chạy lúc 00:02 thì sàn ở tương lai, mà hàng chờ
 * không được hiện "chờ −3 phút").
 */
export function todayArrival(now: Date, minutesAgo: number): Date {
  const floor = Date.parse(`${vnDay(now)}T00:05:00+07:00`);
  return new Date(Math.min(Math.max(now.getTime() - minutesAgo * 60_000, floor), now.getTime()));
}

/**
 * Giờ đến và độ dài phiên khám của một lượt "đã xong hôm nay". Bất biến:
 * - giờ ký `at + seconds·1000 ≤ now` (Task gửi cổng đến hạn ngay),
 * - `at ≥ 00:00 giờ VN của hôm nay` (hàng chờ hôm nay vẫn thấy lượt "xong"),
 * - `seconds` là số nguyên ≥ 0.
 * Ngoài vài phút đầu ngày thì trả đúng `{ at: todayArrival(now, minutesAgo), seconds }` (dữ liệu không đổi).
 * Khi giờ ký đó rơi vào tương lai thì ký đúng lúc `now` và lùi giờ đến, nhưng không lùi qua 00:00: phiên khám
 * chỉ ngắn lại khi từ 00:00 tới `now` chưa đủ `seconds` giây.
 */
export function todayDoneTimes(now: Date, minutesAgo: number, seconds: number): { at: Date; seconds: number } {
  const at = todayArrival(now, minutesAgo);
  if (at.getTime() + seconds * 1000 <= now.getTime()) return { at, seconds };
  const fit = Math.min(seconds, Math.floor((now.getTime() - vnDayStart(now)) / 1000));
  return { at: new Date(now.getTime() - fit * 1000), seconds: fit };
}
