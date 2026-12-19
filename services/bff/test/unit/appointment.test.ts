// Lịch hẹn (T-APPT) ở tầng route với FakeStore, và đường lỗi của kho với Medplum giả. Luồng đầy đủ: test/integration/appointment.test.ts.
import { OperationOutcomeError, forbidden, type MedplumClient } from '@medplum/core';
import { describe, expect, it } from 'vitest';
import type { AuditEntry, AuditSink } from '../../src/audit.js';
import { MedplumClinicStore } from '../../src/medplum.js';
import { auditEntries, login, makeApp } from './helpers.js';

/** 00:30 ngày 20/12/2026 ở Việt Nam, còn là 19/12 theo UTC. */
const NOW = new Date('2026-12-19T17:30:00Z');
let seq = 0;
const uuid = () => `00000000-0000-4000-9000-${String(++seq).padStart(12, '0')}`;

async function setup(options: Parameters<typeof makeApp>[0] = {}) {
  const c = makeApp({ now: () => NOW, ...options });
  const token = await login(c.app, 'a', 'a-assistant');
  const call = (method: 'GET' | 'POST' | 'PATCH', url: string, payload?: object, as = token) =>
    c.app.inject({ method, url, headers: { authorization: `Bearer ${as}` }, ...(payload ? { payload } : {}) });
  const patientId = (await call('POST', '/api/patients', { clientUuid: uuid(), fullName: 'Nguyễn Văn An', phone: '0912345678' })).json().patient.id as string;
  const book = (day: string, time = '09:00', clientUuid = uuid()) => call('POST', '/api/appointments', { clientUuid, patientId, day, time });
  return { c, call, patientId, book };
}

describe('route lịch hẹn', () => {
  it('"hôm nay" là ngày Việt Nam: 00:30 ngày 20 thì không đặt được ngày 19, đặt được ngày 20', async () => {
    const { book, call } = await setup();
    const past = await book('2026-12-19');
    expect([past.statusCode, past.json().error]).toEqual([422, 'invalid-day']);
    expect((await book('2026-12-20', '00:00')).statusCode).toBe(201);
    expect((await call('GET', '/api/appointments?day=2026-12-20')).json()).toMatchObject({ today: '2026-12-20', items: [{ day: '2026-12-20', time: '00:00' }] });
  });

  it('từ chối ngày giờ sai dạng, ngày không có thật, ngày quá xa; bệnh nhân không có thì 404', async () => {
    const { book, call } = await setup();
    for (const [day, time] of [['2026-02-30', '09:00'], ['20/12/2026', '09:00'], ['2026-12-21', '24:00'], ['2026-12-21', '9:00']] as const) expect((await book(day, time)).statusCode).toBe(400);
    expect((await book('2126-12-21')).statusCode).toBe(422);
    expect((await call('POST', '/api/appointments', { clientUuid: uuid(), patientId: uuid(), day: '2026-12-21', time: '09:00' })).statusCode).toBe(404);
  });

  it('trùng giờ vẫn đặt được, và đếm đúng số người cùng giờ (trừ chính lịch đang đổi)', async () => {
    const { book, call } = await setup();
    const first = (await book('2026-12-26')).json().appointment.id as string;
    expect((await book('2026-12-26')).statusCode).toBe(201);
    const count = async (q: string) => (await call('GET', `/api/appointments/same-time?day=2026-12-26&time=${q}`)).json();
    expect(await count('09:00')).toEqual({ count: 2 });
    expect(await count(`09:00&except=${first}`)).toEqual({ count: 1 });
    expect(await count('09:01')).toEqual({ count: 0 });
  });

  it('đổi, đánh dấu đã nhắc, hủy; hủy lần hai vẫn 200, đổi lịch đã hủy 409; đổi về ngày đã qua 422', async () => {
    const { book, call } = await setup();
    const id = (await book('2026-12-26')).json().appointment.id as string;
    expect((await call('POST', `/api/appointments/${id}/reminded`, { reminded: true })).statusCode).toBe(200);
    expect((await call('GET', '/api/appointments?day=2026-12-26')).json().items[0].remindedAt).toBe(NOW.toISOString());
    expect((await call('PATCH', `/api/appointments/${id}`, { day: '2026-12-01', time: '09:00' })).statusCode).toBe(422);
    expect((await call('PATCH', `/api/appointments/${id}`, { day: '2026-12-27', time: '10:00' })).statusCode).toBe(200);
    expect((await call('GET', '/api/appointments?day=2026-12-26')).json().items).toEqual([]);
    expect((await call('POST', `/api/appointments/${id}/cancel`)).statusCode).toBe(200);
    expect((await call('POST', `/api/appointments/${id}/cancel`)).statusCode).toBe(200);
    expect((await call('PATCH', `/api/appointments/${id}`, { day: '2026-12-28', time: '10:00' })).statusCode).toBe(409);
    expect((await call('POST', `/api/appointments/${uuid()}/cancel`)).statusCode).toBe(404);
  });

  it('không có phiên thì 401; kho luôn là của phòng khám trong phiên', async () => {
    const { c, book } = await setup();
    const id = (await book('2026-12-26')).json().appointment.id as string;
    expect((await c.app.inject({ method: 'GET', url: '/api/appointments?day=2026-12-26' })).statusCode).toBe(401);
    const b = await login(c.app, 'b', 'b-owner');
    const asB = (method: 'GET' | 'POST', url: string) => c.app.inject({ method, url, headers: { authorization: `Bearer ${b}` } });
    expect((await asB('GET', '/api/appointments?day=2026-12-26&tenant=a')).json().items).toEqual([]);
    expect((await asB('POST', `/api/appointments/${id}/cancel`)).statusCode).toBe(404);
  });

  it('nhật ký có từng thao tác, không có tên, số điện thoại hay ngày giờ hẹn', async () => {
    const { c, book, call, patientId } = await setup();
    const id = (await book('2026-12-26', '09:17')).json().appointment.id as string;
    await call('GET', '/api/appointments?day=2026-12-26');
    await call('GET', `/api/patients/${patientId}/appointments`);
    await call('PATCH', `/api/appointments/${id}`, { day: '2026-12-27', time: '09:17' });
    await call('POST', `/api/appointments/${id}/reminded`, { reminded: true });
    await call('POST', `/api/appointments/${id}/cancel`);
    const mine = auditEntries(c).filter((e) => e.action.startsWith('appointment-'));
    expect(mine.map((e) => e.action)).toEqual(['appointment-create', 'appointment-read', 'appointment-read', 'appointment-move', 'appointment-remind', 'appointment-cancel']);
    expect(mine[1]!.resourceIds).toEqual([patientId]);
    expect(JSON.stringify(mine)).not.toMatch(/Nguyễn|0912345678|2026-12-2[67]|09:17/);
  });

  it('ghi nhật ký lỗi thì không trả dữ liệu lịch hẹn', async () => {
    let broken = false;
    const audit: AuditSink = { record: async (_e: AuditEntry) => { if (broken) throw new Error('đĩa đầy'); }, recent: async () => [], close: async () => {} };
    const { book, call, patientId } = await setup({ audit });
    await book('2026-12-26');
    broken = true;
    for (const url of ['/api/appointments?day=2026-12-26', `/api/patients/${patientId}/appointments`]) {
      const res = await call('GET', url);
      expect(res.statusCode).toBe(500);
      expect(res.body).not.toContain('Nguyễn');
      expect(res.body).not.toContain(patientId);
    }
  });
});

describe('cấp số khi kho không cho đọc lịch hẹn', () => {
  const storeWhere = (appointmentError: Error) =>
    new MedplumClinicStore({
      readResource: async () => ({ resourceType: 'Patient', id: 'p1', name: [{ text: 'Nguyễn Văn An' }] }),
      searchOne: async () => undefined,
      searchResources: async (type: string) => {
        if (type === 'Appointment') throw appointmentError;
        return [];
      },
      createResourceIfNoneExist: async (r: object) => ({ ...r, id: 'e1' }),
    } as unknown as MedplumClient);
  const checkIn = (s: MedplumClinicStore) => s.checkIn({ clientUuid: uuid(), patientId: 'p1', specialty: 'noi', priority: 'normal' }, NOW);

  it('phòng khám cấp trước T-APPT (403, chính sách chưa có Appointment): vẫn cấp số, mức thường', async () => {
    expect(await checkIn(storeWhere(new OperationOutcomeError(forbidden)))).toMatchObject({ created: true, item: { priority: 'normal' } });
  });

  it('lỗi khác thì không cấp số âm thầm mất ưu tiên: báo lỗi để máy khách gửi lại', async () => {
    await expect(checkIn(storeWhere(new Error('mất kết nối')))).rejects.toThrow('mất kết nối');
  });
});
