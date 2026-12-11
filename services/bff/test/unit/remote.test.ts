// Đăng ký từ xa, giữ chỗ nhẹ, ETA và xem trước tin nhắc ở tầng route với FakeStore: chạy trong `pnpm test` (không cần Medplum).
// Review PR #35, finding 12: trước đây chỉ kiểm thử tích hợp (cần Medplum thật) chạm các route này.
import { DEFAULT_FALLBACK_SECONDS } from '@phongmach/clinical';
import { describe, expect, it } from 'vitest';
import { DOCTOR_P50_TTL_MS, DoctorP50Cache } from '../../src/p50-cache.js';
import { FakeStore, login, makeApp } from './helpers.js';

const NOW = new Date('2026-10-20T03:00:00Z');
const MIN = 60_000;
const auth = (token: string) => ({ authorization: `Bearer ${token}` });
let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

type Ctx = ReturnType<typeof makeApp>;

async function setup() {
  const c = makeApp({ now: () => NOW });
  const assistant = await login(c.app, 'a', 'a-assistant');
  const doctor = await login(c.app, 'a', 'a-doctor');
  return { c, assistant, doctor, store: () => c.stores.get('a') as FakeStore };
}

async function patient(c: Ctx, token: string, extra: Record<string, unknown> = { phone: '0912345678' }) {
  const res = await c.app.inject({ method: 'POST', url: '/api/patients', headers: auth(token), payload: { clientUuid: uuid(), fullName: 'Nguyễn Văn An', ...extra } });
  expect(res.statusCode).toBe(201);
  return res.json().patient.id as string;
}

async function queue(c: Ctx, token: string, payload: Record<string, unknown>) {
  return c.app.inject({ method: 'POST', url: '/api/queue', headers: auth(token), payload: { clientUuid: uuid(), specialty: 'noi', ...payload } });
}

const getQueue = async (c: Ctx, token: string) => (await c.app.inject({ method: 'GET', url: '/api/queue', headers: auth(token) })).json().items as Array<Record<string, unknown> & { id: string; number: number; status: string }>;

describe('POST /api/queue remote:true', () => {
  it('ép priority về appointment (không tin client), tạo planned-remote, trả ETA ngay; gửi lại cùng clientUuid → 200', async () => {
    const { c, assistant, store } = await setup();
    const patientId = await patient(c, assistant);
    const clientUuid = uuid();
    const res = await queue(c, assistant, { clientUuid, patientId, remote: true, priority: 'urgent' });
    expect(res.statusCode).toBe(201);
    const item = res.json().item;
    expect(item).toMatchObject({ status: 'planned-remote', priority: 'appointment', remote: true, etaRough: true });
    expect(item.etaAt).toBe(NOW.toISOString()); // không ai trước mặt
    expect(store().checkIns.at(-1)!.input.priority).toBe('appointment');
    const again = await queue(c, assistant, { clientUuid, patientId, remote: true });
    expect(again.statusCode).toBe(200);
    expect(again.json().item.id).toBe(item.id);
  });

  // Finding 3: hai trường của cấp số lúc mất mạng không được dùng cho đăng ký từ xa.
  it.each([{ arrivedAt: '2026-10-19T03:00:00Z' }, { proposedNumber: 1 }, { arrivedAt: '2026-10-19T03:00:00+07:00', proposedNumber: 1 }])('từ chối %o (400), không chạm kho', async (extra) => {
    const { c, assistant, store } = await setup();
    const patientId = await patient(c, assistant);
    const res = await queue(c, assistant, { patientId, remote: true, ...extra });
    expect(res.statusCode).toBe(400);
    expect(res.json().issues.map((i: { path: string }) => i.path).sort()).toEqual(Object.keys(extra).sort());
    expect(store().checkIns).toHaveLength(0);
  });

  it('đăng ký từ xa chuyển xuống kho KHÔNG có arrivedAt/proposedNumber (giờ máy chủ, số kế tiếp); khách tại quầy vẫn nhận được', async () => {
    const { c, assistant, store } = await setup();
    const patientId = await patient(c, assistant);
    expect((await queue(c, assistant, { patientId, remote: true })).statusCode).toBe(201);
    expect(store().checkIns.at(-1)!.options).toEqual({});
    expect((await queue(c, assistant, { patientId, arrivedAt: '2026-10-20T02:00:00Z', proposedNumber: 7 })).statusCode).toBe(201);
    expect(store().checkIns.at(-1)!.options).toMatchObject({ proposedNumber: 7 });
  });

  // Finding 11: không tính được ETA thì nói rõ, không im lặng bỏ trường.
  it('không tính được ETA (gửi lại cho lượt đã hủy) → etaUnavailable: true, không có etaAt', async () => {
    const { c, assistant } = await setup();
    const patientId = await patient(c, assistant);
    const clientUuid = uuid();
    const id = (await queue(c, assistant, { clientUuid, patientId, remote: true })).json().item.id as string;
    expect((await c.app.inject({ method: 'POST', url: `/api/queue/${id}/cancel`, headers: auth(assistant) })).statusCode).toBe(200);
    const replay = (await queue(c, assistant, { clientUuid, patientId, remote: true })).json().item;
    expect(replay.etaAt).toBeUndefined();
    expect(replay.etaUnavailable).toBe(true);
  });
});

describe('GET /api/queue: làm giàu ETA hai lớp', () => {
  it('Lớp 2: chưa gán bác sĩ → hằng số dự phòng theo chuyên khoa × người trước mặt cùng chuyên khoa, rough', async () => {
    const { c, assistant } = await setup();
    const p = await patient(c, assistant);
    await queue(c, assistant, { patientId: p, priority: 'appointment' }); // nội, có hẹn, tại quầy
    await queue(c, assistant, { patientId: p, specialty: 'nhi', priority: 'urgent' }); // khác chuyên khoa: không tính
    await queue(c, assistant, { patientId: p, priority: 'normal' }); // nội thường: SAU lượt từ xa (appointment) khi tới quầy
    const remoteId = (await queue(c, assistant, { patientId: p, remote: true })).json().item.id;
    const mine = (await getQueue(c, assistant)).find((i) => i.id === remoteId)!;
    expect(mine.etaRough).toBe(true);
    expect(mine.etaAt).toBe(new Date(NOW.getTime() + 1 * DEFAULT_FALLBACK_SECONDS.noi * 1000).toISOString());
  });

  it('Lớp 1: lượt đã gán bác sĩ có p50 → p50 của bác sĩ đó, không rough; no-show → không có ETA; etaWarn khi lệch > 15 phút', async () => {
    const { c, assistant, doctor, store } = await setup();
    const p = await patient(c, assistant);
    store().p50.set('a-doctor', 300); // trước lần đọc p50 đầu tiên (đăng ký từ xa bên dưới đã đọc và giữ trong bộ nhớ đệm)
    const first = (await queue(c, assistant, { patientId: p })).json().item.id as string;
    const second = (await queue(c, assistant, { patientId: p })).json().item.id as string;
    const away = (await queue(c, assistant, { patientId: p, remote: true })).json().item.id as string;
    const v = store().visits.get(second)!;
    v.item = { ...v.item, doctorUserId: 'a-doctor', lastNotifiedEtaAt: new Date(NOW.getTime() - 20 * MIN).toISOString() };
    expect((await c.app.inject({ method: 'POST', url: `/api/queue/${away}/no-show`, headers: auth(doctor) })).statusCode).toBe(200);
    const items = await getQueue(c, assistant);
    const s = items.find((i) => i.id === second)!;
    expect(s).toMatchObject({ etaRough: false, etaAt: new Date(NOW.getTime() + 300_000).toISOString(), etaWarn: true });
    expect(items.find((i) => i.id === first)!.etaWarn).toBeUndefined();
    expect(items.find((i) => i.id === away)!.etaAt).toBeUndefined();
  });

  // Finding 4: không truy vấn 14 ngày × 1000 lượt mỗi lần hàng chờ tải lại.
  it('p50 dùng bộ nhớ đệm theo phòng khám: nhiều lần đọc hàng chờ + đăng ký từ xa = một lần tính; hoàn tất lượt khám thì tính lại', async () => {
    const { c, assistant, doctor, store } = await setup();
    const p = await patient(c, assistant);
    const id = (await queue(c, assistant, { patientId: p })).json().item.id as string;
    for (let k = 0; k < 3; k++) await getQueue(c, assistant);
    await queue(c, assistant, { patientId: p, remote: true });
    await c.app.inject({ method: 'GET', url: `/api/queue/${id}/reminder-preview`, headers: auth(assistant) });
    expect(store().p50Calls).toHaveLength(1);
    expect(store().p50Calls[0]).toEqual({ fromDay: '2026-10-07', limit: 1000 });
    expect((await c.app.inject({ method: 'POST', url: `/api/visits/${id}/open`, headers: auth(doctor) })).statusCode).toBe(200);
    const done = await c.app.inject({ method: 'POST', url: `/api/visits/${id}/complete`, headers: auth(doctor), payload: { clientUuid: uuid(), exam: { vitals: {} }, diagnoses: ['J06.9'] } });
    expect(done.statusCode).toBe(201);
    await getQueue(c, assistant);
    expect(store().p50Calls).toHaveLength(2);
    // Phòng khám khác có bộ nhớ đệm riêng.
    await getQueue(c, await login(c.app, 'b', 'b-doctor'));
    expect((c.stores.get('b') as FakeStore).p50Calls).toHaveLength(1);
  });
});

describe('check-in và no-show', () => {
  it('check-in: 409 khi không phải planned, 404 khi không có; no-show: phụ tá 403, 409 khi đã tới quầy', async () => {
    const { c, assistant, doctor } = await setup();
    const p = await patient(c, assistant);
    const walkIn = (await queue(c, assistant, { patientId: p })).json().item.id as string;
    const remote = (await queue(c, assistant, { patientId: p, remote: true })).json().item.id as string;
    const post = (url: string, token: string) => c.app.inject({ method: 'POST', url, headers: auth(token) });
    expect((await post(`/api/queue/${walkIn}/checkin`, assistant)).json()).toMatchObject({ error: 'not-planned' });
    expect((await post(`/api/queue/${walkIn}/checkin`, assistant)).statusCode).toBe(409);
    expect((await post(`/api/queue/${uuid()}/checkin`, assistant)).statusCode).toBe(404);
    expect((await post(`/api/queue/${remote}/no-show`, assistant)).statusCode).toBe(403);
    expect((await post(`/api/queue/${remote}/checkin`, assistant)).statusCode).toBe(200);
    expect((await post(`/api/queue/${remote}/no-show`, doctor)).statusCode).toBe(409);
    expect((await post(`/api/queue/${remote}/checkin`, assistant)).statusCode).toBe(409);
  });

  // Quyết định của người dùng (finding 2/5): chỉ người lỡ lượt được chen; khách tới đúng lượt giữ thứ tự số.
  it('tới đúng lượt giữ thứ tự số; quay lại sau no-show có returnedAt và lên đầu nhóm cùng ưu tiên', async () => {
    const { c, assistant, doctor } = await setup();
    const p = await patient(c, assistant);
    const ids: string[] = [];
    for (let k = 0; k < 3; k++) ids.push((await queue(c, assistant, { patientId: p, remote: true })).json().item.id);
    const [a, b, z] = ids as [string, string, string];
    const post = (url: string, token: string) => c.app.inject({ method: 'POST', url, headers: auth(token) });
    await post(`/api/queue/${b}/no-show`, doctor);
    await post(`/api/queue/${z}/checkin`, assistant);
    await post(`/api/queue/${a}/checkin`, assistant);
    const waiting = async () => (await getQueue(c, assistant)).filter((i) => i.status === 'waiting');
    expect((await waiting()).map((i) => i.id)).toEqual([a, z]);
    expect((await waiting()).every((i) => i.returnedAt === undefined)).toBe(true);
    await post(`/api/queue/${b}/checkin`, assistant);
    const after = await waiting();
    expect(after.map((i) => i.id)).toEqual([b, a, z]);
    expect(after[0]!.returnedAt).toBe(NOW.toISOString());
  });
});

describe('GET /api/queue/:id/reminder-preview', () => {
  const preview = (c: Ctx, token: string, id: string) => c.app.inject({ method: 'GET', url: `/api/queue/${id}/reminder-preview`, headers: auth(token) });

  it('mốc theo cùng đường quyết định của bộ gửi: registered → soon → missed; SMS + số đã che', async () => {
    const { c, assistant, doctor } = await setup();
    const p = await patient(c, assistant);
    // 3 người có hẹn tại quầy đứng trước lượt từ xa → ahead = 3 > soonAhead → registered.
    for (let k = 0; k < 3; k++) await queue(c, assistant, { patientId: p, priority: 'appointment' });
    const id = (await queue(c, assistant, { patientId: p, remote: true })).json().item.id as string;
    const reg = (await preview(c, assistant, id)).json();
    expect(reg).toMatchObject({ simulated: true, channel: 'sms', recipient: '091****678', milestone: 'registered', wouldSend: true, reason: 'registered' });
    expect(JSON.stringify(reg)).not.toContain('0912345678');
    const p2 = await patient(c, assistant);
    const soon = (await queue(c, assistant, { patientId: p2, remote: true, specialty: 'nhi' })).json().item.id as string;
    expect((await preview(c, assistant, soon)).json().milestone).toBe('soon');
    await c.app.inject({ method: 'POST', url: `/api/queue/${id}/no-show`, headers: auth(doctor) });
    const missed = (await preview(c, assistant, id)).json();
    expect(missed.milestone).toBe('missed');
    expect(missed.lines.join(' ')).toContain('quay lại quầy');
  });

  it('chạy thử theo trạng thái nhắc đã lưu: vừa gửi tin thì wouldSend=false (quiet); đã gửi missed thì không còn mốc', async () => {
    const { c, assistant, doctor, store } = await setup();
    const p = await patient(c, assistant);
    const id = (await queue(c, assistant, { patientId: p, remote: true })).json().item.id as string;
    store().reminderStates.set(id, { sentCount: 1, sentSoon: true, lastSentAt: new Date(NOW.getTime() - 5 * MIN).toISOString(), lastNotifiedEtaAt: new Date(NOW.getTime() - 60 * MIN).toISOString() });
    expect((await preview(c, assistant, id)).json()).toMatchObject({ milestone: 'delayed', wouldSend: false, reason: 'quiet' });
    await c.app.inject({ method: 'POST', url: `/api/queue/${id}/no-show`, headers: auth(doctor) });
    store().reminderStates.set(id, { sentCount: 2, sentMissed: true });
    expect((await preview(c, assistant, id)).json()).toMatchObject({ milestone: null, lines: [], wouldSend: false, reason: 'missed-sent' });
  });

  // Finding 7: kênh theo SĐT hợp lệ, không theo việc trường có chữ.
  it.each([
    ['không có SĐT', undefined],
    ['SĐT lưu sẵn không hợp lệ', '12ab-không-phải-số'],
  ])('%s → channel null, recipient null, có cảnh báo sẽ không gửi được', async (_name, phone) => {
    const { c, assistant, store } = await setup();
    const p = await patient(c, assistant, {});
    const stored = store().patients.get(p)!;
    if (phone) stored.phone = phone;
    else delete stored.phone;
    const id = (await queue(c, assistant, { patientId: p, remote: true })).json().item.id as string;
    const res = await preview(c, assistant, id);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ channel: null, recipient: null, note: 'Chưa có số điện thoại hợp lệ: sẽ không gửi được' });
    expect(res.json().lines).toHaveLength(3);
  });

  it('409 cho lượt đang khám; 404 cho lượt không có', async () => {
    const { c, assistant, doctor } = await setup();
    const p = await patient(c, assistant);
    const id = (await queue(c, assistant, { patientId: p })).json().item.id as string;
    await c.app.inject({ method: 'POST', url: `/api/visits/${id}/open`, headers: auth(doctor) });
    expect((await preview(c, assistant, id)).statusCode).toBe(409);
    expect((await preview(c, assistant, uuid())).statusCode).toBe(404);
  });
});

describe('DoctorP50Cache', () => {
  it('giữ trong TTL, hết hạn thì tải lại, đổi cửa sổ ngày thì tải lại; lỗi không bị giữ', async () => {
    let t = 0;
    const cache = new DoctorP50Cache(DOCTOR_P50_TTL_MS, () => t);
    let loads = 0;
    const load = async () => new Map([['d', ++loads]]);
    expect((await cache.get('a', 'd1', load)).get('d')).toBe(1);
    t = DOCTOR_P50_TTL_MS - 1;
    expect((await cache.get('a', 'd1', load)).get('d')).toBe(1);
    t = DOCTOR_P50_TTL_MS;
    expect((await cache.get('a', 'd1', load)).get('d')).toBe(2);
    expect((await cache.get('a', 'd2', load)).get('d')).toBe(3);
    await expect(cache.get('b', 'd1', () => Promise.reject(new Error('x')))).rejects.toThrow('x');
    expect((await cache.get('b', 'd1', load)).get('d')).toBe(4);
    cache.invalidate('a');
    expect((await cache.get('a', 'd2', load)).get('d')).toBe(5);
  });
});
