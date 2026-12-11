// Đăng ký từ xa + giữ chỗ nhẹ: buildCheckIn remote, toQueueItem map planned-remote/remote/noShow/checkedInAt,
// sortQueue chen "ngay sau ca đang khám CÙNG CHUYÊN KHOA" (mutation: ĐỎ-KHI-GỠ khóa recall / giới hạn chuyên khoa).
import type { Encounter, Patient } from '@medplum/fhirtypes';
import { EXTENSIONS, buildPatient } from '@phongmach/fhir-vn-model';
import { describe, expect, it } from 'vitest';
import { buildCheckIn, sortQueue, toQueueItem, type QueueItem, type Specialty } from '../src/index.js';

const NOW = new Date('2026-10-20T12:00:00Z');
const UUID = '11111111-1111-4111-8111-111111111111';
const patient: Patient = { ...buildPatient({ clientUuid: UUID, fullName: 'Nguyễn Văn An', birthDate: '1985-03-15' }), id: 'p1' };

describe('buildCheckIn: đăng ký từ xa vs khách tại quầy', () => {
  it('remote=true: status planned, có extension origin=remote; priority do route truyền vào (appointment)', () => {
    const e = buildCheckIn({ patientId: 'p1', clientUuid: UUID, specialty: 'nhi', priority: 'appointment', remote: true }, { day: '2026-10-20', number: 5, now: NOW });
    expect(e.status).toBe('planned');
    expect(e.extension).toEqual(expect.arrayContaining([{ url: EXTENSIONS.origin, valueCode: 'remote' }]));
  });

  it('walk-in (không remote): status arrived, KHÔNG có extension origin', () => {
    const e = buildCheckIn({ patientId: 'p1', clientUuid: UUID, specialty: 'noi', priority: 'normal' }, { day: '2026-10-20', number: 1, now: NOW });
    expect(e.status).toBe('arrived');
    expect(e.extension?.some((x) => x.url === EXTENSIONS.origin)).toBe(false);
  });
});

describe('toQueueItem: trạng thái hiển thị + cờ', () => {
  const withExt = (e: Encounter, ...ext: NonNullable<Encounter['extension']>): Encounter => ({ ...e, extension: [...(e.extension ?? []), ...ext], subject: { reference: 'Patient/p1' } });

  it('planned (đăng ký từ xa chưa tới) → planned-remote, remote=true', () => {
    const e = withExt({ ...buildCheckIn({ patientId: 'p1', clientUuid: UUID, specialty: 'nhi', priority: 'appointment', remote: true }, { day: '2026-10-20', number: 2, now: NOW }), id: 'e2' });
    const item = toQueueItem(e, patient)!;
    expect(item.status).toBe('planned-remote');
    expect(item.remote).toBe(true);
    expect(item.noShow).toBeUndefined();
  });

  it('đã check-in (arrived) nhưng vẫn là lượt từ xa: remote=true đọc từ origin, có checkedInAt', () => {
    const e = withExt(
      { ...buildCheckIn({ patientId: 'p1', clientUuid: UUID, specialty: 'nhi', priority: 'appointment', remote: true }, { day: '2026-10-20', number: 2, now: NOW }), id: 'e2', status: 'arrived' },
      { url: EXTENSIONS.checkedInAt, valueDateTime: NOW.toISOString() }
    );
    const item = toQueueItem(e, patient)!;
    expect(item.status).toBe('waiting');
    expect(item.remote).toBe(true);
    expect(item.checkedInAt).toBe(NOW.toISOString());
  });

  it('quay lại sau lỡ lượt: extension returnedAt → returnedAt; check-in đúng lượt không có returnedAt', () => {
    const base = { ...buildCheckIn({ patientId: 'p1', clientUuid: UUID, specialty: 'noi', priority: 'appointment', remote: true }, { day: '2026-10-20', number: 2, now: NOW }), id: 'e2', status: 'arrived' as const };
    const onTime = toQueueItem(withExt(base, { url: EXTENSIONS.checkedInAt, valueDateTime: NOW.toISOString() }), patient)!;
    expect(onTime.returnedAt).toBeUndefined();
    const returned = toQueueItem(withExt(base, { url: EXTENSIONS.checkedInAt, valueDateTime: NOW.toISOString() }, { url: EXTENSIONS.returnedAt, valueDateTime: NOW.toISOString() }), patient)!;
    expect(returned.returnedAt).toBe(NOW.toISOString());
  });

  it('no-show: có extension noShowAt → noShow=true, vẫn planned-remote', () => {
    const e = withExt(
      { ...buildCheckIn({ patientId: 'p1', clientUuid: UUID, specialty: 'nhi', priority: 'appointment', remote: true }, { day: '2026-10-20', number: 2, now: NOW }), id: 'e2' },
      { url: EXTENSIONS.noShowAt, valueDateTime: NOW.toISOString() }
    );
    const item = toQueueItem(e, patient)!;
    expect(item.status).toBe('planned-remote');
    expect(item.noShow).toBe(true);
  });
});

describe('sortQueue: nhóm 4 bậc + chen sau ca đang khám', () => {
  const mk = (number: number, status: QueueItem['status'], priority: QueueItem['priority'] = 'normal', specialty: Specialty = 'noi', extra: Partial<QueueItem> = {}): QueueItem => ({
    id: `e${number}`,
    number,
    code: `c${number}`,
    status,
    priority,
    specialty,
    patientId: `p${number}`,
    patientName: 'A B',
    arrivedAt: NOW.toISOString(),
    ...extra,
  });

  it('nhóm trạng thái: in-exam → waiting → planned-remote → done/cancelled', () => {
    const sorted = sortQueue([mk(1, 'done'), mk(2, 'planned-remote'), mk(3, 'waiting'), mk(4, 'in-exam'), mk(5, 'cancelled')]);
    expect(sorted.map((i) => i.status)).toEqual(['in-exam', 'waiting', 'planned-remote', 'done', 'cancelled']);
  });

  const back = (min: number) => ({ checkedInAt: new Date(NOW.getTime() + min * 60_000).toISOString(), returnedAt: new Date(NOW.getTime() + min * 60_000).toISOString() });

  // ĐỎ-KHI-GỠ khóa returnedAt: người quay lại sau no-show chen ngay sau ca đang khám,
  // trước những người chờ chưa từng lỡ lượt cùng nhóm ưu tiên.
  it('chen sau ca đang khám: người quay lại sau lỡ lượt (returnedAt) đứng trước người chờ thường cùng nhóm', () => {
    const sorted = sortQueue([
      mk(1, 'in-exam'),
      mk(5, 'waiting', 'normal'), // số nhỏ hơn nhưng chưa từng lỡ lượt
      mk(9, 'waiting', 'normal', 'noi', back(0)), // vừa quay lại
    ]);
    expect(sorted.map((i) => i.number)).toEqual([1, 9, 5]);
  });

  // Quyết định của người dùng (review PR #35, finding 2/5): CHỈ người lỡ lượt được chen. Khách đăng ký từ xa tới quầy đúng
  // lượt (có checkedInAt, KHÔNG có returnedAt) giữ thứ tự theo số, kể cả khi tới quầy theo thứ tự ngược với số.
  // ĐỎ-KHI-GỠ: xếp theo checkedInAt (như bản cũ) thì số 20 tới quầy sớm sẽ lên trước số 5.
  it('khách từ xa tới đúng lượt giữ thứ tự số: checkedInAt KHÔNG làm chen hàng', () => {
    const sorted = sortQueue([
      mk(1, 'in-exam', 'appointment'),
      mk(5, 'waiting', 'appointment', 'noi', { remote: true, checkedInAt: new Date(NOW.getTime() + 5 * 60_000).toISOString() }),
      mk(20, 'waiting', 'appointment', 'noi', { remote: true, checkedInAt: NOW.toISOString() }),
      mk(7, 'waiting', 'appointment'), // khách tại quầy, có hẹn
    ]);
    expect(sorted.map((i) => i.number)).toEqual([1, 5, 7, 20]);
  });

  it('nhiều người quay lại cùng nhóm: ai quay lại trước đứng trước, rồi tới người chưa lỡ lượt theo số', () => {
    const sorted = sortQueue([mk(3, 'waiting'), mk(9, 'waiting', 'normal', 'noi', back(10)), mk(8, 'waiting', 'normal', 'noi', back(20)), mk(4, 'waiting')]);
    expect(sorted.map((i) => i.number)).toEqual([9, 8, 3, 4]);
  });

  // Không vượt mặt urgent: người quay lại 'normal' vẫn sau urgent 'waiting'.
  it('người quay lại không vượt mặt urgent', () => {
    const sorted = sortQueue([
      mk(1, 'in-exam'),
      mk(2, 'waiting', 'urgent'),
      mk(9, 'waiting', 'normal', 'noi', back(0)),
    ]);
    expect(sorted.map((i) => i.number)).toEqual([1, 2, 9]);
  });

  // Finding 1 (review PR #35): phép so sánh cũ không bắc cầu (A < C, C < B, B < A) nên kết quả phụ thuộc thứ tự Medplum trả về.
  // ĐỎ-KHI-GỠ khóa tính trước: so cặp theo chuyên khoa như bản cũ cho ra nhiều thứ tự khác nhau trên các hoán vị dưới đây.
  it('thứ tự toàn phần: MỌI hoán vị của cùng một tập lượt cho ra đúng một kết quả', () => {
    const sample = [
      mk(9, 'waiting', 'normal', 'noi', back(0)), // A: nội quay lại
      mk(7, 'waiting', 'normal', 'nhi'), // B: nhi chờ
      mk(5, 'waiting', 'normal', 'noi'), // C: nội chờ, không lỡ lượt
      mk(6, 'waiting', 'normal', 'nhi', back(3)), // nhi quay lại
      mk(2, 'in-exam', 'normal', 'noi'),
      mk(4, 'waiting', 'urgent', 'nhi'),
      mk(11, 'planned-remote', 'appointment', 'noi', { remote: true }),
      mk(1, 'done'),
    ];
    const permutations = (xs: QueueItem[]): QueueItem[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
    const seen = new Set(permutations(sample).map((p) => sortQueue(p).map((i) => i.id).join(',')));
    expect(seen.size).toBe(1);
    // Trong từng chuyên khoa: người quay lại đứng đầu nhóm cùng ưu tiên; khác chuyên khoa không kéo nhau.
    const [only] = [...seen];
    const order = only!.split(',');
    const noiWaiting = order.filter((id) => ['e9', 'e5'].includes(id));
    const nhiNormal = order.filter((id) => ['e7', 'e6'].includes(id));
    expect(noiWaiting).toEqual(['e9', 'e5']);
    expect(nhiNormal).toEqual(['e6', 'e7']);
    expect(order[0]).toBe('e2');
    expect(order.indexOf('e4')).toBe(1); // urgent trước mọi người thường
    expect(order.slice(-2)).toEqual(['e11', 'e1']);
  });

  // M3 — ĐỎ-KHI-GỠ giới hạn recall theo chuyên khoa: người quay lại nhi chen sau ca đang khám NHI,
  // KHÔNG bị ca đang khám NỘI kéo lên/xuống, không vượt urgent cùng chuyên khoa.
  it('M3 — hai chuyên khoa + một người quay lại nhi: chen theo ca đang khám cùng chuyên khoa', () => {
    const items = [
      mk(1, 'in-exam', 'normal', 'noi'), // nội đang khám
      mk(2, 'in-exam', 'normal', 'nhi'), // nhi đang khám
      mk(4, 'waiting', 'normal', 'nhi'), // nhi chờ thường, chưa lỡ lượt
      mk(7, 'waiting', 'normal', 'nhi', back(0)), // nhi vừa quay lại
      mk(5, 'waiting', 'normal', 'noi'), // nội chờ thường
    ];
    const sorted = sortQueue(items);
    const nhiWaiting = sorted.filter((i) => i.specialty === 'nhi' && i.status === 'waiting').map((i) => i.number);
    // Trong nhóm nhi chờ: người quay lại (7) đứng trước người chưa lỡ lượt (4).
    expect(nhiWaiting).toEqual([7, 4]);
  });

  // M3b — ĐỎ-KHI-GỠ việc tính "chỗ" của người quay lại theo nhóm CÙNG chuyên khoa: khóa recall KHÔNG được so xuyên chuyên khoa.
  // Người nội quay lại (returnedAt, số 9) KHÔNG được chen trước người nhi đang chờ (số 5) chỉ vì có recall:
  // nhóm nội chỉ có số 9 nên chỗ của nó là 8,5 — vẫn sau số 5 của nhi.
  it('M3b — recall không vượt chuyên khoa: nội quay lại (số 9) KHÔNG chen trước nhi chờ (số 5)', () => {
    const items = [
      mk(2, 'in-exam', 'normal', 'noi'),
      mk(5, 'waiting', 'normal', 'nhi'), // nhi chờ, chưa lỡ lượt
      mk(9, 'waiting', 'normal', 'noi', back(0)), // nội vừa quay lại
    ];
    const waiting = sortQueue(items).filter((i) => i.status === 'waiting').map((i) => i.number);
    // Khác chuyên khoa → theo số thứ tự: 5 trước 9. Nếu recall so xuyên chuyên khoa thì 9 (recall 0) lên trước 5 → ĐỎ.
    expect(waiting).toEqual([5, 9]);
  });
});
