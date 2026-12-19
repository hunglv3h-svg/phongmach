import type { Appointment, Encounter } from '@medplum/fhirtypes';
import { EXTENSIONS } from '@phongmach/fhir-vn-model';
import { describe, expect, it } from 'vitest';
import { appointmentVisit, buildAppointment, buildCheckIn, changeAppointment, suggestFollowUpDay, toAppointmentView } from '../src/index.js';

const PATIENT = '11111111-1111-4111-8111-111111111111';
const UUID = 'ABCDEF00-0000-4000-8000-000000000001';
const make = (day: string, time: string): Appointment => ({ ...buildAppointment({ clientUuid: UUID, patientId: PATIENT, day, time }), id: 'a1' });

describe('lịch hẹn: giờ Việt Nam', () => {
  it.each([
    ['2026-12-26', '00:00', '2026-12-25T17:00:00.000Z'],
    ['2026-12-26', '06:59', '2026-12-25T23:59:00.000Z'],
    ['2026-12-26', '23:59', '2026-12-26T16:59:00.000Z'],
    ['2027-01-01', '00:30', '2026-12-31T17:30:00.000Z'],
  ])('%s %s giờ Việt Nam là %s, và đọc lại đúng ngày giờ đó', (day, time, utc) => {
    const a = make(day, time);
    expect(new Date(a.start!).toISOString()).toBe(utc);
    // Medplum có thể trả lại thời điểm ở UTC: ngày giờ hiện ra vẫn là giờ Việt Nam.
    expect(toAppointmentView({ ...a, start: utc }, undefined, [])).toMatchObject({ day, time });
  });

  it('FHIR app-2/app-3: lịch đã đặt luôn có start và end, end sau start', () => {
    const a = make('2026-12-26', '23:59');
    expect(Date.parse(a.end!)).toBeGreaterThan(Date.parse(a.start!));
  });

  it('ngày gợi ý tính từ NGÀY KÝ theo giờ Việt Nam; đã qua hoặc không dặn tái khám thì không gợi ý', () => {
    expect(suggestFollowUpDay('2026-12-19T03:00:00Z', 7, '2026-12-19')).toBe('2026-12-26');
    // 18:00Z ngày 19 là 01:00 ngày 20 ở Việt Nam.
    expect(suggestFollowUpDay('2026-12-19T18:00:00Z', 7, '2026-12-20')).toBe('2026-12-27');
    expect(suggestFollowUpDay('2026-12-19T03:00:00Z', 7, '2026-12-26')).toBe('2026-12-26');
    expect(suggestFollowUpDay('2026-12-19T03:00:00Z', 7, '2026-12-27')).toBeUndefined();
    expect(suggestFollowUpDay('2026-12-19T03:00:00Z', undefined, '2026-12-19')).toBeUndefined();
  });
});

describe('đổi, hủy, đã nhắc', () => {
  const at = new Date('2026-12-25T02:00:00Z');
  const reminded = changeAppointment(make('2026-12-26', '09:00'), { kind: 'reminded', at });

  it('đánh dấu và bỏ dấu đã nhắc; đánh hai lần chỉ có một dấu', () => {
    expect(toAppointmentView(reminded, undefined, [])?.remindedAt).toBe(at.toISOString());
    const twice = changeAppointment(reminded, { kind: 'reminded', at });
    expect(twice.extension?.filter((x) => x.url === EXTENSIONS.remindedAt)).toHaveLength(1);
    expect(toAppointmentView(changeAppointment(reminded, { kind: 'reminded', at: undefined }), undefined, [])?.remindedAt).toBeUndefined();
  });

  it('đổi giờ thì mất dấu đã nhắc; lưu lại đúng giờ cũ thì giữ', () => {
    const moved = changeAppointment(reminded, { kind: 'move', to: { day: '2026-12-27', time: '10:30' } });
    expect(toAppointmentView(moved, undefined, [])).toMatchObject({ day: '2026-12-27', time: '10:30' });
    expect(moved.extension).toBeUndefined();
    expect(changeAppointment(reminded, { kind: 'move', to: { day: '2026-12-26', time: '09:00' } })).toEqual(reminded);
  });

  it('hủy giữ nguyên định danh, bệnh nhân và giờ', () => {
    expect(changeAppointment(reminded, { kind: 'cancel' })).toEqual({ ...reminded, status: 'cancelled' });
  });
});

describe('lượt khám dùng lịch hẹn', () => {
  const visit = (status: Encounter['status'], appointmentId?: string): Encounter => ({
    ...buildCheckIn({ clientUuid: UUID, patientId: PATIENT, specialty: 'noi', priority: 'normal', appointmentId }, { day: '2026-12-26', number: 1, now: new Date('2026-12-26T02:00:00Z') }),
    status,
  });

  it('chưa có lượt, lượt của lịch khác, hoặc lượt đã hủy: lịch chưa dùng', () => {
    expect(appointmentVisit('a1', [])).toBeUndefined();
    expect(appointmentVisit('a1', [visit('arrived'), visit('arrived', 'a2'), visit('cancelled', 'a1')])).toBeUndefined();
  });

  it('đăng ký từ xa chưa tới là registered; đã tới quầy (kể cả khám xong) là arrived', () => {
    expect(appointmentVisit('a1', [visit('planned', 'a1')])).toBe('registered');
    for (const s of ['arrived', 'in-progress', 'finished'] as const) expect(appointmentVisit('a1', [visit(s, 'a1')])).toBe('arrived');
  });
});
