// Đăng ký khám từ xa + giữ chỗ nhẹ + nhắc giờ (xem trước, mô phỏng) trên Medplum THẬT.
// Tự tạo phòng khám riêng (createTenantProject), KHÔNG đụng dữ liệu demo. Dọn hàng chờ ở đầu & cuối.
import { randomUUID } from 'node:crypto';
import type { MedplumClient } from '@medplum/core';
import type { Encounter } from '@medplum/fhirtypes';
import { vnDay, vnDayRange } from '@phongmach/clinical';
import { EXTENSIONS, SYSTEMS } from '@phongmach/fhir-vn-model';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryAuditSink } from '../../src/audit.js';
import { buildApp } from '../../src/app.js';
import { SimulatedGateway } from '../../src/gateway.js';
import { MedplumTenants } from '../../src/medplum.js';
import { SessionService } from '../../src/session.js';
import { parseTenantsFile, type Tenant } from '../../src/tenants.js';
import { ADMIN_LOGIN_MAX_WAIT_MS, MEDPLUM_URL, createTenantProject, tenantClient } from '../../scripts/medplum-admin.js';
import { sharedAdminClient } from './admin.js';

const RUN = Math.random().toString(36).slice(2, 8);
const RETRY = { baseMs: 40, capMs: 80, maxAttempts: 3, leaseMs: 60_000 };

let app: ReturnType<typeof buildApp>;
let tenantA: Tenant;
let adminA: MedplumClient;
const clock = new Date();
const audit = new MemoryAuditSink();
const tokens: Record<string, string> = {};

const call = (method: 'GET' | 'POST', url: string, who: string, payload?: object) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${tokens[who]}` }, ...(payload ? { payload } : {}) });

const PHONE = '0912345678';
const FAMILY = `Trần${RUN}`;

async function newPatient(given: string): Promise<string> {
  const res = await call('POST', '/api/patients', 'a-assistant', { clientUuid: randomUUID(), fullName: `${FAMILY} ${given}`, phone: PHONE, birthDate: '1990-01-01' });
  expect(res.statusCode).toBe(201);
  return res.json().patient.id as string;
}

async function clearQueue(): Promise<void> {
  const { start, end } = vnDayRange(vnDay(clock));
  const encs = await adminA.searchResources('Encounter', new URLSearchParams([['date', `ge${start}`], ['date', `lt${end}`], ['_count', '200']]));
  for (const e of encs) {
    if (e.status === 'arrived' || e.status === 'planned' || e.status === 'in-progress') await adminA.updateResource({ ...e, status: 'cancelled' });
  }
}

beforeAll(async () => {
  const admin = await sharedAdminClient();
  tenantA = await createTenantProject(admin, 'a', `Từ xa A ${RUN}`);
  adminA = await tenantClient(MEDPLUM_URL, tenantA);
  const tenants = parseTenantsFile({
    tenants: [tenantA],
    users: [
      { id: 'a-owner', name: 'Chủ A', role: 'owner', tenant: 'a' },
      { id: 'a-doctor', name: 'BS. Lê Thu Hà', role: 'doctor', tenant: 'a', practitionerId: (await adminA.createResource({ resourceType: 'Practitioner', name: [{ family: 'Lê', given: ['Thu', 'Hà'] }] })).id },
      { id: 'a-assistant', name: 'Phụ tá A', role: 'assistant', tenant: 'a' },
    ],
  });
  const stores = new MedplumTenants(MEDPLUM_URL, tenants.tenants, RETRY).store;
  app = buildApp({ mode: 'demo', tenants, stores, audit, sessions: new SessionService('i'.repeat(40), 60), simulator: new SimulatedGateway(), now: () => clock, logLevel: 'silent' });
  for (const u of tenants.users) tokens[u.id] = (await app.inject({ method: 'POST', url: '/api/session', payload: { tenant: u.tenant, userId: u.id } })).json().token;
  await clearQueue();
}, 60_000 + ADMIN_LOGIN_MAX_WAIT_MS);
afterAll(async () => {
  await clearQueue();
  await app?.close();
});

const encOf = (id: string): Promise<Encounter> => adminA.readResource('Encounter', id);

describe('đăng ký từ xa trên Medplum thật', () => {
  it('tạo lượt planned + priority appointment; gửi lại cùng clientUuid không cấp số mới (idempotent)', async () => {
    const patientId = await newPatient('Một');
    const uuid = randomUUID();
    const first = await call('POST', '/api/queue', 'a-assistant', { clientUuid: uuid, patientId, specialty: 'nhi', remote: true });
    expect(first.statusCode).toBe(201);
    const item = first.json().item as { id: string; number: number; status: string; priority: string; remote?: boolean };
    expect(item.status).toBe('planned-remote');
    expect(item.priority).toBe('appointment');
    expect(item.remote).toBe(true);
    const enc = await encOf(item.id);
    expect(enc.status).toBe('planned');
    expect(enc.extension?.some((x) => x.url === EXTENSIONS.origin && x.valueCode === 'remote')).toBe(true);

    // ĐỎ-KHI-GỠ idempotent (createResourceIfNoneExist theo clientUuid): gửi lại không tạo trùng, không cấp số mới.
    const again = await call('POST', '/api/queue', 'a-assistant', { clientUuid: uuid, patientId, specialty: 'nhi', remote: true });
    expect([again.statusCode, again.json().created]).toEqual([200, false]);
    expect(again.json().item.id).toBe(item.id);
    expect(again.json().item.number).toBe(item.number);
  });

  it('đăng ký từ xa LUÔN là appointment: phụ tá gửi priority:urgent vẫn bị ép về appointment (chống chen hàng)', async () => {
    // BFF cưỡng chế bất biến §1/AC-1.2: không tin priority từ client cho lượt từ xa.
    // ĐỎ-KHI-GỠ: nếu khôi phục nhánh tin client (remote && !clientSentPriority ? ... : body.priority)
    // thì urgent lọt qua và khẳng định này đỏ.
    const patientId = await newPatient('Khẩn');
    const res = await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'nhi', remote: true, priority: 'urgent' });
    expect(res.statusCode).toBe(201);
    const item = res.json().item as { id: string; priority: string; status: string };
    expect(item.status).toBe('planned-remote');
    expect(item.priority).toBe('appointment');
    const enc = await encOf(item.id);
    expect(enc.priority?.coding?.find((c) => c.system === SYSTEMS.priority)?.code).toBe('appointment');
  });

  it('check-in: planned → arrived, đặt checkedInAt; 409 khi lượt không phải planned', async () => {
    const patientId = await newPatient('Hai');
    const reg = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true })).json().item as { id: string };
    const ok = await call('POST', `/api/queue/${reg.id}/checkin`, 'a-assistant');
    expect(ok.statusCode).toBe(200);
    const enc = await encOf(reg.id);
    expect(enc.status).toBe('arrived');
    expect(enc.extension?.some((x) => x.url === EXTENSIONS.checkedInAt)).toBe(true);
    // Check-in lần nữa khi đã arrived → 409 not-planned.
    expect((await call('POST', `/api/queue/${reg.id}/checkin`, 'a-assistant')).statusCode).toBe(409);
  });

  it('no-show: đặt noShowAt, giữ planned; 409 khi đã arrived; chỉ bác sĩ/chủ', async () => {
    const patientId = await newPatient('Ba');
    const reg = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true })).json().item as { id: string };
    // Phụ tá không được đánh dấu no-show (CLINICAL_ROLES).
    expect((await call('POST', `/api/queue/${reg.id}/no-show`, 'a-assistant')).statusCode).toBe(403);
    const ok = await call('POST', `/api/queue/${reg.id}/no-show`, 'a-doctor');
    expect(ok.statusCode).toBe(200);
    const enc = await encOf(reg.id);
    expect(enc.status).toBe('planned');
    expect(enc.extension?.some((x) => x.url === EXTENSIONS.noShowAt)).toBe(true);
    // Sau khi check-in (arrived) thì no-show trả 409.
    expect((await call('POST', `/api/queue/${reg.id}/checkin`, 'a-assistant')).statusCode).toBe(200);
    expect((await call('POST', `/api/queue/${reg.id}/no-show`, 'a-doctor')).statusCode).toBe(409);
  });

  it('hủy: hủy được lượt planned; KHÔNG hủy được lượt đang khám (409)', async () => {
    const patientId = await newPatient('Bốn');
    const reg = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true })).json().item as { id: string };
    // ĐỎ-KHI-GỠ nới cancelVisit sang 'planned': lượt planned phải hủy được.
    expect((await call('POST', `/api/queue/${reg.id}/cancel`, 'a-assistant')).statusCode).toBe(200);
    expect((await encOf(reg.id)).status).toBe('cancelled');

    // Lượt đang khám (in-progress) KHÔNG hủy được.
    const walkIn = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi' })).json().item as { id: string };
    expect((await call('POST', `/api/visits/${walkIn.id}/open`, 'a-doctor')).statusCode).toBe(200);
    expect((await call('POST', `/api/queue/${walkIn.id}/cancel`, 'a-assistant')).statusCode).toBe(409);
  });

  it('GET /api/queue trả etaAt/etaRough/remote hợp lệ; ETA là ước tính thô (chưa gán bác sĩ → fallback theo chuyên khoa)', async () => {
    await clearQueue();
    const patientId = await newPatient('Năm');
    await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'nhi', remote: true });
    const items = (await call('GET', '/api/queue', 'a-assistant')).json().items as Array<{ status: string; remote?: boolean; etaAt?: string; etaRough?: boolean }>;
    const mine = items.find((i) => i.status === 'planned-remote')!;
    expect(mine.remote).toBe(true);
    expect(typeof mine.etaAt).toBe('string');
    expect(mine.etaRough).toBe(true); // lượt chờ chưa gán bác sĩ → Lớp 2 (hằng số dự phòng theo chuyên khoa)
  });

  it('reminder-preview: mô phỏng, có kênh SMS + recipient che; KHÔNG lộ số đầy đủ', async () => {
    const patientId = await newPatient('Sáu');
    const reg = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true })).json().item as { id: string };
    const res = await call('GET', `/api/queue/${reg.id}/reminder-preview`, 'a-assistant');
    expect(res.statusCode).toBe(200);
    const body = res.json() as { simulated: boolean; channel: string | null; recipient: string | null; lines: string[] };
    expect(body.simulated).toBe(true);
    expect(body.channel).toBe('sms');
    expect(body.recipient).toBe('091****678');
    expect(JSON.stringify(body)).not.toContain(PHONE);
  });

  it('đăng ký từ xa trả ETA ngay trong phản hồi (màn xác nhận có giờ ước tính)', async () => {
    await clearQueue();
    const patientId = await newPatient('Bảy');
    const res = await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'nhi', remote: true });
    expect(res.statusCode).toBe(201);
    const item = res.json().item as { status: string; etaAt?: string; etaRough?: boolean };
    expect(item.status).toBe('planned-remote');
    // ĐỎ-KHI-GỠ làm giàu ETA ở phản hồi đăng ký: thiếu enrichEta thì etaAt undefined và khẳng định này đỏ.
    expect(typeof item.etaAt).toBe('string');
    expect(item.etaRough).toBe(true);
  });

  it('remote:true KHÔNG nhận arrivedAt/proposedNumber (400, không tạo lượt); không có hai trường đó thì số kế tiếp hôm nay + ETA', async () => {
    await clearQueue();
    const patientId = await newPatient('Lùi');
    const first = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true })).json().item as { number: number };
    const yesterday = new Date(clock.getTime() - 86_400_000).toISOString();
    // ĐỎ-KHI-GỠ superRefine của checkInBody: lượt lùi về hôm qua / chiếm số 1 sẽ được tạo (201).
    for (const extra of [{ arrivedAt: yesterday }, { proposedNumber: 1 }, { arrivedAt: yesterday, proposedNumber: 1 }]) {
      const res = await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true, ...extra });
      expect(res.statusCode, JSON.stringify(Object.keys(extra))).toBe(400);
    }
    const { start, end } = vnDayRange(vnDay(new Date(yesterday)));
    const back = await adminA.searchResources('Encounter', new URLSearchParams([['date', `ge${start}`], ['date', `lt${end}`], ['_count', '50']]));
    expect(back).toHaveLength(0);
    const next = await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true });
    expect(next.statusCode).toBe(201);
    const item = next.json().item as { number: number; code: string; etaAt?: string; etaUnavailable?: boolean };
    expect(item.number).toBe(first.number + 1);
    expect(item.code.startsWith(vnDay(clock).replaceAll('-', ''))).toBe(true);
    expect(typeof item.etaAt).toBe('string');
    expect(item.etaUnavailable).toBeUndefined();
  });

  it('chỉ người quay lại SAU no-show được chen: tới đúng lượt giữ thứ tự số; quay lại sau lỡ lượt có returnedAt và lên đầu', async () => {
    await clearQueue();
    const reg = async (given: string) => (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId: await newPatient(given), specialty: 'noi', remote: true })).json().item as { id: string; number: number };
    const a = await reg('Đầu');
    const b = await reg('Giữa');
    const c = await reg('Cuối');
    // b lỡ lượt; c rồi a tới quầy (đúng lượt, thứ tự tới quầy ngược với số); cuối cùng b quay lại.
    expect((await call('POST', `/api/queue/${b.id}/no-show`, 'a-doctor')).statusCode).toBe(200);
    expect((await call('POST', `/api/queue/${c.id}/checkin`, 'a-assistant')).statusCode).toBe(200);
    expect((await call('POST', `/api/queue/${a.id}/checkin`, 'a-assistant')).statusCode).toBe(200);
    const before = ((await call('GET', '/api/queue', 'a-assistant')).json().items as Array<{ id: string; status: string }>).filter((i) => i.status === 'waiting').map((i) => i.id);
    // ĐỎ-KHI-GỠ quyết định "chỉ người lỡ lượt": nếu mọi check-in từ xa được chen (theo checkedInAt) thì c lên trước a.
    expect(before).toEqual([a.id, c.id]);
    expect((await call('POST', `/api/queue/${b.id}/checkin`, 'a-assistant')).statusCode).toBe(200);
    const encB = await encOf(b.id);
    expect(encB.extension?.some((x) => x.url === EXTENSIONS.returnedAt)).toBe(true);
    expect(encB.extension?.some((x) => x.url === EXTENSIONS.noShowAt)).toBe(false);
    expect((await encOf(a.id)).extension?.some((x) => x.url === EXTENSIONS.returnedAt)).toBe(false);
    const after = ((await call('GET', '/api/queue', 'a-assistant')).json().items as Array<{ id: string; status: string }>).filter((i) => i.status === 'waiting').map((i) => i.id);
    expect(after).toEqual([b.id, a.id, c.id]);
  });

  it('reminder-preview: 409 khi lượt KHÔNG còn có thể nhắc (đang khám / đã xong / đã hủy)', async () => {
    const patientId = await newPatient('Tám');
    // Lượt đang khám (in-progress) → không plannable → 409.
    const walkIn = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi' })).json().item as { id: string };
    expect((await call('POST', `/api/visits/${walkIn.id}/open`, 'a-doctor')).statusCode).toBe(200);
    // ĐỎ-KHI-GỠ chặn plannableVisits: bỏ kiểm tra thì route trả 200 và khẳng định này đỏ.
    expect((await call('GET', `/api/queue/${walkIn.id}/reminder-preview`, 'a-assistant')).statusCode).toBe(409);
    // Lượt đã hủy → 409.
    const cancelled = (await call('POST', '/api/queue', 'a-assistant', { clientUuid: randomUUID(), patientId, specialty: 'noi', remote: true })).json().item as { id: string };
    expect((await call('POST', `/api/queue/${cancelled.id}/cancel`, 'a-assistant')).statusCode).toBe(200);
    expect((await call('GET', `/api/queue/${cancelled.id}/reminder-preview`, 'a-assistant')).statusCode).toBe(409);
  });

  it('nhật ký remote-* và reminder-preview được ghi và KHÔNG chứa PII (SĐT/họ/nội dung tin)', async () => {
    const actions = new Set(audit.entries.filter((e) => e.tenant === tenantA.slug).map((e) => e.action));
    for (const a of ['remote-register', 'remote-arrive', 'remote-no-show', 'reminder-preview']) expect(actions).toContain(a);
    // ĐỎ-KHI-GỠ không-PII: nếu nhét SĐT/họ/nội dung tin vào dòng nhật ký thì khẳng định này đỏ.
    const text = JSON.stringify(audit.entries.filter((e) => e.tenant === tenantA.slug));
    expect(text).not.toContain(PHONE);
    expect(text).not.toContain(FAMILY);
    expect(text).not.toContain('Kính gửi');
    expect(text).not.toContain('số thứ tự');
  });
});
