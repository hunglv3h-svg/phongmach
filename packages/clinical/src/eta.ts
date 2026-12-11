// Ước tính giờ khám (ETA) cho một lượt đang chờ. Hàm thuần, không phụ thuộc Medplum: test được bằng thời gian ảo.
import type { QueueItem, Specialty } from './dto.js';

/**
 * Hằng số dự phòng (Lớp 2): thời gian trung bình một lượt theo chuyên khoa, dùng khi chưa đủ số liệu p50 theo bác sĩ.
 * Ước tính thận trọng cho demo (nhi 8 phút, nội 10 phút); cấu hình được, hiệu chỉnh theo số liệu phiên thử M0-1.
 */
export const DEFAULT_FALLBACK_SECONDS: Record<Specialty, number> = { nhi: 480, noi: 600 };

/**
 * Số người thực sự còn trước mặt `target` trên danh sách đã `sortQueue`: đếm các lượt đứng TRƯỚC còn phải khám
 * (`in-exam` + `waiting` đã tới quầy), CHỈ cùng chuyên khoa với `target`. KHÔNG đếm `planned-remote` (chưa chắc tới
 * đúng lượt), `done`/`cancelled`, hay lượt khác chuyên khoa (mỗi chuyên khoa một luồng bác sĩ ở M0).
 */
export function peopleAhead(sorted: QueueItem[], target: QueueItem): number {
  let count = 0;
  for (const i of sorted) {
    if (i.id === target.id) break;
    if (i.specialty !== target.specialty) continue;
    if (i.status === 'in-exam' || i.status === 'waiting') count += 1;
  }
  return count;
}

export interface EtaInput {
  now: Date;
  /** peopleAhead (cùng chuyên khoa). */
  ahead: number;
  /** p50 theo BÁC SĨ của lượt (nếu lượt đã gán bác sĩ VÀ đủ số liệu); BFF chọn trước khi gọi. KHÔNG BAO GIỜ là all.p50. */
  p50Seconds?: number | undefined;
  /** Hằng số dự phòng theo chuyên khoa (Lớp 2). */
  fallbackSeconds: number;
}

export interface Eta {
  at: string;
  rough: boolean;
}

/**
 * Lớp 1 — p50 theo bác sĩ (nếu có và > 0): `at = now + ahead * p50Seconds`, `rough = false`.
 * Lớp 2 — hằng số dự phòng theo chuyên khoa: `at = now + ahead * fallbackSeconds`, `rough = true`.
 * KHÔNG có lớp "p50 theo chuyên khoa" và KHÔNG dùng all.p50 (trộn nhi+nội gây sai lệch).
 */
export function estimateEta(input: EtaInput): Eta {
  const useP50 = input.p50Seconds !== undefined && input.p50Seconds > 0;
  const seconds = useP50 ? input.p50Seconds! : input.fallbackSeconds;
  return { at: new Date(input.now.getTime() + input.ahead * seconds * 1000).toISOString(), rough: !useP50 };
}
