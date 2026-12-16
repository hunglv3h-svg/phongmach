// Giờ của "sân khấu hôm nay" trong seed: lượt "đã xong" không được ký ở tương lai, và vẫn nằm trong ngày VN của lúc seed chạy.
// Giờ "Ký lúc" của dữ liệu demo không được ở tương lai so với lúc seed chạy (lần 8 và lần 9 của run CI 48820670499 từng ký ở tương lai).
import { describe, expect, it } from 'vitest';
import { vnDay } from '@phongmach/clinical';
import { todayArrival, todayDoneTimes, vnDayStart } from '../../scripts/seed-today.js';

const t = (iso: string) => new Date(iso);
const signedAt = (r: { at: Date; seconds: number }) => new Date(r.at.getTime() + r.seconds * 1000);

/**
 * Các cặp (minutesAgo, seconds) của bốn lượt `state: 'done'` trong `today` của phòng Nội (`noi-tong-quat`) và phòng Nhi (`nhi`)
 * ở seed-demo.ts, thêm một ca biên.
 */
const DONE_PAIRS: Array<[number, number]> = [
  [55, 57],
  [40, 110],
  [50, 52],
  [35, 88],
  [1, 600],
];

describe('todayDoneTimes: giờ ký của lượt "đã xong hôm nay"', () => {
  it('lần 9 của CI (seed lúc 00:05:08 VN): ký đúng lúc seed, không phải 00:06:50, phiên khám giữ 110 giây', () => {
    const now = t('2026-12-12T00:05:08+07:00');
    const r = todayDoneTimes(now, 40, 110);
    expect(signedAt(r).toISOString()).toBe(now.toISOString());
    expect(signedAt(r).getTime()).toBeLessThanOrEqual(now.getTime());
    expect(vnDay(r.at)).toBe('2026-12-12');
    expect(r.seconds).toBe(110);
    expect(r.at.toISOString()).toBe(t('2026-12-12T00:03:18+07:00').toISOString());
  });

  it('lần 8 của CI (seed lúc 00:00:32 VN): phiên khám rút còn 32 giây, giờ đến 00:00:00 cùng ngày', () => {
    const now = t('2026-12-12T00:00:32+07:00');
    const r = todayDoneTimes(now, 40, 110);
    expect(signedAt(r).getTime()).toBeLessThanOrEqual(now.getTime());
    expect(vnDay(r.at)).toBe('2026-12-12');
    expect(r.seconds).toBe(32);
    expect(r.at.toISOString()).toBe(t('2026-12-12T00:00:00+07:00').toISOString());
  });

  it('ngày thường: dữ liệu không đổi so với trước', () => {
    const now = t('2026-12-12T10:00:00+07:00');
    expect(todayDoneTimes(now, 40, 110)).toEqual({ at: t('2026-12-12T09:20:00+07:00'), seconds: 110 });
    expect(todayDoneTimes(now, 55, 57)).toEqual({ at: t('2026-12-12T09:05:00+07:00'), seconds: 57 });
  });

  it('quét từng giây 23:58 → 00:15 giờ VN: không bao giờ ký ở tương lai, không rơi sang ngày khác, không đổi khi không cần', () => {
    const from = t('2026-12-11T23:58:00+07:00').getTime();
    const to = t('2026-12-12T00:15:00+07:00').getTime();
    for (let ms = from; ms <= to; ms += 1000) {
      const now = new Date(ms);
      for (const [minutesAgo, seconds] of DONE_PAIRS) {
        const r = todayDoneTimes(now, minutesAgo, seconds);
        const where = `${now.toISOString()} (${minutesAgo}, ${seconds})`;
        expect(signedAt(r).getTime(), `${where}: ký lúc ${signedAt(r).toISOString()} ở tương lai`).toBeLessThanOrEqual(ms);
        expect(vnDay(r.at), `${where}: giờ đến ${r.at.toISOString()} sang ngày khác`).toBe(vnDay(now));
        expect(Number.isInteger(r.seconds) && r.seconds >= 0, `${where}: seconds ${r.seconds}`).toBe(true);
        const arrival = todayArrival(now, minutesAgo);
        if (arrival.getTime() + seconds * 1000 <= ms) expect(r, `${where}: đổi dữ liệu dù không cần`).toEqual({ at: arrival, seconds });
      }
    }
  });

  it('đúng 0 giờ VN: phiên khám 0 giây, ký đúng lúc seed', () => {
    const now = t('2026-12-12T00:00:00.000+07:00');
    const r = todayDoneTimes(now, 40, 110);
    expect(r.seconds).toBe(0);
    expect(r.at.toISOString()).toBe(now.toISOString());
  });
});

describe('todayArrival: giữ hành vi kẹp hai đầu như trước', () => {
  it('sàn 00:05, trần now, ngày thường không kẹp', () => {
    expect(todayArrival(t('2026-12-12T00:30:00+07:00'), 55).toISOString()).toBe(t('2026-12-12T00:05:00+07:00').toISOString());
    const early = t('2026-12-12T00:02:00+07:00');
    expect(todayArrival(early, 55).toISOString()).toBe(early.toISOString());
    expect(todayArrival(t('2026-12-12T10:00:00+07:00'), 40).toISOString()).toBe(t('2026-12-12T09:20:00+07:00').toISOString());
  });

  it('vnDayStart là 00:00 giờ VN của ngày chứa now', () => {
    expect(new Date(vnDayStart(t('2026-12-12T00:00:32+07:00'))).toISOString()).toBe('2026-12-11T17:00:00.000Z');
    expect(new Date(vnDayStart(t('2026-12-11T23:59:59+07:00'))).toISOString()).toBe('2026-12-10T17:00:00.000Z');
  });
});
