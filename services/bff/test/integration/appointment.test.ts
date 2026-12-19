// Lịch hẹn tái khám (T-APPT) trên Medplum THẬT qua BFF: hai phòng khám tạo riêng, đồng hồ BFF tua được.
import { randomUUID } from 'node:crypto';
import type { MedplumClient } from '@medplum/core';
import { drugCode } from '@phongmach/catalogs';
import { addDays, vnDay, type AppointmentView, type QueueItem } from '@phongmach/clinical';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryAuditSink } from '../../src/audit.js';
import { buildApp } from '../../src/app.js';
import { SimulatedGateway } from '../../src/gateway.js';
import { MedplumTenants } from '../../src/medplum.js';
import { SessionService } from '../../src/session.js';
import { parseTenantsFile } from '../../src/tenants.js';
import { ADMIN_LOGIN_MAX_WAIT_MS, MEDPLUM_URL, createTenantProject, tenantClient } from '../../scripts/medplum-admin.js';
import { sharedAdminClient } from './admin.js';

const RUN = Math.random().toString(36).slice(2, 8);
const RETRY = { baseMs: 40, capMs: 80, maxAttempts: 3, leaseMs: 60_000 };
/** 10:00 giờ Việt Nam hôm nay: cố định trong ngày để bài không phụ thuộc giờ CI chạy. */
const TODAY = vnDay(new Date());
const at = (day: string, time: string) => new Date(`${day}T${time}:00+07:00`);

let app: ReturnType<typeof buildApp>;
let adminA: MedplumClient;
let clock = at(TODAY, '10:00');
const audit = new MemoryAuditSink();
const tokens: Record<string, string> = {};

const call = (method: 'GET' | 'POST' | 'PATCH', url: string, who = 'a-assistant', payload?: object) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]}` }, ...(payload ? { payload } : {}) });
const newPatient = async (given: string, extra: object = {}): Promise<string> =>
  (await call('POST', '/api/patients', 'a-assistant', { clientUuid: randomUUID(), fullName: `Lê${RUN} ${given}`, phone: '0912345678', birthDate: '1990-01-01', ...extra })).json().patient.id;
const book = (patientId: string, day: string, time: string, clientUuid: string = randomUUID()) => call('POST', '/api/appointments', 'a-assistant', { clientUuid, patientId, day, time });
const list = async (day: string, who = 'a-assistant'): Promise<AppointmentView[]> => (await call('GET', `/api/appointments?day=${day}`, who)).json().items;
const checkIn = async (patientId: string, extra: object = {}): Promise<QueueItem> => {
  const res = await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', ...extra });
  expect(res.statusCode).toBe(201);
  return res.json().item;
};

beforeAll(async () => {
  const admin = await sharedAdminClient();
  const a = await createTenantProject(admin, 'a', `Hẹn A ${RUN}`);
  const b = await createTenantProject(admin, 'b', `Hẹn B ${RUN}`);
  adminA = await tenantClient(MEDPLUM_URL, a);
  const practitioner = await adminA.createResource({ resourceType: 'Practitioner', name: [{ family: 'Lê', given: ['Thu', 'Hà'] }] });
  const tenants = parseTenantsFile({
    tenants: [a, b],
    users: [
      { id: 'a-doctor', name: 'BS. Lê Thu Hà', role: 'doctor', tenant: 'a', practitionerId: practitioner.id },
      { id: 'a-assistant', name: 'Phụ tá A', role: 'assistant', tenant: 'a' },
      { id: 'b-owner', name: 'Chủ B', role: 'owner', tenant: 'b' },
    ],
  });
  // Phiên dài: có bài tua đồng hồ 7 ngày.
  app = buildApp({ mode: 'demo', tenants, stores: new MedplumTenants(MEDPLUM_URL, tenants.tenants, RETRY).store, audit, sessions: new SessionService('i'.repeat(40), 60), simulator: new SimulatedGateway(), now: () => clock, logLevel: 'silent' });
  for (const u of tenants.users) tokens[u.id] = (await app.inject({ method: 'POST', url: '/api/session', payload: { tenant: u.tenant, userId: u.id } })).json().token;
}, 60_000 + ADMIN_LOGIN_MAX_WAIT_MS);
afterAll(() => app?.close());

describe('lịch hẹn trên Medplum thật', () => {
  it('kê đơn tái khám 7 ngày → gợi ý → đặt → tới ngày hiện trong danh sách → cấp số tự gắn ưu tiên, một lần', async () => {
    const patientId = await newPatient('Tái Khám', { cccd: '000190000123' });
    const visit = await checkIn(patientId);
    expect(visit.priority).toBe('normal');
    expect((await call('POST', `/api/visits/${visit.id}/open`, 'a-doctor')).statusCode).toBe(200);
    const signed = await call('POST', `/api/visits/${visit.id}/complete`, 'a-doctor', {
      clientUuid: randomUUID(),
      exam: { symptoms: 'Đau họng', vitals: {} },
      diagnoses: ['J02.9'],
      prescription: { lines: [{ drug: drugCode('Paracetamol 500 mg'), perDose: 1, quantity: 10 }], followUpDays: 7, acknowledgements: [] },
    });
    expect([signed.statusCode, signed.statusCode === 201 ? '' : signed.body]).toEqual([201, '']);

    const due = addDays(TODAY, 7);
    const mine = async () => (await call('GET', `/api/patients/${patientId}/appointments`)).json();
    expect(await mine()).toEqual({ today: TODAY, upcoming: [], suggestedDay: due });

    // Gửi lại cùng clientUuid (mất phản hồi, bấm đúp): một lịch. ĐỎ-KHI-GỠ ifNoneExist/searchOne theo clientUuid.
    const uuid = randomUUID();
    const twice = await Promise.all([book(patientId, due, '08:30', uuid), book(patientId, due, '08:30', uuid)]);
    const third = await book(patientId, due, '08:30', uuid.toUpperCase());
    expect([third.statusCode, third.json().created]).toEqual([200, false]);
    expect(new Set([...twice, third].map((r) => r.json().appointment.id)).size).toBe(1);
    const after = await mine();
    expect(after.upcoming).toHaveLength(1);
    expect(after.suggestedDay).toBeUndefined();

    clock = at(due, '08:10');
    try {
      expect(await list(due)).toEqual([{ id: third.json().appointment.id, patientId, patientName: `Lê${RUN} Tái Khám`, phone: '0912345678', day: due, time: '08:30' }]);
      const normal = await checkIn(await newPatient('Đến Trước'));
      const booked = await checkIn(patientId);
      expect(booked.priority).toBe('appointment');
      const waiting = (await call('GET', '/api/queue')).json().items.filter((i: QueueItem) => i.status === 'waiting');
      expect(waiting.map((i: QueueItem) => i.id)).toEqual([booked.id, normal.id]);
      expect((await list(due))[0]!.visit).toBe('arrived');
      // Đã tới: không đổi, không hủy được nữa. Cấp số lần nữa trong ngày là lượt thường (một lịch ưu tiên một lượt).
      for (const res of [await call('POST', `/api/appointments/${third.json().appointment.id}/cancel`), await call('PATCH', `/api/appointments/${third.json().appointment.id}`, 'a-assistant', { day: due, time: '09:00' })]) expect(res.statusCode).toBe(409);
      expect((await checkIn(patientId)).priority).toBe('normal');
      // Hủy lượt (cấp nhầm) thì lịch hẹn dùng lại được.
      expect((await call('POST', `/api/queue/${booked.id}/cancel`)).statusCode).toBe(200);
      expect((await list(due))[0]!.visit).toBeUndefined();
      expect((await checkIn(patientId)).priority).toBe('appointment');
    } finally {
      clock = at(TODAY, '10:00');
    }
  });

  it('chỉ lịch của đúng ngày mới ưu tiên; cấp cứu giữ nguyên mức; lịch đã hủy không tính; đăng ký từ xa cũng dùng lịch', async () => {
    const tomorrow = await newPatient('Ngày Mai');
    await book(tomorrow, addDays(TODAY, 1), '00:00');
    expect((await checkIn(tomorrow)).priority).toBe('normal');

    const urgent = await newPatient('Cấp Cứu');
    const u = (await book(urgent, TODAY, '11:00')).json().appointment.id;
    expect((await checkIn(urgent, { priority: 'urgent' })).priority).toBe('urgent');
    expect((await list(TODAY)).find((a) => a.id === u)?.visit).toBe('arrived');

    const cancelled = await newPatient('Đã Hủy');
    const c = (await book(cancelled, TODAY, '11:00')).json().appointment.id;
    expect((await call('POST', `/api/appointments/${c}/cancel`)).statusCode).toBe(200);
    expect((await checkIn(cancelled)).priority).toBe('normal');

    const remote = await newPatient('Từ Xa');
    const r = (await book(remote, TODAY, '11:00')).json().appointment.id;
    const registered = await checkIn(remote, { remote: true });
    expect((await list(TODAY)).find((a) => a.id === r)?.visit).toBe('registered');
    expect((await call('POST', `/api/queue/${registered.id}/checkin`)).statusCode).toBe(200);
    expect((await list(TODAY)).find((a) => a.id === r)?.visit).toBe('arrived');
  });

  it('cấp số lúc mất mạng: ưu tiên tính theo ngày ĐẾN, không theo lúc đồng bộ', async () => {
    const patientId = await newPatient('Mất Mạng');
    const day = addDays(TODAY, 3);
    await book(patientId, day, '20:00');
    clock = at(addDays(day, 1), '07:00'); // đồng bộ sáng hôm sau
    try {
      expect((await checkIn(patientId, { arrivedAt: at(day, '19:50').toISOString(), proposedNumber: 1 })).priority).toBe('appointment');
    } finally {
      clock = at(TODAY, '10:00');
    }
  });

  it('ranh giới ngày theo giờ Việt Nam: 00:00 và 23:59 thuộc đúng ngày, và cấp số sát nửa đêm cũng vậy', async () => {
    const day = addDays(TODAY, 20);
    const [first, last, next] = [await newPatient('Đầu Ngày'), await newPatient('Cuối Ngày'), await newPatient('Hôm Sau')];
    await book(last, day, '23:59');
    await book(first, day, '00:00');
    await book(next, addDays(day, 1), '00:00');
    expect((await list(day)).map((a) => [a.patientId, a.time])).toEqual([[first, '00:00'], [last, '23:59']]);
    expect((await list(addDays(day, 1))).map((a) => a.patientId)).toEqual([next]);
    expect(await list(addDays(day, -1))).toEqual([]);
    clock = at(day, '00:01'); // còn là hôm trước theo UTC
    try {
      expect((await call('GET', '/api/queue')).json().day).toBe(day);
      expect((await checkIn(first)).priority).toBe('appointment');
      expect((await checkIn(next)).priority).toBe('normal');
    } finally {
      clock = at(TODAY, '10:00');
    }
  });

  it('trùng giờ vẫn đặt được và đếm đúng; đổi giờ thì mất dấu đã nhắc', async () => {
    const day = addDays(TODAY, 30);
    const ids: string[] = [];
    for (const name of ['Một', 'Hai', 'Ba']) {
      const res = await book(await newPatient(name), day, '09:00');
      expect(res.statusCode).toBe(201);
      ids.push(res.json().appointment.id);
    }
    const count = async (query: string) => (await call('GET', `/api/appointments/same-time?day=${day}&time=${query}`)).json().count;
    expect([await count('09:00'), await count(`09:00&except=${ids[0]}`), await count('09:01')]).toEqual([3, 2, 0]);
    expect((await call('POST', `/api/appointments/${ids[0]}/reminded`, 'a-assistant', { reminded: true })).statusCode).toBe(200);
    expect((await list(day)).find((a) => a.id === ids[0])?.remindedAt).toBe(clock.toISOString());
    expect((await call('PATCH', `/api/appointments/${ids[0]}`, 'a-assistant', { day, time: '09:30' })).statusCode).toBe(200);
    expect((await list(day)).find((a) => a.id === ids[0])).toMatchObject({ time: '09:30' });
    expect((await list(day)).find((a) => a.id === ids[0])?.remindedAt).toBeUndefined();
  });

  it('hai người sửa cùng lúc: không có thay đổi nào bị ghi đè âm thầm', async () => {
    const day = addDays(TODAY, 40);
    const id = (await book(await newPatient('Đồng Thời'), day, '09:00')).json().appointment.id;
    const [move, cancel] = await Promise.all([call('PATCH', `/api/appointments/${id}`, 'a-assistant', { day, time: '10:00' }), call('POST', `/api/appointments/${id}/cancel`, 'a-doctor')]);
    const saved = await adminA.readResource('Appointment', id);
    // Cả hai 200 chỉ khi chúng nối tiếp nhau; nếu đụng nhau thì một bên nhận 409. Hủy đã báo 200 thì lịch phải còn là đã hủy.
    expect([200, 409]).toContain(move.statusCode);
    expect([200, 409]).toContain(cancel.statusCode);
    expect(saved.status).toBe(cancel.statusCode === 200 ? 'cancelled' : 'booked');
    if (move.statusCode === 200) expect(new Date(saved.start!).toISOString()).toBe(at(day, '10:00').toISOString());
  });

  it('cách ly: phòng khám B không thấy, không đếm, không sửa được lịch của A, không đặt được cho bệnh nhân của A', async () => {
    const day = addDays(TODAY, 50);
    const patientId = await newPatient('Riêng Tư');
    const id = (await book(patientId, day, '09:00')).json().appointment.id;
    expect(await list(day, 'b-owner')).toEqual([]);
    expect((await call('GET', `/api/appointments/same-time?day=${day}&time=09:00`, 'b-owner')).json()).toEqual({ count: 0 });
    expect((await call('GET', `/api/patients/${patientId}/appointments`, 'b-owner')).json().upcoming).toEqual([]);
    expect((await call('POST', `/api/appointments/${id}/cancel`, 'b-owner')).statusCode).toBe(404);
    expect((await call('PATCH', `/api/appointments/${id}`, 'b-owner', { day, time: '10:00' })).statusCode).toBe(404);
    expect((await call('POST', `/api/appointments/${id}/reminded`, 'b-owner', { reminded: true })).statusCode).toBe(404);
    expect((await call('POST', '/api/appointments', 'b-owner', { clientUuid: randomUUID(), patientId, day, time: '09:00' })).statusCode).toBe(404);
    expect(await list(day)).toMatchObject([{ id, time: '09:00' }]);
  });

  it('nhật ký truy cập không chứa tên hay số điện thoại', () => {
    const mine = audit.entries.filter((e) => e.action.startsWith('appointment-'));
    expect(mine.length).toBeGreaterThan(10);
    expect(JSON.stringify(mine)).not.toMatch(new RegExp(`${RUN}|0912345678`));
  });
});
