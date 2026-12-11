// Hằng hiển thị + logic nhỏ RIÊNG của web cho luồng hàng chờ. Nhãn chuyên khoa / mức ưu tiên dùng chung lấy từ
// @phongmach/clinical như mọi màn hình khác (Queue, PatientDetail, Visit, RemoteRegister): không chép lại ở đây để khỏi lệch.
// Ranh giới thật của web là "không import @medplum/*", không phải "không import runtime của package dùng chung".
import type { QueueStatus } from '@phongmach/clinical';

// Cách gọi trạng thái RIÊNG của màn hàng chờ (khác QUEUE_STATUS_LABEL của dto: 'Đã xong'/'Đã hủy' thay vì 'Xong'/'Hủy')
// — e2e và người dùng đang trông đợi đúng chữ này.
export const QUEUE_STATUS_LABEL: Record<QueueStatus, string> = {
  'planned-remote': 'Đã đăng ký · chưa tới',
  waiting: 'Đang chờ',
  'in-exam': 'Đang khám',
  done: 'Đã xong',
  cancelled: 'Đã hủy',
};

/** Tuổi tròn (năm) từ ngày sinh YYYY-MM-DD; undefined nếu thiếu/không hợp lệ. Dùng để gợi ý chuyên khoa (nhi < 16). */
export function ageYears(birthDate: string | undefined, now = new Date()): number | undefined {
  if (!birthDate) return undefined;
  const [y, m, d] = birthDate.split('-').map(Number);
  if (!y || !m || !d) return undefined;
  let years = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) years -= 1;
  return years >= 0 ? years : undefined;
}
