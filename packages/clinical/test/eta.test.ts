// Ước tính giờ khám (ETA): đếm người cùng chuyên khoa + hai lớp p50 (bác sĩ → hằng số dự phòng theo chuyên khoa).
// Thời gian ảo (now tiêm vào), KHÔNG sleep. Mỗi biện pháp an toàn có test ĐỎ-KHI-GỠ (ghi rõ ở comment).
import { describe, expect, it } from 'vitest';
import { DEFAULT_FALLBACK_SECONDS, estimateEta, peopleAhead, sortQueue, type QueueItem, type Specialty } from '../src/index.js';

const NOW = new Date('2026-10-20T12:00:00Z');

const mk = (number: number, status: QueueItem['status'], specialty: Specialty = 'noi', extra: Partial<QueueItem> = {}): QueueItem => ({
  id: `e${number}`,
  number,
  code: `c${number}`,
  status,
  priority: 'normal',
  specialty,
  patientId: `p${number}`,
  patientName: 'A B',
  arrivedAt: NOW.toISOString(),
  ...extra,
});

describe('peopleAhead', () => {
  it('đếm in-exam + waiting đứng trước, cùng chuyên khoa; bỏ qua planned-remote/done/cancelled', () => {
    const sorted = [
      mk(1, 'in-exam'),
      mk(2, 'waiting'),
      mk(3, 'done'),
      mk(4, 'cancelled'),
      mk(5, 'planned-remote'),
      mk(6, 'waiting'),
    ];
    expect(peopleAhead(sorted, sorted[5]!)).toBe(2); // chỉ e1 (in-exam) + e2 (waiting)
  });

  it('không đếm chính nó, không đếm người đứng SAU', () => {
    const sorted = [mk(1, 'in-exam'), mk(2, 'waiting'), mk(3, 'waiting')];
    expect(peopleAhead(sorted, sorted[0]!)).toBe(0);
    expect(peopleAhead(sorted, sorted[1]!)).toBe(1);
  });

  // ĐỎ-KHI-GỠ bộ lọc chuyên khoa (bỏ `if (i.specialty !== target.specialty) continue`): một bệnh nhân nhi
  // đứng sau 4 nội + 1 nhi phải thấy ahead=1 (chỉ 1 người nhi trước), KHÔNG phải 5.
  it('M1 — chỉ đếm cùng chuyên khoa: nhi sau 4 nội + 1 nhi → ahead = 1', () => {
    const sorted = [
      mk(1, 'in-exam', 'noi'),
      mk(2, 'waiting', 'noi'),
      mk(3, 'waiting', 'noi'),
      mk(4, 'waiting', 'noi'),
      mk(5, 'in-exam', 'nhi'),
      mk(6, 'waiting', 'nhi'), // target nhi
    ];
    expect(peopleAhead(sorted, sorted[5]!)).toBe(1);
  });
});

// Finding 5 (review PR #35): giờ báo khách đăng ký từ xa phải khớp thứ tự gọi thật khi khách tới quầy.
describe('peopleAhead khớp sortQueue', () => {
  const at = (min: number) => new Date(NOW.getTime() + min * 60_000).toISOString();
  const queue = [
    mk(1, 'in-exam'),
    mk(2, 'waiting', 'noi', { priority: 'normal' }),
    mk(3, 'waiting', 'noi', { priority: 'appointment' }),
    mk(4, 'waiting', 'noi', { priority: 'urgent' }),
    mk(6, 'waiting', 'noi', { priority: 'normal', checkedInAt: at(1), returnedAt: at(1) }),
    mk(8, 'waiting', 'noi', { priority: 'appointment', remote: true, checkedInAt: at(2) }),
    mk(9, 'planned-remote', 'noi', { priority: 'appointment', remote: true }),
    mk(10, 'planned-remote', 'noi', { priority: 'appointment', remote: true }),
    mk(5, 'waiting', 'nhi'),
  ];

  // ĐỎ-KHI-GỠ: đếm "mọi người đứng trước trên danh sách đã sắp" (bản cũ) thì lượt từ xa số 9 bị tính sau cả người thường (2, 6).
  it('lượt planned-remote được tính ở vị trí SẼ đứng khi check-in đúng lượt: sau cấp cứu và người có hẹn số nhỏ hơn, trước người thường', () => {
    const target = queue.find((i) => i.number === 9)!;
    // in-exam 1, urgent 4, appointment 3 và 8 → 4 người. Không đếm người thường 2, 6, không đếm planned-remote 10, không đếm nhi.
    expect(peopleAhead(queue, target)).toBe(4);
    // Sau khi check-in đúng lượt (không lỡ lượt), vị trí thật trên sortQueue đúng bằng con số đã báo.
    const arrived = queue.map((i) => (i.id === target.id ? { ...i, status: 'waiting' as const, checkedInAt: at(30) } : i));
    const lane = sortQueue(arrived).filter((i) => i.specialty === 'noi' && (i.status === 'in-exam' || i.status === 'waiting'));
    expect(lane.findIndex((i) => i.id === target.id)).toBe(4);
  });

  it('mọi lượt waiting: peopleAhead = số lượt cùng chuyên khoa còn phải khám đứng trước nó trên sortQueue', () => {
    const sorted = sortQueue(queue);
    for (const t of sorted.filter((i) => i.status === 'waiting')) {
      const before = sorted.slice(0, sorted.indexOf(t)).filter((i) => i.specialty === t.specialty && (i.status === 'in-exam' || i.status === 'waiting')).length;
      expect(peopleAhead(queue, t), `số ${t.number}`).toBe(before);
    }
  });

  it('không phụ thuộc thứ tự đầu vào', () => {
    const target = queue.find((i) => i.number === 10)!;
    expect(peopleAhead([...queue].reverse(), target)).toBe(peopleAhead(queue, target));
  });
});

describe('estimateEta', () => {
  it('Lớp 1 — p50 theo bác sĩ: at = now + ahead*p50, rough=false', () => {
    const eta = estimateEta({ now: NOW, ahead: 3, p50Seconds: 300, fallbackSeconds: 600 });
    expect(eta.rough).toBe(false);
    expect(eta.at).toBe(new Date(NOW.getTime() + 3 * 300 * 1000).toISOString()); // +15 phút
  });

  it('Lớp 2 — hằng số dự phòng theo chuyên khoa khi không có p50: rough=true', () => {
    const eta = estimateEta({ now: NOW, ahead: 2, fallbackSeconds: DEFAULT_FALLBACK_SECONDS.nhi });
    expect(eta.rough).toBe(true);
    expect(eta.at).toBe(new Date(NOW.getTime() + 2 * 480 * 1000).toISOString());
  });

  it('p50 <= 0 coi như không có → dùng hằng số dự phòng', () => {
    expect(estimateEta({ now: NOW, ahead: 1, p50Seconds: 0, fallbackSeconds: 600 }).rough).toBe(true);
  });

  // ĐỎ-KHI-GỠ: nếu thay fallback theo chuyên khoa bằng một giá trị trộn (all.p50), ETA sẽ sai lệch. Khẳng định
  // Lớp 2 dùng ĐÚNG hằng số theo chuyên khoa truyền vào: nhi=480s ≠ nội=600s cho cùng `ahead`.
  it('hai lớp đúng — KHÔNG dùng all.p50: nhi và nội ra giờ khác nhau theo hằng số dự phòng riêng', () => {
    const nhi = estimateEta({ now: NOW, ahead: 3, fallbackSeconds: DEFAULT_FALLBACK_SECONDS.nhi });
    const noi = estimateEta({ now: NOW, ahead: 3, fallbackSeconds: DEFAULT_FALLBACK_SECONDS.noi });
    expect(nhi.at).toBe(new Date(NOW.getTime() + 3 * 480 * 1000).toISOString());
    expect(noi.at).toBe(new Date(NOW.getTime() + 3 * 600 * 1000).toISOString());
    expect(nhi.at).not.toBe(noi.at);
  });
});
