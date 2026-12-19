import { mkdirSync, readFileSync } from 'node:fs';
import { open, type FileHandle } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Role } from './tenants.js';

export type AuditAction =
  | 'login'
  | 'search'
  | 'read'
  | 'create'
  | 'update'
  | 'audit-read'
  | 'queue-read'
  | 'queue-prefetch'
  | 'check-in'
  | 'remote-register'
  | 'remote-arrive'
  | 'remote-no-show'
  | 'reminder-preview'
  // Chưa có đường phát ở M0 (chỉ có xem trước, không worker); dành cho bộ gửi nhắc giờ T5/M1.
  | 'reminder-send'
  | 'queue-cancel'
  | 'visit-open'
  | 'visit-read'
  | 'visit-complete'
  | 'history-read'
  | 'note-read'
  | 'note-write'
  | 'prescription-read'
  | 'prescription-print'
  | 'prescription-retry'
  | 'prescription-reconcile'
  | 'visit-scan'
  | 'gateway-send'
  | 'gateway-sim'
  | 'metrics-read'
  | 'appointment-read'
  | 'appointment-create'
  | 'appointment-move'
  | 'appointment-cancel'
  | 'appointment-remind';

/**
 * Nhật ký truy cập do BFF ghi (T-AUD, A3). KHÔNG chứa nội dung truy vấn hay dữ liệu bệnh nhân:
 * chỉ ghi loại truy vấn, số kết quả và id tài nguyên.
 *
 * `tenant`/`userId` là optional VÌ nhánh đăng nhập tiền-phiên (action:'login', outcome:'denied') chưa có
 * danh tính (§4.5). Mọi action DỮ LIỆU khác bắt buộc có cả hai: `record()` (đường dữ liệu, app.ts) khẳng
 * định điều này lúc chạy và ném nếu thiếu — nên optional ở đây KHÔNG làm yếu bất biến #2 cho đường dữ liệu.
 * `recent(tenant)` lọc theo `tenant`, nên entry có `tenant` undefined (login/denied) không lọt vào màn
 * nhật ký theo-tenant của bất kỳ phòng khám nào.
 */
export interface AuditEntry {
  ts: string;
  requestId: string;
  tenant?: string;
  userId?: string;
  userName?: string;
  /** `system`: việc nền của BFF (hộp thư đi), không do người dùng gọi. */
  role: Role | 'system';
  action: AuditAction;
  outcome: 'ok' | 'denied' | 'error';
  /** Loại truy vấn; 'offline' khi thao tác được làm lúc mất mạng và gửi lên lúc đồng bộ. */
  queryKind?: string;
  resultCount?: number;
  resourceIds?: string[];
  /** Thao tác làm lúc mất mạng: giờ thao tác theo máy khách (máy khách khai, không kiểm chứng được); `ts` là lúc máy chủ nhận. */
  clientTs?: string;
}

export interface AuditSink {
  record(entry: AuditEntry): Promise<void>;
  /** Mới nhất trước. */
  recent(tenant: string, limit: number): Promise<AuditEntry[]>;
  close(): Promise<void>;
}

export class MemoryAuditSink implements AuditSink {
  readonly entries: AuditEntry[] = [];
  async record(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);
  }
  async recent(tenant: string, limit: number): Promise<AuditEntry[]> {
    return this.entries.filter((e) => e.tenant === tenant).slice(-limit).reverse();
  }
  async close(): Promise<void> {}
}

/**
 * Ghi nối tiếp NDJSON, đồng bộ xuống đĩa trước khi trả lời.
 * Chỉ dành cho M0: sang M1 chuyển ra kho bất biến ngoài ứng dụng (T-AUD).
 */
export class NdjsonAuditSink implements AuditSink {
  private handle: Promise<FileHandle>;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(private readonly path: string) {
    mkdirSync(dirname(path), { recursive: true });
    this.handle = open(path, 'a');
  }

  record(entry: AuditEntry): Promise<void> {
    const line = `${JSON.stringify(entry)}\n`;
    const write = this.chain.then(async () => {
      const h = await this.handle;
      await h.appendFile(line);
      await h.sync();
    });
    this.chain = write.catch(() => undefined);
    return write;
  }

  async recent(tenant: string, limit: number): Promise<AuditEntry[]> {
    await this.chain;
    let text = '';
    try {
      text = readFileSync(this.path, 'utf8');
    } catch {
      return [];
    }
    const out: AuditEntry[] = [];
    const lines = text.split('\n');
    for (let i = lines.length - 1; i >= 0 && out.length < limit; i--) {
      const line = lines[i];
      if (!line) continue;
      try {
        const e = JSON.parse(line) as AuditEntry;
        if (e.tenant === tenant) out.push(e);
      } catch {
        // dòng hỏng (ví dụ ghi dở khi mất điện) thì bỏ qua
      }
    }
    return out;
  }

  async close(): Promise<void> {
    await this.chain;
    await (await this.handle).close();
  }
}
