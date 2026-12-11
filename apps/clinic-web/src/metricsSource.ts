/**
 * Số trên màn "Thời gian khám" có phải tính từ dữ liệu demo mô phỏng không (M0-6, nhãn trung thực).
 *
 * Có: chế độ demo (`AUTH_MODE=demo`) trên phòng khám demo (`pnpm seed`, e2e, `pnpm demo:rehearsal`) và trên phòng khám
 * DIỄN TẬP KỸ THUẬT của phiên thử (`thu-dien-tap-*`, do bài tự động đi). Không: phòng khám thử M0-1 (`thu-<phiên>`, mặc định
 * `thu-m0-1`, bác sĩ thật; xem services/bff/scripts/trial/common.ts) và đường `AUTH_MODE=real`, nơi số đo là thật.
 * Chưa biết chế độ (đang tải): không gắn nhãn, giống dải nhãn đầu màn hình.
 */
export function simulatedMetrics(mode: 'demo' | 'real' | undefined, tenantSlug: string): boolean {
  if (mode !== 'demo') return false;
  const trialWithRealDoctors = tenantSlug.startsWith('thu-') && !tenantSlug.startsWith('thu-dien-tap');
  return !trialWithRealDoctors;
}
