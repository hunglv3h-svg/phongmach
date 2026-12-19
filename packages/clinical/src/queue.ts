import type { Encounter, Patient } from '@medplum/fhirtypes';
import { DomainError, EXTENSIONS, SYSTEMS, toPatientSummary } from '@phongmach/fhir-vn-model';
import type { DisplayBoard, DisplayItem, QueueItem, QueuePriority, QueueStatus, Specialty } from './dto.js';
import { PRIORITIES, SPECIALTIES } from './dto.js';

const ACT_CODE = 'http://terminology.hl7.org/CodeSystem/v3-ActCode';

/** YYYYMMDD-NNN */
export function visitCode(day: string, number: number): string {
  return `${day.replaceAll('-', '')}-${String(number).padStart(3, '0')}`;
}

const STATUS: Record<string, QueueStatus> = { arrived: 'waiting', planned: 'planned-remote', 'in-progress': 'in-exam', finished: 'done', cancelled: 'cancelled' };

export interface CheckInInput {
  patientId: string;
  clientUuid: string;
  specialty: Specialty;
  priority: QueuePriority;
  reason?: string | undefined;
  /** Đăng ký từ xa: lượt được tạo ở trạng thái `planned` + đánh dấu nguồn `remote` (giữ chỗ, chưa tới quầy). */
  remote?: boolean | undefined;
  /** Lịch hẹn của ngày đến mà lượt này dùng (BFF tự tìm, không nhận từ máy khách). */
  appointmentId?: string | undefined;
}

export function buildCheckIn(input: CheckInInput, ctx: { day: string; number: number; now: Date }): Encounter {
  if (!SPECIALTIES.includes(input.specialty)) throw new DomainError('invalid-state', 'Chuyên khoa không hợp lệ');
  if (!PRIORITIES.includes(input.priority)) throw new DomainError('invalid-state', 'Mức ưu tiên không hợp lệ');
  const reason = input.reason?.trim();
  return {
    resourceType: 'Encounter',
    // Đăng ký từ xa chưa tới quầy: 'planned'. Check-in tại quầy: 'arrived' (như cũ).
    status: input.remote ? 'planned' : 'arrived',
    class: { system: ACT_CODE, code: 'AMB', display: 'ambulatory' },
    identifier: [
      { system: SYSTEMS.clientUuid, value: input.clientUuid.toLowerCase() },
      { system: SYSTEMS.visitCode, value: visitCode(ctx.day, ctx.number) },
    ],
    subject: { reference: `Patient/${input.patientId}` },
    serviceType: { coding: [{ system: SYSTEMS.specialty, code: input.specialty }] },
    priority: { coding: [{ system: SYSTEMS.priority, code: input.priority }] },
    ...(input.appointmentId ? { appointment: [{ reference: `Appointment/${input.appointmentId}` }] } : {}),
    period: { start: ctx.now.toISOString() },
    ...(reason ? { reasonCode: [{ text: reason }] } : {}),
    extension: [
      { url: EXTENSIONS.queueNumber, valueInteger: ctx.number },
      // Dấu hiệu bền để biết lượt là đăng ký từ xa, kể cả sau khi đã `arrived` (toQueueItem đọc từ đây, không suy từ status).
      ...(input.remote ? [{ url: EXTENSIONS.origin, valueCode: 'remote' }] : []),
    ],
  };
}

/** Số thứ tự kế tiếp từ các lượt đã có trong ngày (không dựa vào bộ đếm chung để khỏi phải khóa). */
export function nextNumber(todays: Encounter[]): number {
  return todays.reduce((max, e) => Math.max(max, queueNumberOf(e) ?? 0), 0) + 1;
}

export function queueNumberOf(e: Encounter): number | undefined {
  return e.extension?.find((x) => x.url === EXTENSIONS.queueNumber)?.valueInteger;
}

export const specialtyOf = (e: Encounter): Specialty => (e.serviceType?.coding?.find((c) => c.system === SYSTEMS.specialty)?.code === 'nhi' ? 'nhi' : 'noi');

export const priorityOf = (e: Encounter): QueuePriority => {
  const code = e.priority?.coding?.find((c) => c.system === SYSTEMS.priority)?.code;
  return PRIORITIES.find((p) => p === code) ?? 'normal';
};

/**
 * UUID của lần cấp số tạo ra lượt khám. Lượt đã ký còn mang định danh của lần hoàn tất (`<uuid>:complete`, cùng hệ): bỏ qua,
 * chỉ lấy giá trị không có hậu tố.
 */
export const checkInUuidOf = (e: Encounter): string | undefined =>
  e.identifier?.find((i) => i.system === SYSTEMS.clientUuid && !!i.value && !i.value.includes(':'))?.value;

export function toQueueItem(e: Encounter, patient: Patient | undefined): QueueItem | undefined {
  const number = queueNumberOf(e);
  const code = e.identifier?.find((i) => i.system === SYSTEMS.visitCode)?.value;
  const patientId = e.subject?.reference?.replace('Patient/', '');
  if (!e.id || number === undefined || !code || !patientId || !e.period?.start) return undefined;
  const summary = patient ? toPatientSummary(patient) : undefined;
  const opened = e.extension?.find((x) => x.url === EXTENSIONS.examOpened)?.valueDateTime;
  const doctor = e.participant?.[0]?.individual?.display;
  const doctorUserId = e.participant?.[0]?.individual?.identifier?.value;
  const reason = e.reasonCode?.[0]?.text;
  const clientUuid = checkInUuidOf(e);
  // Đăng ký từ xa: đọc từ extension origin (bền qua planned → arrived), KHÔNG suy từ status.
  const remote = e.extension?.find((x) => x.url === EXTENSIONS.origin)?.valueCode === 'remote';
  const checkedInAt = e.extension?.find((x) => x.url === EXTENSIONS.checkedInAt)?.valueDateTime;
  const noShow = e.extension?.some((x) => x.url === EXTENSIONS.noShowAt) ?? false;
  const returnedAt = e.extension?.find((x) => x.url === EXTENSIONS.returnedAt)?.valueDateTime;
  const lastNotifiedEtaAt = e.extension?.find((x) => x.url === EXTENSIONS.reminderLastEtaAt)?.valueDateTime;
  return {
    id: e.id,
    number,
    code,
    status: STATUS[e.status ?? ''] ?? 'waiting',
    priority: priorityOf(e),
    specialty: specialtyOf(e),
    patientId,
    patientName: summary?.fullName ?? '(không rõ)',
    ...(summary?.birthDate ? { birthDate: summary.birthDate } : {}),
    arrivedAt: e.period.start,
    ...(opened ? { calledAt: opened } : {}),
    ...(doctor ? { doctorName: doctor } : {}),
    ...(doctorUserId ? { doctorUserId } : {}),
    ...(reason ? { reason } : {}),
    ...(clientUuid ? { clientUuid } : {}),
    ...(remote ? { remote: true } : {}),
    ...(checkedInAt ? { checkedInAt } : {}),
    ...(noShow ? { noShow: true } : {}),
    ...(returnedAt ? { returnedAt } : {}),
    ...(lastNotifiedEtaAt ? { lastNotifiedEtaAt } : {}),
  };
}

const PRIORITY_RANK: Record<QueuePriority, number> = { urgent: 0, appointment: 1, normal: 2 };

/** Nhóm trạng thái cho thứ tự gọi: đang khám → đang chờ (đã tới quầy) → đã đăng ký-chưa tới → đã xong/hủy. */
const statusGroup = (s: QueueStatus): number => (s === 'in-exam' ? 0 : s === 'waiting' ? 1 : s === 'planned-remote' ? 2 : 3);
/** Khóa xếp của một lượt: so từng phần tử theo thứ tự. Phần tử cuối là id nên hai lượt khác nhau không bao giờ ngang nhau. */
type SortKey = readonly [group: number, priority: number, slot: number, returnedAt: string, number: number, id: string];

const compareKeys = (a: SortKey, b: SortKey): number => {
  for (let k = 0; k < a.length; k++) {
    const x = a[k]!;
    const y = b[k]!;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
};

/**
 * Thứ tự gọi: đang khám trước, rồi đang chờ (cấp cứu/ưu tiên → đã hẹn → thường), rồi đã đăng ký-chưa tới, rồi đã xong/hủy.
 * Trong nhóm `waiting` cùng chuyên khoa và cùng mức ưu tiên: CHỈ người quay lại sau khi đã lỡ lượt (`returnedAt`) được chen
 * "ngay sau ca đang khám", tức đứng trước số nhỏ nhất của nhóm đó; nhiều người quay lại thì ai quay lại trước đứng trước.
 * Khách đăng ký từ xa tới đúng lượt (không lỡ lượt) giữ thứ tự theo số như mọi người khác.
 *
 * Khóa của mỗi lượt được tính MỘT LẦN trên cả danh sách rồi mới sắp (không so cặp theo ngữ cảnh), nên đây là một thứ tự
 * toàn phần: cùng một tập lượt luôn ra cùng một thứ tự, bất kể Medplum trả kết quả theo thứ tự nào.
 * Quy tắc cơ bản của M0; ưu tiên theo giờ hẹn là việc của M1.
 */
export function sortQueue(items: QueueItem[]): QueueItem[] {
  // Số nhỏ nhất của từng nhóm đang chờ (chuyên khoa + ưu tiên): chỗ của người quay lại là ngay trước số này.
  const head = new Map<string, number>();
  for (const i of items) {
    if (i.status !== 'waiting') continue;
    const lane = `${i.specialty}|${i.priority}`;
    head.set(lane, Math.min(head.get(lane) ?? Number.POSITIVE_INFINITY, i.number));
  }
  const keyOf = (i: QueueItem): SortKey => {
    if (i.status !== 'waiting') return [statusGroup(i.status), 0, i.number, '', i.number, i.id];
    const returned = i.returnedAt !== undefined;
    const slot = returned ? head.get(`${i.specialty}|${i.priority}`)! - 0.5 : i.number;
    return [statusGroup(i.status), PRIORITY_RANK[i.priority], slot, i.returnedAt ?? '', i.number, i.id];
  };
  return items
    .map((item) => ({ item, key: keyOf(item) }))
    .sort((a, b) => compareKeys(a.key, b.key))
    .map((x) => x.item);
}

/** "Nguyễn Văn An" → "N.V.A": chỉ chữ cái đầu của từng từ. */
export function initialsOf(fullName: string): string {
  return fullName
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => [...w][0]!.toUpperCase())
    .join('.');
}

export function toDisplayBoard(clinic: string, items: QueueItem[], now: Date): DisplayBoard {
  const pick = (i: QueueItem): DisplayItem => ({ number: i.number, initials: initialsOf(i.patientName), priority: i.priority });
  const sorted = sortQueue(items);
  return {
    clinic,
    now: now.toISOString(),
    inExam: sorted.filter((i) => i.status === 'in-exam').map(pick),
    waiting: sorted.filter((i) => i.status === 'waiting').map(pick),
  };
}

/**
 * Lượt khám sau khi bác sĩ mở hồ sơ. Gọi lại bởi cùng bác sĩ thì giữ nguyên (không đặt lại mốc thời gian).
 * `openedAt`: mở lúc mất mạng, mốc theo đồng hồ máy khách (đã kiểm tra hợp lý), được đánh dấu nguồn 'client' (OFF-3).
 */
export function markCalled(
  e: Encounter,
  doctor: { id?: string | undefined; name: string; userId?: string | undefined },
  now: Date,
  openedAt?: Date
): Encounter {
  const extension = [
    ...(e.extension ?? []).filter((x) => x.url !== EXTENSIONS.examOpened && x.url !== EXTENSIONS.examOpenedSource),
    { url: EXTENSIONS.examOpened, valueDateTime: (openedAt ?? now).toISOString() },
    ...(openedAt ? [{ url: EXTENSIONS.examOpenedSource, valueCode: 'client' }] : []),
  ];
  return {
    ...e,
    status: 'in-progress',
    participant: [
      {
        individual: {
          ...(doctor.id ? { reference: `Practitioner/${doctor.id}` } : {}),
          ...(doctor.userId ? { identifier: { system: SYSTEMS.user, value: doctor.userId } } : {}),
          display: doctor.name,
        },
      },
    ],
    extension,
  };
}
