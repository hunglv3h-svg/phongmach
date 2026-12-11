// Bộ nhớ đệm p50 theo bác sĩ (Lớp 1 của ETA), theo từng phòng khám. p50 thay đổi theo ngày chứ không theo giây, nên không cần
// truy vấn 14 ngày × 1000 lượt khám mỗi lần hàng chờ tải lại (5 giây/máy). Giữ trong TTL, xóa ngay khi phòng khám đó vừa
// hoàn tất một lượt khám (số liệu p50 vừa đổi). Mỗi tiến trình BFF một bản; nhiều BFF thì chậm nhất là TTL.

/** Thời gian giữ p50 trong bộ nhớ đệm. */
export const DOCTOR_P50_TTL_MS = 30_000;

interface Entry {
  key: string;
  expiresAt: number;
  value: Promise<Map<string, number>>;
}

export class DoctorP50Cache {
  private readonly entries = new Map<string, Entry>();

  constructor(
    private readonly ttlMs = DOCTOR_P50_TTL_MS,
    /** Đồng hồ đơn điệu của máy chủ (không phải `ctx.now()` của nghiệp vụ, vốn bị giữ cố định trong kiểm thử). */
    private readonly clock: () => number = () => performance.now()
  ) {}

  /**
   * p50 của phòng khám `tenant` cho cửa sổ `key` (ngày bắt đầu): dùng bản đã có nếu còn hạn, nếu không gọi `load` một lần.
   * Các yêu cầu đến cùng lúc dùng chung một lần tải. Tải lỗi thì không giữ lại, lần sau tải lại.
   */
  get(tenant: string, key: string, load: () => Promise<Map<string, number>>): Promise<Map<string, number>> {
    const now = this.clock();
    const hit = this.entries.get(tenant);
    if (hit && hit.key === key && hit.expiresAt > now) return hit.value;
    const value = load();
    const entry: Entry = { key, expiresAt: now + this.ttlMs, value };
    this.entries.set(tenant, entry);
    value.catch(() => {
      if (this.entries.get(tenant) === entry) this.entries.delete(tenant);
    });
    return value;
  }

  /** Phòng khám vừa hoàn tất một lượt khám: lần đọc sau tính lại p50. */
  invalidate(tenant: string): void {
    this.entries.delete(tenant);
  }
}
