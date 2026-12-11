// Nhắc giờ chờ: mẫu tin (không dữ liệu sức khỏe), chống spam (cap/quiet/delta/soon), no-show (missed), đọc/ghi trạng thái.
// Thời gian ảo (now tiêm vào), KHÔNG sleep. Reset trạng thái dùng chung trong beforeEach (ở đây state là biến cục bộ mỗi ca).
import type { Encounter } from '@medplum/fhirtypes';
import { EXTENSIONS } from '@phongmach/fhir-vn-model';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SPAM_POLICY,
  applyReminder,
  decideReminder,
  pickChannel,
  plannableVisits,
  readReminderState,
  reminderMessage,
  selectMilestone,
  type QueueItem,
  type ReminderDecision,
  type ReminderState,
} from '../src/index.js';

const P = DEFAULT_SPAM_POLICY;
const iso = (min: number) => new Date(Date.UTC(2026, 9, 20, 12, 0, 0) + min * 60_000).toISOString();
const NOW0 = new Date(iso(0));

describe('pickChannel: SMS → Zalo → không gửi', () => {
  it('ưu tiên SMS khi có SĐT', () => expect(pickChannel(true, true)).toBe('sms'));
  it('Zalo khi không có SĐT nhưng có Zalo', () => expect(pickChannel(false, true)).toBe('zalo'));
  it('không có cả hai → undefined', () => expect(pickChannel(false, false)).toBeUndefined());
});

describe('reminderMessage: nội dung tối giản, không dữ liệu sức khỏe', () => {
  const base = { clinic: 'Phòng khám Nhi An Bình', patientName: 'Nguyễn Văn An', number: 12, channel: 'sms' as const, phone: '0912345678' };

  it('registered có số + ETA; recipient đã che', () => {
    const msg = reminderMessage({ ...base, etaAt: iso(100), milestone: 'registered' });
    expect(msg.recipient).toBe('091****678');
    expect(msg.channel).toBe('sms');
    expect(msg.lines[0]).toBe('Phòng khám Nhi An Bình');
    expect(msg.lines.join(' ')).toContain('số thứ tự 12');
    expect(msg.params.etaText).toMatch(/khoảng \d{2}:\d{2}/);
  });

  it.each(['registered', 'soon', 'delayed', 'missed'] as const)('mốc %s: tin là 3 dòng văn bản thuần', (milestone) => {
    const msg = reminderMessage({ ...base, etaAt: milestone === 'missed' ? undefined : iso(100), milestone });
    expect(msg.lines).toHaveLength(3);
    for (const l of msg.lines) expect(l).not.toMatch(/[\r\n]/);
  });

  // ĐỎ-KHI-GỠ zaloField: tên có xuống dòng không thêm được dòng vào tin.
  it('zaloField lọc tên: xuống dòng/ký tự điều khiển không chèn thêm dòng', () => {
    const msg = reminderMessage({ ...base, patientName: 'Zq An\nXem: http://lua-dao\r\n', etaAt: iso(100), milestone: 'registered' });
    expect(msg.lines).toHaveLength(3);
    expect(msg.params.patientName).toBe('Zq An Xem: http://lua-dao');
  });

  // ĐỎ-KHI-GỠ maskPhone: recipient không bao giờ chứa SĐT đầy đủ.
  it('recipient che số: không còn số đầy đủ', () => {
    const msg = reminderMessage({ ...base, etaAt: iso(100), milestone: 'soon' });
    expect(JSON.stringify(msg)).not.toContain('0912345678');
    expect(msg.recipient).toBe('091****678');
  });

  it('không có SĐT: không có recipient', () => {
    const msg = reminderMessage({ clinic: 'PK', number: 1, channel: 'zalo', etaAt: iso(10), milestone: 'registered' });
    expect(msg).not.toHaveProperty('recipient');
  });

  it('tin không chứa dữ liệu sức khỏe dù truyền thừa (chỉ dùng các trường cho phép)', () => {
    const all = JSON.stringify(reminderMessage({ ...base, etaAt: iso(100), milestone: 'delayed' }));
    for (const forbidden of ['chẩn đoán', 'triệu chứng', 'Amoxicillin', 'J02', 'thuốc', 'Penicillin']) expect(all).not.toContain(forbidden);
  });
});

describe('readReminderState / applyReminder: round-trip trên Encounter', () => {
  const empty: Encounter = { resourceType: 'Encounter', status: 'planned', class: { code: 'AMB' } };

  it('state rỗng đọc ra sentCount=0', () => {
    expect(readReminderState(empty)).toEqual({ sentCount: 0 });
  });

  it('applyReminder soon: tăng sentCount, đặt lastSentAt, lastNotifiedEtaAt, sentSoon', () => {
    const dec: ReminderDecision = { send: true, milestone: 'soon', reason: 'soon' };
    const next = applyReminder(empty, dec, iso(100), NOW0);
    const st = readReminderState(next);
    expect(st.sentCount).toBe(1);
    expect(st.lastSentAt).toBe(NOW0.toISOString());
    expect(st.lastNotifiedEtaAt).toBe(iso(100));
    expect(st.sentSoon).toBe(true);
    expect(st.sentMissed).toBeUndefined();
  });

  it('applyReminder missed: đặt sentMissed, giữ sentCount tăng, KHÔNG đặt lastNotifiedEtaAt', () => {
    const dec: ReminderDecision = { send: true, milestone: 'missed', reason: 'missed' };
    const next = applyReminder(empty, dec, undefined, NOW0);
    const st = readReminderState(next);
    expect(st.sentMissed).toBe(true);
    expect(st.sentCount).toBe(1);
    expect(st.lastNotifiedEtaAt).toBeUndefined();
  });

  it('áp dụng nhiều lần cộng dồn, giữ cờ cũ (gồm sentMissed)', () => {
    let enc = applyReminder(empty, { send: true, milestone: 'missed', reason: 'missed' }, undefined, new Date(iso(0)));
    enc = applyReminder(enc, { send: true, milestone: 'delayed', reason: 'delayed' }, iso(140), new Date(iso(30)));
    const st = readReminderState(enc);
    expect(st.sentCount).toBe(2);
    expect(st.sentMissed).toBe(true);
    expect(st.lastNotifiedEtaAt).toBe(iso(140));
  });

  it('không để lại extension nhắc trùng (ghi đè sạch mỗi lần)', () => {
    const once = applyReminder(empty, { send: true, milestone: 'soon', reason: 'soon' }, iso(10), NOW0);
    const twice = applyReminder(once, { send: true, milestone: 'delayed', reason: 'delayed' }, iso(40), new Date(iso(30)));
    const counts = (twice.extension ?? []).filter((x) => x.url === EXTENSIONS.reminderSentCount);
    expect(counts).toHaveLength(1);
    expect(counts[0]!.valueInteger).toBe(2);
  });
});

describe('decideReminder: chống spam (thời gian ảo)', () => {
  const call = (over: Partial<Parameters<typeof decideReminder>[0]> = {}): ReminderDecision =>
    decideReminder({ now: NOW0, ahead: 10, noShow: false, state: { sentCount: 0 }, policy: P, ...over });

  // ĐỎ-KHI-GỠ bước (1): bỏ `sentCount >= maxPerVisit` → test này đỏ (sẽ gửi dù đã đạt trần).
  it('cap — đạt trần số tin thì không gửi', () => {
    const d = call({ ahead: 1, state: { sentCount: P.maxPerVisit } });
    expect(d).toEqual({ send: false, reason: 'cap' });
  });

  // ĐỎ-KHI-GỠ bước (2): bỏ kiểm quietMinutes → test này đỏ.
  it('quiet — chưa qua im lặng tối thiểu thì không gửi', () => {
    const d = call({ ahead: 1, state: { sentCount: 1, lastSentAt: iso(-(P.quietMinutes - 1)) } });
    expect(d).toEqual({ send: false, reason: 'quiet' });
  });

  it('qua im lặng tối thiểu thì được xét gửi', () => {
    const d = call({ ahead: 1, state: { sentCount: 1, lastSentAt: iso(-(P.quietMinutes)) } });
    expect(d.send).toBe(true);
    expect(d.milestone).toBe('soon');
  });

  // ĐỎ-KHI-GỠ bước (4) kiểm sentSoon: "sắp tới lượt" gửi lại nhiều lần.
  it('soon — chỉ gửi một lần (đã sentSoon thì thôi)', () => {
    expect(call({ ahead: P.soonAhead }).milestone).toBe('soon');
    const d = call({ ahead: P.soonAhead, state: { sentCount: 1, sentSoon: true } });
    expect(d.send).toBe(false);
    expect(d.reason).toBe('no-change');
  });

  // ĐỎ-KHI-GỠ điều kiện `>= deltaMinutes` ở bước (5).
  it('delta — chỉ gửi delayed khi ETA lệch >= ngưỡng so với tin gần nhất', () => {
    const belowThreshold = call({ ahead: 10, etaAt: iso(P.deltaMinutes - 1), state: { sentCount: 1, sentSoon: true, lastNotifiedEtaAt: iso(0) } });
    expect(belowThreshold.send).toBe(false);
    const atThreshold = call({ ahead: 10, etaAt: iso(P.deltaMinutes), state: { sentCount: 1, sentSoon: true, lastNotifiedEtaAt: iso(0) } });
    expect(atThreshold).toMatchObject({ send: true, milestone: 'delayed' });
  });
});

// Finding 6 (review PR #35): chọn mốc TRƯỚC, chống spam SAU; `missed` không bị im lặng tối thiểu/trần chặn.
describe('decideReminder: missed không bị chống spam chặn', () => {
  // ĐỎ-KHI-GỠ: kiểm cap trước khi chọn mốc (bản cũ) thì khách đã nhận 4 tin không bao giờ được mời quay lại.
  it('đã đạt trần maxPerVisit (registered + soon + 2 delayed) vẫn gửi missed', () => {
    const d = decideReminder({ now: NOW0, ahead: 0, noShow: true, state: { sentCount: P.maxPerVisit, sentSoon: true, lastSentAt: iso(-60) }, policy: P });
    expect(d).toEqual({ send: true, milestone: 'missed', reason: 'missed' });
  });

  // ĐỎ-KHI-GỠ: kiểm quiet trước khi chọn mốc thì lỡ lượt trong 15 phút sau tin delayed sẽ bị nuốt.
  it('trong im lặng tối thiểu (vừa gửi delayed 5 phút trước) vẫn gửi missed', () => {
    const d = decideReminder({ now: NOW0, ahead: 0, noShow: true, state: { sentCount: 2, lastSentAt: iso(-5) }, policy: P });
    expect(d).toMatchObject({ send: true, milestone: 'missed' });
  });

  it('missed có suất riêng: sau missed, trần maxPerVisit vẫn đếm đủ cho các tin khác', () => {
    // 3 tin thường + 1 missed = 4 = maxPerVisit, nhưng chỉ 3 tin thường tính vào trần → còn gửi được delayed.
    const state: ReminderState = { sentCount: P.maxPerVisit, sentMissed: true, sentSoon: true, lastSentAt: iso(-60), lastNotifiedEtaAt: iso(0) };
    expect(decideReminder({ now: NOW0, ahead: 10, etaAt: iso(P.deltaMinutes), noShow: false, state, policy: P })).toMatchObject({ send: true, milestone: 'delayed' });
    // 4 tin thường + missed: hết trần.
    expect(decideReminder({ now: NOW0, ahead: 10, etaAt: iso(P.deltaMinutes), noShow: false, state: { ...state, sentCount: P.maxPerVisit + 1 }, policy: P })).toEqual({ send: false, reason: 'cap' });
  });

  it('không có mốc nào thì lý do là no-change, không phải cap/quiet', () => {
    const d = decideReminder({ now: NOW0, ahead: 10, noShow: false, state: { sentCount: P.maxPerVisit, sentSoon: true, lastSentAt: iso(-1) }, policy: P });
    expect(d).toEqual({ send: false, reason: 'no-change' });
  });
});

// Finding 9 (review PR #35): một nguồn chọn mốc dùng chung cho xem trước và bộ gửi.
describe('selectMilestone: nguồn duy nhất của mốc tin', () => {
  const sel = (over: Partial<Parameters<typeof selectMilestone>[0]> = {}) => selectMilestone({ ahead: 10, noShow: false, state: { sentCount: 0 }, policy: P, ...over });
  it('chưa gửi tin nào → registered (xác nhận đăng ký); decideReminder gửi đúng mốc đó', () => {
    expect(sel().milestone).toBe('registered');
    expect(decideReminder({ now: NOW0, ahead: 10, noShow: false, state: { sentCount: 0 }, policy: P })).toMatchObject({ send: true, milestone: 'registered' });
  });
  it('no-show → missed; sắp tới → soon; đã có tin và ETA không đổi → không có mốc', () => {
    expect(sel({ noShow: true }).milestone).toBe('missed');
    expect(sel({ ahead: P.soonAhead }).milestone).toBe('soon');
    expect(sel({ state: { sentCount: 1, lastNotifiedEtaAt: iso(0) }, etaAt: iso(1) })).toEqual({ reason: 'no-change' });
  });
  it('decideReminder luôn chọn đúng mốc của selectMilestone khi được gửi (không có bộ quy tắc thứ hai)', () => {
    const states: ReminderState[] = [{ sentCount: 0 }, { sentCount: 1, lastNotifiedEtaAt: iso(0) }, { sentCount: 2, sentSoon: true, lastNotifiedEtaAt: iso(0) }, { sentCount: 1, sentMissed: true }];
    for (const state of states) {
      for (const ahead of [0, 2, 3, 10]) {
        for (const noShow of [false, true]) {
          const args = { ahead, noShow, state, policy: P, etaAt: iso(45) };
          const d = decideReminder({ now: NOW0, ...args });
          if (d.send) expect(d.milestone).toBe(selectMilestone(args).milestone);
        }
      }
    }
  });
  it('applyReminder registered ghi giờ đã báo khách (lastNotifiedEtaAt)', () => {
    const enc = applyReminder({ resourceType: 'Encounter', status: 'planned', class: { code: 'AMB' } }, { send: true, milestone: 'registered', reason: 'registered' }, iso(50), NOW0);
    expect(readReminderState(enc).lastNotifiedEtaAt).toBe(iso(50));
  });
});

describe('decideReminder: no-show (missed)', () => {
  // ĐỎ-KHI-GỠ nhánh noShow/sentMissed (bước 3).
  it('no-show chưa gửi missed → gửi đúng một missed', () => {
    const d = decideReminder({ now: NOW0, ahead: 0, noShow: true, state: { sentCount: 0 }, policy: P });
    expect(d).toMatchObject({ send: true, milestone: 'missed' });
  });

  it('no-show đã gửi missed → không gửi lại; KHÔNG xét soon/delayed khi no-show', () => {
    const d = decideReminder({ now: NOW0, ahead: 0, etaAt: iso(999), noShow: true, state: { sentCount: 1, sentMissed: true, lastSentAt: iso(-100) }, policy: P });
    expect(d.send).toBe(false);
    expect(d.reason).toBe('missed-sent');
  });

  it('no-show → arrive giữ sentMissed (không phát lại missed), có thể phát delayed', () => {
    // Sau arrive: noShow=false, sentMissed vẫn true, ETA tính được lại và lệch đủ ngưỡng.
    const d = decideReminder({
      now: NOW0,
      ahead: 10,
      etaAt: iso(P.deltaMinutes + 5),
      noShow: false,
      state: { sentCount: 1, sentMissed: true, sentSoon: true, lastSentAt: iso(-(P.quietMinutes)), lastNotifiedEtaAt: iso(0) },
      policy: P,
    });
    expect(d).toMatchObject({ send: true, milestone: 'delayed' });
  });

  // M5 — ĐỎ-KHI-GỠ: nếu code đặt lại sentSoon=false lúc arrive, test này đỏ (phát soon thừa).
  it('M5 — no-show → arrive với sentSoon=true từ trước, ahead nhỏ: KHÔNG phát lại soon', () => {
    const d = decideReminder({
      now: NOW0,
      ahead: 1, // <= soonAhead
      etaAt: iso(5),
      noShow: false,
      state: { sentCount: 2, sentMissed: true, sentSoon: true, lastSentAt: iso(-(P.quietMinutes)), lastNotifiedEtaAt: iso(0) },
      policy: P,
    });
    expect(d.milestone).not.toBe('soon');
    // ETA iso(5) chỉ lệch 5 phút < delta → không delayed; không soon → no-change
    expect(d.send).toBe(false);
  });
});

describe('decideReminder: hàng kẹt, now trôi (M3) — không spam, ưu tiên missed > soon > delayed', () => {
  // Hàng kẹt: ahead không đổi, now trôi. Mô phỏng nhiều vòng Plan; đếm số tin thực gửi.
  it('số tin delayed bị quiet/cap giới hạn, không mỗi vòng một tin', () => {
    let state: ReminderState = { sentCount: 0, sentSoon: true, lastNotifiedEtaAt: iso(0) };
    let sent = 0;
    // 240 vòng (mỗi vòng 1 phút); ETA = now + ahead*p50 trôi theo now.
    for (let min = 0; min < 240; min++) {
      const now = new Date(iso(min));
      const etaAt = new Date(now.getTime() + 10 * 600_000).toISOString(); // ahead=10, p50=600s
      const d = decideReminder({ now, ahead: 10, etaAt, noShow: false, state, policy: P });
      if (d.send) {
        state = toState(applyState(state, d, etaAt, now));
        sent++;
      }
    }
    // Trần maxPerVisit chặn tổng số tin.
    expect(sent).toBeLessThanOrEqual(P.maxPerVisit);
    expect(sent).toBeGreaterThan(0);
  });

  it('ưu tiên missed > soon > delayed khi nhiều điều kiện cùng thỏa', () => {
    // noShow=true + ahead nhỏ + ETA lệch: phải chọn missed.
    const d = decideReminder({ now: NOW0, ahead: 0, etaAt: iso(999), noShow: true, state: { sentCount: 0 }, policy: P });
    expect(d.milestone).toBe('missed');
    // noShow=false + ahead nhỏ (chưa sentSoon) + ETA lệch: chọn soon trước delayed.
    const d2 = decideReminder({ now: NOW0, ahead: 1, etaAt: iso(999), noShow: false, state: { sentCount: 0, lastNotifiedEtaAt: iso(0) }, policy: P });
    expect(d2.milestone).toBe('soon');
  });
});

describe('plannableVisits', () => {
  const mk = (status: QueueItem['status'], extra: Partial<QueueItem> = {}): QueueItem => ({ id: Math.random().toString(), number: 1, code: 'c', status, priority: 'normal', specialty: 'noi', patientId: 'p', patientName: 'A', arrivedAt: NOW0.toISOString(), ...extra });
  it('gồm waiting + planned-remote (gồm no-show), loại in-exam/done/cancelled', () => {
    const list = [mk('in-exam'), mk('waiting'), mk('planned-remote'), mk('planned-remote', { noShow: true }), mk('done'), mk('cancelled')];
    const got = plannableVisits(list).map((i) => i.status);
    expect(got).toEqual(['waiting', 'planned-remote', 'planned-remote']);
  });
});

// Helpers để mô phỏng cập nhật ReminderState qua applyReminder (dùng Encounter rỗng làm vật mang).
import type { Encounter as Enc } from '@medplum/fhirtypes';
function applyState(state: ReminderState, d: ReminderDecision, etaAt: string | undefined, now: Date): Enc {
  const enc = toEnc(state);
  return applyReminder(enc, d, etaAt, now);
}
function toEnc(state: ReminderState): Enc {
  const extension = [
    { url: EXTENSIONS.reminderSentCount, valueInteger: state.sentCount },
    ...(state.lastSentAt ? [{ url: EXTENSIONS.reminderLastSentAt, valueDateTime: state.lastSentAt }] : []),
    ...(state.lastNotifiedEtaAt ? [{ url: EXTENSIONS.reminderLastEtaAt, valueDateTime: state.lastNotifiedEtaAt }] : []),
    ...(state.sentSoon ? [{ url: EXTENSIONS.reminderSentSoon, valueBoolean: true }] : []),
    ...(state.sentMissed ? [{ url: EXTENSIONS.reminderSentMissed, valueBoolean: true }] : []),
  ];
  return { resourceType: 'Encounter', status: 'planned', class: { code: 'AMB' }, extension };
}
function toState(enc: Enc): ReminderState {
  return readReminderState(enc);
}
