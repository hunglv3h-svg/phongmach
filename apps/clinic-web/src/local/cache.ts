// Bộ đệm cho lúc mất mạng (kế hoạch, OFF-2 và OFF-4) và các hàm thuần dùng nó: tìm bệnh nhân trên máy, gộp hàng chờ của máy chủ
// với các thao tác chưa đồng bộ, cấp số tạm. Mọi bản ghi bộ đệm nằm trong kho mã hóa (`store.ts`), dạng rõ chỉ có id và ngày.
import { sortQueue, type AllergyView, type HistoryItem, type PrescriptionDetail, type QueueItem, type VisitSummary } from '@phongmach/clinical';
import { byId, classifyQuery, digitsOnly, foldName, normalizePhone, rankByPhoneSuffix, type PatientSummary } from '@phongmach/fhir-vn-model';
import { ATTENTION } from './deps';
import type { AnyOp, Op } from './ops';
import { isTerminal } from './store';

/** Một bệnh nhân trong bộ đệm: người trong hàng chờ hôm nay, hồ sơ đã mở trong ngày, hoặc người tạo trên máy này. */
export interface CachedPatient {
  patient: PatientSummary;
  /** Không có: máy chưa có dữ liệu dị ứng của người này (mở hồ sơ khi mất mạng thì đòi xác nhận `allergy-unknown`). */
  allergies?: AllergyView[];
  /** Chỉ có khi hồ sơ đã được mở lúc có mạng trong ngày. */
  history?: HistoryItem[];
  previous?: VisitSummary[];
  /** Chỉ với bệnh nhân tạo trên máy này: CCCD đầy đủ (máy chủ chỉ trả CCCD đã che), để tìm được khi mất mạng. */
  cccd?: string;
}

/** Ảnh chụp hàng chờ hôm nay lần gần nhất tải được từ máy chủ. */
export interface QueueSnapshot {
  day: string;
  items: QueueItem[];
  fetchedAt: string;
}

/** Đơn ký khi mất mạng, giữ trên máy để in lại (kể cả trước khi đồng bộ). */
export interface SignedOffline {
  detail: PrescriptionDetail;
  clinicName: string;
  /** id mục hoàn tất trong hàng đợi (= clientUuid của bản nháp). */
  completeOpId: string;
}

/**
 * Tìm trong bộ đệm khi mất mạng, cùng cách hiểu ô tìm của máy chủ (`classifyQuery`): tên không dấu theo tiền tố từng từ,
 * số điện thoại, đoạn số (4 số cuối xếp trước). CCCD chỉ tìm được với người tạo trên máy này (bộ đệm khác chỉ có CCCD đã che).
 */
export function searchLocal(query: string, entries: CachedPatient[], limit = 20): { results: PatientSummary[]; hasMore: boolean } {
  const intent = classifyQuery(query);
  let found: PatientSummary[];
  switch (intent.kind) {
    case 'empty':
      return { results: [], hasMore: false };
    case 'name':
      found = entries
        .filter((e) => {
          const words = foldName(e.patient.fullName).split(' ');
          return intent.tokens.every((t) => words.some((w) => w.startsWith(t)));
        })
        .map((e) => e.patient)
        // Nối byId sau localeCompare: hai người cùng tên không đổi chỗ giữa hai lần chạy.
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'vi') || byId(a, b));
      break;
    case 'phone':
      found = entries.filter((e) => e.patient.phone && normalizePhone(e.patient.phone) === intent.phone).map((e) => e.patient);
      break;
    case 'phone-fragment':
      found = rankByPhoneSuffix(
        entries.filter((e) => digitsOnly(e.patient.phone ?? '').includes(intent.digits)).map((e) => e.patient),
        intent.digits
      );
      break;
    case 'name+number':
      // AND tên (theo đầu-từ) VÀ đuôi số, rồi xếp đuôi khớp lên trước (byId tie-break trong rankByPhoneSuffix).
      // hasMore ở nhánh này tính theo prefix (found.length), KHÁC với BFF (đếm tập khớp-đúng _tag AND); nhưng không bao giờ
      // hiển thị: guard câu nhắc tắt cho cả kết quả `local` lẫn kind `name+number`, nên lệch online/offline là cố ý và vô hại.
      found = rankByPhoneSuffix(
        entries
          .filter((e) => {
            const words = foldName(e.patient.fullName).split(' ');
            const nameOk = intent.tokens.every((t) => words.some((w) => w.startsWith(t)));
            return nameOk && digitsOnly(e.patient.phone ?? '').endsWith(intent.digits);
          })
          .map((e) => e.patient),
        intent.digits
      );
      break;
    case 'cccd':
      found = entries.filter((e) => e.cccd === intent.cccd).map((e) => e.patient);
      break;
    default: {
      const _never: never = intent;
      return _never;
    }
  }
  return { results: found.slice(0, limit), hasMore: found.length > limit };
}

/** Dòng hàng chờ trên máy: của máy chủ, hoặc dựng từ thao tác chưa đồng bộ. */
export interface LocalQueueItem extends QueueItem {
  local?: {
    /** Số tạm cấp khi mất mạng, máy chủ chưa xác nhận (hiện "007 (tạm)"). */
    tentative?: boolean;
    /** Có thao tác trên máy chưa đồng bộ cho lượt này (cấp số, mở hồ sơ, kết thúc khám). */
    pending?: boolean;
    /** Một thao tác của lượt này bị máy chủ từ chối vì xung đột hoặc cần xử lý (OFF-7). */
    attention?: boolean;
    /** Máy chủ đã cấp số khác số tạm (OFF-2). */
    renumbered?: { from: number; to: number };
  };
}

/** id của lượt khám trên máy khi mục cấp số chưa có id máy chủ. */
const localVisitId = (op: Op<'checkin'>): string => op.body.payload.visitTmpId ?? op.id;

/**
 * Lượt khám của máy chủ ứng với các mục cấp số CHƯA XONG trên máy: id trên máy (id tạm) → id máy chủ, khớp theo `clientUuid`
 * của lần cấp số (không phân biệt hoa thường). Có khi yêu cầu cấp số tới được máy chủ mà phản hồi không về: máy chủ đã có lượt
 * khám, máy vẫn giữ mục cấp số với id tạm. Khớp theo `clientUuid` vì nó chỉ đúng một lần bấm "Cấp số"; KHÔNG khớp theo bệnh
 * nhân và ngày (gộp nhầm người khám hai lượt trong một ngày). Máy chủ không trả `clientUuid` (bản cũ): không khớp gì.
 */
export function adoptedVisits(serverItems: QueueItem[], ops: AnyOp[]): Map<string, string> {
  const byUuid = new Map(serverItems.filter((i) => i.clientUuid).map((i) => [i.clientUuid!.toLowerCase(), i.id]));
  const out = new Map<string, string>();
  if (byUuid.size === 0) return out;
  for (const op of ops) {
    if (op.meta.kind !== 'checkin' || isTerminal(op.meta.status)) continue;
    const checkin = op as Op<'checkin'>;
    const serverId = byUuid.get(checkin.body.payload.body.clientUuid.toLowerCase());
    if (serverId) out.set(localVisitId(checkin), serverId);
  }
  return out;
}

/**
 * Gộp hàng chờ của máy chủ với các thao tác trên máy (OFF-2, N3): người cấp số khi mất mạng hiện với số tạm, lượt đã mở
 * hoặc đã ký trên máy hiện đúng trạng thái dù máy chủ chưa biết. `ops` theo thứ tự hàng đợi, chỉ của hôm nay.
 * Mỗi lượt khám đúng một dòng: mục cấp số chưa xong mà máy chủ đã có lượt khám của nó (`adoptedVisits`) thì dùng dòng của máy chủ.
 */
export function mergeQueue(snapshot: QueueItem[], ops: AnyOp[], ids: Map<string, string>, me: { id: string; name: string }): LocalQueueItem[] {
  const items = new Map<string, LocalQueueItem>(snapshot.map((i) => [i.id, { ...i }]));
  const adopted = adoptedVisits(snapshot, ops);
  // Mục cấp số đã kết thúc mà không có kết quả lẫn ánh xạ (người dùng đã đóng mục kẹt), trong khi máy chủ thật ra đã tạo lượt khám:
  // dùng dòng của máy chủ. Dựng thêm dòng tạm thì hai dòng cùng clientUuid, cùng khóa dòng ở hàng chờ (Q-ROW).
  const byUuid = new Map(snapshot.filter((i) => i.clientUuid).map((i) => [i.clientUuid!.toLowerCase(), i.id]));
  const serverIdOf = (localId: string) => ids.get(localId) ?? adopted.get(localId);
  const find = (visitId: string) => items.get(serverIdOf(visitId) ?? visitId) ?? items.get(visitId);
  // Mở hồ sơ, ký: áp cả khi máy chủ đã nhận ('done'). Hàng chờ đang có (ảnh chụp, lần tải đang dùng lại) có thể cũ hơn lúc máy chủ
  // nhận; trạng thái lượt khám trên máy chủ chỉ đi một chiều (chờ → đang khám → xong) nên áp lại không sai khi nó đã mới hơn.
  const applies = (op: AnyOp) => op.meta.status !== 'resolved';
  const mark = (item: LocalQueueItem, op: AnyOp) => {
    // Mục đã kết thúc (máy chủ nhận, hoặc người dùng đã đóng) không còn là "pending" trong hàng chờ trên máy.
    const done = isTerminal(op.meta.status);
    item.local = { ...item.local, ...(done ? {} : { pending: true }), ...(ATTENTION.has(op.meta.status) ? { attention: true } : {}) };
  };

  for (const op of ops) {
    if (op.meta.kind === 'checkin') {
      const { body, display } = (op as Op<'checkin'>).body.payload;
      const result = (op as Op<'checkin'>).body.result;
      const proposed = body.proposedNumber;
      const id = localVisitId(op as Op<'checkin'>);
      const serverId = result?.item.id ?? serverIdOf(id) ?? byUuid.get(body.clientUuid.toLowerCase());
      const known = serverId ? items.get(serverId) : undefined;
      if (known || result) {
        const item = known ?? { ...result!.item };
        if (proposed !== undefined && item.number !== proposed) item.local = { ...item.local, renumbered: { from: proposed, to: item.number } };
        if (!isTerminal(op.meta.status)) mark(item, op);
        items.set(item.id, item);
        continue;
      }
      const item: LocalQueueItem = {
        id,
        // Cùng định danh máy chủ sẽ trả cho lượt khám này: hàng chờ khóa dòng theo nó, nên khi id tạm đổi sang id máy chủ dòng
        // vẫn là cùng một phần tử (Q-ROW).
        clientUuid: body.clientUuid.toLowerCase(),
        number: proposed ?? 0,
        code: '',
        status: 'waiting',
        priority: body.priority,
        specialty: body.specialty,
        patientId: body.patientId,
        patientName: display.patientName,
        ...(display.birthDate ? { birthDate: display.birthDate } : {}),
        arrivedAt: body.arrivedAt ?? new Date(op.meta.createdAt).toISOString(),
        ...(body.reason ? { reason: body.reason } : {}),
        local: { tentative: true },
      };
      mark(item, op);
      items.set(id, item);
    } else if (op.meta.kind === 'open') {
      const { visitId, openedAt } = (op as Op<'open'>).body.payload;
      const item = find(visitId);
      if (!item) continue;
      if (applies(op) && item.status === 'waiting') {
        Object.assign(item, { status: 'in-exam', doctorUserId: me.id, doctorName: me.name, ...(openedAt ? { calledAt: openedAt } : {}) });
      }
      if (!isTerminal(op.meta.status)) mark(item, op);
    } else if (op.meta.kind === 'complete') {
      const { visitId } = (op as Op<'complete'>).body.payload;
      const item = find(visitId);
      if (!item) continue;
      if (applies(op) && (item.status === 'waiting' || item.status === 'in-exam')) item.status = 'done';
      if (!isTerminal(op.meta.status)) mark(item, op);
    }
  }
  return sortQueue([...items.values()]) as LocalQueueItem[];
}

/** Số tạm khi cấp số lúc mất mạng (OFF-2): số lớn nhất máy này biết trong ngày (của máy chủ và số tạm đã cấp) + 1. */
export function nextLocalNumber(items: QueueItem[]): number {
  return items.reduce((max, i) => Math.max(max, i.number), 0) + 1;
}
