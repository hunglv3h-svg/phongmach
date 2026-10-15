// Hằng hiển thị + logic nhỏ cho luồng hàng chờ, ĐẶT TẠI WEB (không import runtime từ package dùng chung).
// Web chỉ import *type* từ @phongmach/*; các nhãn/suy luận hiển thị dưới đây là bản sao web-local để giữ bất biến
// "web không chạm runtime của package dùng chung". Giá trị phải khớp với dto.ts để nhãn trên màn hình không lệch.
import type { QueueStatus, Specialty } from '@phongmach/clinical';

// Giữ đúng cách gọi trên màn hình như bản trước (Queue.tsx cũ): 'Đã xong'/'Đã hủy' — e2e và người dùng đang trông đợi.
export const QUEUE_STATUS_LABEL: Record<QueueStatus, string> = {
  'planned-remote': 'Đã đăng ký · chưa tới',
  waiting: 'Đang chờ',
  'in-exam': 'Đang khám',
  done: 'Đã xong',
  cancelled: 'Đã hủy',
};

export const SPECIALTIES: readonly Specialty[] = ['noi', 'nhi'];
export const SPECIALTY_LABEL: Record<Specialty, string> = { noi: 'Nội tổng quát', nhi: 'Nhi' };

/** Tuổi tròn (năm) từ ngày sinh YYYY-MM-DD; undefined nếu thiếu/không hợp lệ. Dùng để gợi ý chuyên khoa (nhi < 16). */
export function ageYears(birthDate: string | undefined, now = new Date()): number | undefined {
  if (!birthDate) return undefined;
  const [y, m, d] = birthDate.split('-').map(Number);
  if (!y || !m || !d) return undefined;
  let years = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) years -= 1;
  return years >= 0 ? years : undefined;
}
