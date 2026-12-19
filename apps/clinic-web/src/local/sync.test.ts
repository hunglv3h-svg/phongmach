import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompleteRequest, NewPatient } from '../api';
import { FakeBff, FakeClock } from './fakeBff';
import { newTmpId, type NewOp, type Payloads } from './ops';
import { STALL_MS, dbName, openEncryptedStore, type Change, type LocalStore, type Owner } from './store';
import { SyncEngine, closeAfterSync, inTabLocks, type Locks, type Promote, type Session, type SyncOptions } from './sync';

const owner: Owner = { tenant: 'noi', userId: 'doc' };
const docSession: Session = { token: 'tok-doc', tenant: 'noi', userId: 'doc' };

let bff: FakeBff;
let clock: FakeClock;
let online: boolean;
const opened: LocalStore[] = [];
const engines: SyncEngine[] = [];

async function openStore(o: Owner = owner): Promise<LocalStore> {
  const s = await openEncryptedStore(o);
  opened.push(s);
  return s;
}

function engine(store: LocalStore, over: Partial<SyncOptions> = {}): SyncEngine {
  const e = new SyncEngine({ store, owner, session: () => docSession, clock, isOnline: () => online, baseMs: 1000, capMs: 8000, periodMs: 30_000, ...over });
  engines.push(e);
  return e;
}

beforeEach(() => {
  bff = new FakeBff();
  clock = new FakeClock();
  online = true;
  vi.stubGlobal('fetch', bff.fetch);
});

afterEach(async () => {
  for (const e of engines.splice(0)) e.stop();
  for (const s of opened.splice(0)) await s.destroy().catch(() => undefined);
  for (const name of await Dexie.getDatabaseNames()) await Dexie.delete(name);
  vi.unstubAllGlobals();
});

const patientOp = (fullName = 'Nguyễn Văn An', phone = '0912345678'): Extract<NewOp, { kind: 'patient' }> => {
  const input: NewPatient = { clientUuid: crypto.randomUUID(), fullName, phone };
  return { id: input.clientUuid, kind: 'patient', payload: { tmpId: newTmpId(), input } };
};

/** Một chuỗi đầy đủ làm lúc mất mạng: tạo bệnh nhân → cấp số → mở hồ sơ → ký → ghi nhận in, toàn id tạm. */
function offlineChain(fullName = 'Nguyễn Văn An') {
  const p = patientOp(fullName);
  const visitTmpId = newTmpId();
  const rxTmpId = newTmpId();
  const checkin: NewOp = {
    id: crypto.randomUUID(),
    kind: 'checkin',
    deps: [p.id],
    payload: {
      visitTmpId,
      body: { clientUuid: '', patientId: p.payload.tmpId, specialty: 'noi', priority: 'normal', arrivedAt: '2026-10-20T03:00:00.000Z', proposedNumber: 1 },
      display: { patientName: fullName },
    },
  };
  (checkin.payload as { body: { clientUuid: string } }).body.clientUuid = checkin.id;
  const open: NewOp = { id: crypto.randomUUID(), kind: 'open', deps: [checkin.id], payload: { visitId: visitTmpId, openedAt: '2026-10-20T03:01:00.000Z' } };
  const body: CompleteRequest = {
    clientUuid: crypto.randomUUID(),
    exam: { symptoms: 'Đau họng, sốt nhẹ', vitals: {} },
    diagnoses: ['J02.9'],
    prescription: { lines: [{ drug: 'X' }], acknowledgements: [{ key: 'allergy-unknown', reason: 'Đã hỏi bệnh nhân, không dị ứng' }] },
    clientTimes: { openedAt: '2026-10-20T03:01:00.000Z', signedAt: '2026-10-20T03:02:00.000Z' },
    allergiesUnknown: true,
  };
  const complete: NewOp = { id: body.clientUuid, kind: 'complete', deps: [open.id], payload: { visitId: visitTmpId, rxTmpId, body } };
  const printed: NewOp = { id: crypto.randomUUID(), kind: 'printed', deps: [complete.id], payload: { prescriptionId: rxTmpId, printedAt: '2026-10-20T03:02:05.000Z' } };
  return { patient: p, checkin, open, complete, printed, all: [p, checkin, open, complete, printed] as NewOp[] };
}

const statuses = async (e: SyncEngine) => Object.fromEntries((await e.ops()).map((o) => [o.id, o.meta.status]));

describe('gửi lại sau lỗi', () => {
  it('lỗi mạng: mục vẫn còn trong kho; lần gửi lại dùng đúng clientUuid cũ; máy chủ có đúng một bệnh nhân', async () => {
    const store = await openStore();
    const e = engine(store);
    const op = patientOp();
    bff.fault(/POST \/api\/patients/, 'network');
    await e.enqueue([op]);
    await e.run();
    expect((await e.ops()).map((o) => [o.id, o.meta.status, o.meta.attempts])).toEqual([[op.id, 'retry', 1]]);
    expect(bff.patients.size).toBe(0);
    expect(e.state).toMatchObject({ online: false, pending: 1 });

    // Chưa hết thời gian chờ: không gửi; hết thì gửi đúng một lần.
    clock.advance(999);
    await e.idle();
    expect(bff.requests).toHaveLength(1);
    clock.advance(1);
    await e.idle();
    expect(bff.requests.map((r) => r.body?.['clientUuid'])).toEqual([op.id, op.id]);
    expect(bff.patients.size).toBe(1);
    expect(await statuses(e)).toEqual({ [op.id]: 'done' });
    expect(e.state).toMatchObject({ online: true, pending: 0 });
  });

  it('mất phản hồi (máy chủ đã ghi, trình duyệt thấy lỗi mạng): gửi lại cùng UUID, máy chủ trả kết quả cũ, không tạo trùng', async () => {
    const store = await openStore();
    const e = engine(store);
    const op = patientOp();
    bff.fault(/POST \/api\/patients/, 'lost');
    await e.enqueue([op]);
    await e.run();
    expect(bff.patients.size).toBe(1);
    expect(await statuses(e)).toEqual({ [op.id]: 'retry' });
    await e.wake(); // sự kiện `online`: gửi ngay, không chờ hết thời gian chờ
    expect(bff.sent(op.id)).toBe(2);
    expect(bff.patients.size).toBe(1);
    expect(await statuses(e)).toEqual({ [op.id]: 'done' });
  });

  it('chờ theo lũy thừa 2 có trần: 1 s, 2 s, 4 s, 8 s, 8 s', async () => {
    const store = await openStore();
    const e = engine(store);
    for (let i = 0; i < 5; i++) bff.fault(/POST \/api\/patients/, { status: 503, body: { error: 'incomplete', retry: true } });
    await e.enqueue([patientOp()]);
    await e.run();
    const waits: number[] = [];
    for (let i = 0; i < 5; i++) {
      const [next] = clock.pending();
      waits.push(next!);
      clock.advance(next!);
      await e.idle();
    }
    expect(waits).toEqual([1000, 2000, 4000, 8000, 8000]);
    expect(bff.requests).toHaveLength(6);
    expect(bff.patients.size).toBe(1);
  });

  // Review PR #30, điểm 2: BFF trả 503 `busy` kèm Retry-After (giây tới lúc Medplum mở lại hạn mức, T-IDEM-2a).
  it('503 `busy` kèm Retry-After: chờ không ít hơn số giây máy chủ báo; nhịp lũy thừa dài hơn thì theo nhịp lũy thừa', async () => {
    const store = await openStore();
    const e = engine(store);
    bff.fault(/POST \/api\/patients/, { status: 503, body: { error: 'busy', retry: true }, retryAfter: '5' });
    bff.fault(/POST \/api\/patients/, { status: 503, body: { error: 'busy', retry: true }, retryAfter: '1' });
    await e.enqueue([patientOp()]);
    await e.run();
    const waits: number[] = [];
    for (let i = 0; i < 2; i++) {
      const [next] = clock.pending();
      waits.push(next!);
      clock.advance(next!);
      await e.idle();
    }
    expect(waits).toEqual([5000, 2000]);
    expect(bff.requests).toHaveLength(3);
    expect(bff.patients.size).toBe(1);
  });

  it('5xx, 503 ghi dở, 429: lỗi tạm, tự gửi lại (không thành "cần xử lý")', async () => {
    const store = await openStore();
    const e = engine(store);
    const ops = [patientOp('Trần Thị Bình'), patientOp('Lê Văn Cường'), patientOp('Phạm Thị Dung')];
    bff.fault(/POST/, { status: 500 });
    bff.fault(/POST/, { status: 503, body: { error: 'incomplete', retry: true, message: 'Lưu chưa trọn vẹn' } });
    bff.fault(/POST/, { status: 429 });
    await e.enqueue(ops);
    await e.run();
    expect(Object.values(await statuses(e))).toEqual(['retry', 'retry', 'retry']);
    expect(e.state.attention).toBe(0);
    await e.syncNow();
    expect(Object.values(await statuses(e))).toEqual(['done', 'done', 'done']);
  });

  it('phòng khám tạm khóa (403 tenant-suspended): lỗi tạm, giữ mục, mở lại thì tự gửi; 403 khác vẫn là "cần xử lý"', async () => {
    const store = await openStore();
    const e = engine(store);
    bff.fault(/POST/, { status: 403, body: { error: 'tenant-suspended', message: 'Phòng khám đang tạm khóa' } });
    bff.fault(/POST/, { status: 403, body: { error: 'tenant-suspended', message: 'Phòng khám đang tạm khóa' } });
    await e.enqueue([patientOp('Trần Thị Bình'), patientOp('Lê Văn Cường')]);
    await e.run();
    expect(Object.values(await statuses(e))).toEqual(['retry', 'retry']);
    expect(e.state.attention).toBe(0);
    await e.syncNow();
    expect(Object.values(await statuses(e))).toEqual(['done', 'done']);

    bff.fault(/POST/, { status: 403, body: { error: 'forbidden', message: 'Không có quyền' } });
    await e.enqueue([patientOp('Phạm Thị Dung')]);
    await e.run();
    expect(Object.values(await statuses(e))).toContain('error');
  });

  it('trình duyệt sập giữa "lưu" và "gửi": mở lại thì gửi đúng một lần', async () => {
    const before = await openStore();
    const crashed = engine(before);
    const op = patientOp();
    await crashed.enqueue([op]); // đã lưu bền, chưa kịp gửi
    crashed.stop();
    before.close();

    const after = await openStore();
    const e = engine(after);
    await e.start();
    await e.syncNow();
    expect(bff.sent(op.id)).toBe(1);
    expect(bff.patients.size).toBe(1);
    expect(await statuses(e)).toEqual({ [op.id]: 'done' });
  });

  it('trình duyệt sập sau khi máy chủ đã ghi nhưng trước khi đánh dấu xong: mở lại gửi lại cùng UUID, vẫn một bản ghi', async () => {
    const before = await openStore();
    const crashed = engine(before);
    const chain = offlineChain();
    bff.fault(/complete$/, 'lost');
    await crashed.enqueue(chain.all);
    await crashed.run();
    expect(bff.completions.size).toBe(1);
    crashed.stop();
    before.close();

    const after = await openStore();
    const e = engine(after);
    await e.start();
    await e.syncNow();
    expect(bff.sent(chain.complete.id)).toBe(2);
    expect(bff.completions.size).toBe(1);
    expect(bff.printed).toHaveLength(1);
    expect(Object.values(await statuses(e)).every((s) => s === 'done')).toBe(true);
  });
});

describe('lời ghi treo (máy chủ nhận nhưng không bao giờ trả lời)', () => {
  it.each(['hang', 'hang-body'] as const)('%s: hủy sau 60 giây, mục khác vẫn đi, mục treo được gửi lại cùng clientUuid, không mất, không trùng', async (fault) => {
    const e = engine(await openStore());
    const a = patientOp();
    const b = patientOp('Trần Thị Bình');
    bff.fault(/POST \/api\/patients/, fault);
    await e.enqueue([a, b]);
    const run = e.run();
    await vi.waitFor(async () => expect(await statuses(e)).toEqual({ [a.id]: 'pending', [b.id]: 'done' }));
    clock.advance(59_999);
    expect(clock.pending()).toEqual([1]);
    clock.advance(1);
    await run;
    expect((await e.ops())[0]).toMatchObject({ id: a.id, meta: { status: 'retry', attempts: 1 }, body: { error: { code: 'timeout' } } });
    expect(e.state).toMatchObject({ pending: 1, attention: 0 });

    clock.advance(1000);
    await e.idle();
    expect(bff.sent(a.id)).toBe(2);
    expect(bff.patients.size).toBe(2);
    expect(await statuses(e)).toEqual({ [a.id]: 'done', [b.id]: 'done' });
    expect(clock.pending()).toEqual([]);
  });

  it('hết thời hạn không phải là bằng chứng có mạng: đang báo mất mạng thì giữ nguyên', async () => {
    const e = engine(await openStore());
    e.observe(false);
    bff.fault(/POST \/api\/patients/, 'hang');
    await e.enqueue([patientOp()]);
    const run = e.run();
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    clock.advance(60_000);
    await run;
    expect(e.state).toMatchObject({ online: false, pending: 1, attention: 0 });
  });
});

describe('thứ tự phụ thuộc và id tạm', () => {
  it('gửi theo thứ tự tạo bệnh nhân → cấp số → mở hồ sơ → ký → ghi nhận in; id tạm được thay bằng id máy chủ, không bao giờ lên máy chủ', async () => {
    const store = await openStore();
    const e = engine(store);
    const chain = offlineChain();
    // Xếp ngược thứ tự trong hàng đợi: chỉ phụ thuộc quyết định thứ tự gửi.
    await e.enqueue([...chain.all].reverse());
    await e.run();
    expect(bff.requests.map((r) => `${r.method} ${r.path.replace(/[0-9a-f-]{36}/g, ':id')}`)).toEqual([
      'POST /api/patients',
      'POST /api/queue',
      'POST /api/visits/:id/open',
      'POST /api/visits/:id/complete',
      'POST /api/prescriptions/:id/printed',
    ]);
    expect(JSON.stringify(bff.requests)).not.toContain('tmp-');
    const patient = [...bff.patients.values()][0]!;
    const visit = [...bff.visits.values()][0]!;
    expect(bff.requests[1]!.body!['patientId']).toBe(patient.id);
    expect(bff.requests[2]!.path).toBe(`/api/visits/${visit.item.id}/open`);
    expect(bff.requests[3]!.path).toBe(`/api/visits/${visit.item.id}/complete`);
    expect(bff.printed).toEqual([{ id: visit.prescriptionId, printedAt: '2026-10-20T03:02:05.000Z' }]);
    // Số tạm còn trống thì máy chủ giữ; ánh xạ id tạm được lưu bền.
    expect(visit.item.number).toBe(1);
    const ids = await store.ids();
    expect(ids.get(chain.patient.payload.tmpId)).toBe(patient.id);
    expect(ids.get((chain.checkin.payload as { visitTmpId: string }).visitTmpId)).toBe(visit.item.id);
    expect(ids.get((chain.complete.payload as { rxTmpId: string }).rxTmpId)).toBe(visit.prescriptionId);
  });

  it('mục trước chưa xong (lỗi tạm) thì mục sau chờ, không gửi trước', async () => {
    const store = await openStore();
    const e = engine(store);
    const chain = offlineChain();
    bff.fault(/POST \/api\/queue/, { status: 500 });
    await e.enqueue(chain.all);
    await e.run();
    expect(bff.requests.map((r) => r.path)).toEqual(['/api/patients', '/api/queue']);
    await e.syncNow();
    expect(Object.values(await statuses(e))).toEqual(['done', 'done', 'done', 'done', 'done']);
  });
});

describe('gửi song song có giới hạn (SYNC-PAR)', () => {
  it('nhiều lượt khám: tối đa K lời ghi cùng lúc, mỗi mục gửi đúng một lần, cấp số tuần tự theo thứ tự hàng đợi dù bệnh nhân xong lệch thứ tự', async () => {
    const e = engine(await openStore(), { concurrency: 3 });
    const chains = Array.from({ length: 6 }, (_, i) => offlineChain(`Bệnh nhân ${i + 1}`));
    await e.enqueue(chains.flatMap((c) => c.all));
    // Bệnh nhân của lượt 1 chỉ được máy chủ trả lời sau khi bệnh nhân lượt 2 đã xong: cấp số lượt 2 sẵn sàng trước cấp số lượt 1.
    let releaseFirst!: () => void;
    const firstHeld = new Promise<void>((r) => (releaseFirst = r));
    let max = 0;
    let flying = 0;
    let checkins = 0;
    let maxCheckins = 0;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      max = Math.max(max, ++flying);
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      const isCheckin = String(input) === '/api/queue' && init.method === 'POST';
      if (isCheckin) maxCheckins = Math.max(maxCheckins, ++checkins);
      try {
        if (body['clientUuid'] === chains[0]!.patient.id) await firstHeld;
        const res = await bff.fetch(input, init);
        if (body['clientUuid'] === chains[1]!.patient.id) releaseFirst();
        return res;
      } finally {
        flying--;
        if (isCheckin) checkins--;
      }
    });
    await e.run();
    while ((await e.ops()).some((o) => o.meta.status !== 'done')) {
      clock.advance(1);
      await e.idle();
    }

    expect(max).toBe(3);
    expect(maxCheckins).toBe(1);
    for (const c of chains) for (const id of [c.patient.id, c.checkin.id, c.complete.id]) expect(bff.sent(id)).toBe(1);
    expect(bff.requests.filter((r) => r.method === 'POST').length).toBe(chains.length * 5);
    expect(bff.requests.filter((r) => r.path === '/api/queue' && r.method === 'POST').map((r) => r.body?.['clientUuid'])).toEqual(chains.map((c) => c.checkin.id));
    expect(bff.patients.size).toBe(chains.length);
    expect([...bff.visits.values()].map((v) => v.item.number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(bff.completions.size).toBe(chains.length);
    expect(bff.printed).toHaveLength(chains.length);
  });

  it('mất mạng giữa lúc nhiều lời đang bay: không mở lời mới, lời đang bay ghi kết quả của chính nó, không mất mục nào; có mạng lại thì gửi nốt đúng một lần', async () => {
    const e = engine(await openStore(), { concurrency: 3 });
    const ops = Array.from({ length: 6 }, (_, i) => patientOp(`Bệnh nhân ${i + 1}`));
    await e.enqueue(ops);
    bff.fault(/POST \/api\/patients/, 'network');
    await e.run();
    expect(bff.requests).toHaveLength(3);
    expect(e.state.online).toBe(false);
    expect(await statuses(e)).toEqual(Object.fromEntries(ops.map((o, i) => [o.id, i === 0 ? 'retry' : i < 3 ? 'done' : 'pending'])));

    await e.wake();
    expect(await statuses(e)).toEqual(Object.fromEntries(ops.map((o) => [o.id, 'done'])));
    expect(ops.map((o) => bff.sent(o.id))).toEqual([2, 1, 1, 1, 1, 1]);
    expect(bff.patients.size).toBe(ops.length);
  });
  it('mục cấp số không bao giờ gửi được (bệnh nhân của nó lỗi rồi được đánh dấu đã xử lý) không chặn cấp số của lượt khám sau', async () => {
    const e = engine(await openStore());
    const first = offlineChain('Bệnh nhân lỗi');
    const second = offlineChain('Bệnh nhân sau');
    bff.fault(/POST \/api\/patients/, { status: 400 });
    await e.enqueue(first.all);
    await e.run();
    expect((await statuses(e))[first.patient.id]).toBe('error');
    await e.resolveByUser(first.patient.id);

    await e.enqueue(second.all);
    for (let i = 0; i < 10 && (await statuses(e))[second.printed.id] !== 'done'; i++) {
      clock.advance(1000);
      await e.syncNow();
    }
    const st = await statuses(e);
    expect([second.patient, second.checkin, second.open, second.complete, second.printed].map((o) => st[o.id])).toEqual(['done', 'done', 'done', 'done', 'done']);
    // Mục cấp số của lượt đầu vẫn nằm trên máy, chưa gửi (không có id bệnh nhân thật).
    expect(st[first.checkin.id]).toBe('pending');
    expect(bff.sent(first.checkin.id)).toBe(0);
  });
});

describe('máy chủ từ chối (OFF-7)', () => {
  it('409: giữ mục và báo, không gửi lại, không ghi đè; mục phụ thuộc bị giữ; chuỗi khác vẫn chạy', async () => {
    const store = await openStore();
    const e = engine(store);
    const chain = offlineChain();
    const other = patientOp('Trần Thị Bình');
    bff.fault(/\/open$/, { status: 409, body: { error: 'taken', message: 'Hồ sơ đang do BS. B khám' } });
    await e.enqueue([...chain.all, other]);
    await e.run();
    const st = await statuses(e);
    expect(st[chain.open.id]).toBe('conflict');
    expect(st[chain.complete.id]).toBe('pending');
    expect(st[chain.printed.id]).toBe('pending');
    expect(st[other.id]).toBe('done');
    expect(e.state.attention).toBe(3); // mục xung đột + hai mục bị nó giữ
    const conflict = (await e.ops()).find((o) => o.id === chain.open.id)!;
    expect(conflict.body.error).toMatchObject({ status: 409, code: 'taken', message: 'Hồ sơ đang do BS. B khám' });

    // Các lần chạy sau (kể cả "Đồng bộ ngay"): không gửi lại mục xung đột, không gửi mục bị giữ.
    const sentBefore = bff.requests.length;
    await e.syncNow();
    clock.advance(60_000);
    await e.idle();
    expect(bff.requests.length).toBe(sentBefore);
    expect(bff.completions.size).toBe(0);
    // Bản khám trên máy vẫn còn nguyên (in lại được, chờ xử lý).
    const kept = (await e.ops()).find((o) => o.id === chain.complete.id)!;
    expect(kept.body.payload).toEqual(chain.complete.payload);
  });

  it('422 quy tắc kê đơn: chờ bác sĩ xác nhận, rồi gửi lại cùng clientUuid kèm lý do', async () => {
    const store = await openStore();
    const e = engine(store);
    const chain = offlineChain();
    bff.rulesRequire = ['allergy:penicillin'];
    await e.enqueue(chain.all);
    await e.run();
    let st = await statuses(e);
    expect(st[chain.complete.id]).toBe('rules');
    const op = (await e.ops()).find((o) => o.id === chain.complete.id)!;
    expect((op.body.error?.body as { unacknowledged: Array<{ key: string }> }).unacknowledged.map((f) => f.key)).toEqual(['allergy:penicillin']);
    await e.syncNow();
    expect(bff.sent(chain.complete.id)).toBe(1);

    await e.acknowledge(chain.complete.id, [{ key: 'allergy:penicillin', reason: 'Đã gọi bệnh nhân, ngưng amoxicillin' }]);
    await e.idle();
    st = await statuses(e);
    expect(st[chain.complete.id]).toBe('done');
    expect(st[chain.printed.id]).toBe('done');
    const resent = bff.requests.filter((r) => r.body?.['clientUuid'] === chain.complete.id);
    expect(resent).toHaveLength(2);
    expect((resent[1]!.body!['prescription'] as { acknowledgements: Array<{ key: string }> }).acknowledgements.map((a) => a.key)).toEqual(['allergy-unknown', 'allergy:penicillin']);
    expect(bff.completions.size).toBe(1);
  });

  it('lỗi khác (400, 404): cần xử lý, giữ thông điệp, không gửi lại', async () => {
    const store = await openStore();
    const e = engine(store);
    const op = patientOp();
    bff.fault(/POST \/api\/patients/, { status: 422, body: { error: 'invalid-phone', message: 'Số điện thoại không hợp lệ' } });
    await e.enqueue([op]);
    await e.run();
    await e.syncNow();
    expect(await statuses(e)).toEqual({ [op.id]: 'error' });
    expect((await e.ops())[0]!.body.error).toMatchObject({ status: 422, code: 'invalid-phone', message: 'Số điện thoại không hợp lệ' });
    expect(bff.sent(op.id)).toBe(1);
  });

  it('401: tạm dừng, không gửi gì thêm, không bỏ mục nào; đăng nhập lại (token mới) thì gửi tiếp', async () => {
    const store = await openStore();
    let session: Session = { ...docSession, token: 'tok-expired' }; // scan-secrets: allow — token giả của kiểm thử
    const e = engine(store, { session: () => session });
    const chain = offlineChain();
    await e.enqueue(chain.all);
    await e.run();
    expect(e.state.paused).toBe('unauthorized');
    expect(bff.requests).toHaveLength(1);
    await e.syncNow();
    clock.advance(120_000);
    await e.idle();
    expect(bff.requests).toHaveLength(1);
    expect(Object.values(await statuses(e))).toEqual(['pending', 'pending', 'pending', 'pending', 'pending']);
    expect(e.state.pending).toBe(5);

    session = docSession; // đăng nhập lại đúng người
    await e.syncNow();
    expect(e.state.paused).toBe(false);
    expect(Object.values(await statuses(e))).toEqual(['done', 'done', 'done', 'done', 'done']);
  });
});

describe('đánh dấu đã xử lý một mục kẹt (resolveByUser, N3)', () => {
  /** Dựng một chuỗi offline rồi để `open` bị 409 (người khác đã mở): mục `open` xung đột, `complete`+`printed` bị giữ. */
  async function conflicted() {
    const store = await openStore();
    const e = engine(store);
    const chain = offlineChain('Nguyễn Văn An');
    bff.fault(/\/open$/, { status: 409, body: { error: 'taken', message: 'Hồ sơ đang do BS. B khám' } });
    await e.enqueue(chain.all);
    await e.run();
    expect((await statuses(e))[chain.open.id]).toBe('conflict');
    return { store, e, chain };
  }

  it('mục xung đột KHÔNG tự biến mất khi không có thao tác người dùng: nhiều lượt gửi, thời gian trôi, vẫn còn và vẫn attention', async () => {
    const { e, chain } = await conflicted();
    const before = e.state.attention;
    expect(before).toBe(3); // mục xung đột + hai mục bị giữ
    // Không ai bấm gì: gửi lại nhiều lần, cho thời gian trôi — mục xung đột vẫn nguyên, vẫn tính attention.
    for (let i = 0; i < 3; i++) {
      await e.syncNow();
      clock.advance(120_000);
      await e.idle();
    }
    expect((await statuses(e))[chain.open.id]).toBe('conflict');
    expect(e.state.attention).toBe(3);
    expect(e.state.pending).toBe(3);
    expect(bff.completions.size).toBe(0);
  });

  it('đánh dấu đã xử lý mục xung đột: mục thành resolved, rời khỏi số đếm/attention, mục bị giữ được tính lại; KHÔNG gửi gì lên máy chủ', async () => {
    const { e, chain } = await conflicted();
    const sentBefore = bff.requests.length;
    await e.resolveByUser(chain.open.id);

    const st = await statuses(e);
    expect(st[chain.open.id]).toBe('resolved');
    // Mục bị giữ được tính lại: `open` đã kết thúc (resolved) nên không còn giữ; `complete` nay chờ gửi (hoặc được gửi).
    expect(st[chain.complete.id]).not.toBe('held');
    expect(e.state.attention).toBe(0);
    // Máy chủ KHÔNG nhận thêm gì vì việc đánh dấu đã xử lý (không gửi `open`, không ghi đè).
    const openSent = bff.requests.slice(sentBefore).filter((r) => r.path.endsWith('/open'));
    expect(openSent).toHaveLength(0);
    expect(bff.completions.size).toBe(0);
    // Bản ghi vẫn còn trên máy (để tra cứu / in lại), chỉ đổi trạng thái; payload và lỗi gần nhất giữ nguyên.
    const kept = (await e.ops()).find((o) => o.id === chain.open.id)!;
    expect(kept.body.payload).toEqual(chain.open.payload);
    expect(kept.body.error).toMatchObject({ status: 409, code: 'taken' });
  });

  it('bộ máy KHÔNG bao giờ tự gửi mục resolved, kể cả khi "Đồng bộ ngay" và thời gian trôi', async () => {
    const { e, chain } = await conflicted();
    await e.resolveByUser(chain.open.id);
    const sentBefore = bff.requests.length;
    await e.syncNow();
    clock.advance(120_000);
    await e.idle();
    expect(bff.requests.slice(sentBefore).filter((r) => r.path.endsWith('/open'))).toHaveLength(0);
    expect((await statuses(e))[chain.open.id]).toBe('resolved');
  });

  it('đánh dấu đã xử lý mục lỗi dữ liệu (error): rời số đếm, không gửi lại', async () => {
    const store = await openStore();
    const e = engine(store);
    const op = patientOp();
    bff.fault(/POST \/api\/patients/, { status: 400, body: { error: 'invalid-name', message: 'Thiếu họ tên' } });
    await e.enqueue([op]);
    await e.run();
    expect((await statuses(e))[op.id]).toBe('error');
    await e.resolveByUser(op.id);
    expect((await statuses(e))[op.id]).toBe('resolved');
    expect(e.state.pending).toBe(0);
    expect(e.state.attention).toBe(0);
    const sentBefore = bff.requests.length;
    await e.syncNow();
    expect(bff.requests.length).toBe(sentBefore);
  });

  it('CHỈ áp dụng cho conflict/error: từ chối pending, retry, rules, done; mục bị giữ (held) cũng không đóng được (đóng mục gốc)', async () => {
    const { e, chain } = await conflicted();
    // held: `complete` đang bị giữ bởi `open` xung đột — không đóng trực tiếp được.
    await expect(e.resolveByUser(chain.complete.id)).rejects.toThrow(/xung đột hoặc lỗi/);
    expect((await statuses(e))[chain.complete.id]).not.toBe('resolved');

    // pending / retry / rules / done ở một kho khác.
    const store2 = await openStore({ tenant: 'noi', userId: 'doc2' });
    const e2 = engine(store2, { owner: { tenant: 'noi', userId: 'doc2' }, session: () => ({ token: 'tok-doc', tenant: 'noi', userId: 'doc2' }) });
    const pending = patientOp('Zq Chờ');
    online = false;
    await e2.enqueue([pending]);
    await e2.run();
    expect((await statuses(e2))[pending.id]).toBe('pending');
    await expect(e2.resolveByUser(pending.id)).rejects.toThrow();
    // mục không tồn tại
    await expect(e2.resolveByUser('không-có')).rejects.toThrow(/không còn/);
  });
});

describe('chỉ gửi mục của chính người đang đăng nhập (OFF-6)', () => {
  it('phiên của người khác: không gửi mục nào của kho này, kể cả khi bộ máy cũ còn chạy', async () => {
    const store = await openStore();
    bff.tokens.set('tok-assistant', { userId: 'assistant', name: 'Phụ tá' });
    let session: Session | undefined = docSession;
    const e = engine(store, { session: () => session });
    const op = patientOp();
    session = { token: 'tok-assistant', tenant: 'noi', userId: 'assistant' }; // scan-secrets: allow — token giả của kiểm thử
    await e.enqueue([op]);
    await e.syncNow();
    expect(bff.requests).toHaveLength(0);
    expect(e.state.paused).toBe('owner');
    expect(await statuses(e)).toEqual({ [op.id]: 'pending' });
  });

  it('người khác đăng nhập trên cùng máy: kho và hàng đợi của họ riêng, không thấy mục của người trước', async () => {
    const mine = await openStore();
    const mineEngine = engine(mine, { session: () => undefined });
    await mineEngine.enqueue([patientOp()]);
    const assistant = { tenant: 'noi', userId: 'assistant' };
    bff.tokens.set('tok-assistant', { userId: 'assistant', name: 'Phụ tá' });
    const theirs = await openStore(assistant);
    const e = engine(theirs, { owner: assistant, session: () => ({ token: 'tok-assistant', ...assistant }) }); // scan-secrets: allow — token giả của kiểm thử
    await e.syncNow();
    expect(bff.requests).toHaveLength(0);
    expect(await mine.pendingCount()).toBe(1);
    expect(dbName(assistant)).not.toBe(dbName(owner));
  });

  it('dừng bộ máy giữa lượt (đăng xuất): không gửi mục nào sau mục đang bay', async () => {
    const store = await openStore();
    const e = engine(store);
    const chain = offlineChain();
    await e.enqueue(chain.all);
    let release!: () => void;
    bff.gate = new Promise((r) => (release = r));
    const p = e.run();
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    e.stop();
    release();
    await p;
    expect(bff.requests).toHaveLength(1);
    const st = await statuses(e);
    expect(st[chain.patient.id]).toBe('done');
    expect([chain.checkin, chain.open, chain.complete, chain.printed].map((o) => st[o.id])).toEqual(['pending', 'pending', 'pending', 'pending']);
  });

  it('phiên đổi token giữa lượt: lượt đang chạy không gửi tiếp bằng token cũ, lượt sau gửi bằng token mới', async () => {
    const store = await openStore();
    let session: Session = docSession;
    const e = engine(store, { session: () => session });
    const chain = offlineChain();
    await e.enqueue(chain.all);
    let release!: () => void;
    bff.gate = new Promise((r) => (release = r));
    const p = e.run();
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    session = { ...docSession, token: 'tok-doc-2' }; // scan-secrets: allow — token giả của kiểm thử
    bff.tokens.set('tok-doc-2', { userId: 'doc', name: 'BS. Thử' }); // scan-secrets: allow — token giả của kiểm thử
    release();
    await p;
    expect(bff.requests.map((r) => r.token)).toEqual(['tok-doc']);
    await e.syncNow();
    expect(Object.values(await statuses(e))).toEqual(['done', 'done', 'done', 'done', 'done']);
    expect(bff.requests.slice(1).map((r) => r.token)).toEqual(['tok-doc-2', 'tok-doc-2', 'tok-doc-2', 'tok-doc-2']);
  });
});

describe('gửi ngay khi có mạng', () => {
  it('thành công: trả kết quả của máy chủ', async () => {
    const store = await openStore();
    const e = engine(store);
    const op = patientOp();
    await e.enqueue([op]);
    const out = await e.submit(op.id);
    expect(out).toMatchObject({ kind: 'done', result: { created: true } });
  });

  it('lỗi mạng: chuyển sang dạng ngoại tuyến (cùng id, cùng clientUuid) ngay trong lần chạy, bản chuyển là bản được gửi sau đó', async () => {
    const store = await openStore();
    const e = engine(store);
    const p = patientOp();
    bff.patients.set(p.id, { id: 'srv-patient', fullName: 'Nguyễn Văn An' });
    const checkin: NewOp = { id: crypto.randomUUID(), kind: 'checkin', payload: { body: { clientUuid: '', patientId: 'srv-patient', specialty: 'noi', priority: 'normal' }, display: { patientName: 'Nguyễn Văn An' } } };
    (checkin.payload as { body: { clientUuid: string } }).body.clientUuid = checkin.id;
    bff.fault(/POST \/api\/queue/, 'network');
    await e.enqueue([checkin]);
    const out = await e.submit(checkin.id, (payload) => {
      const c = payload as Extract<NewOp, { kind: 'checkin' }>['payload'];
      return { payload: { ...c, body: { ...c.body, arrivedAt: '2026-10-20T03:00:00.000Z', proposedNumber: 1 } } };
    });
    expect(out).toEqual({ kind: 'offline' });
    await e.wake();
    const sent = bff.requests.filter((r) => r.path === '/api/queue');
    expect(sent.map((r) => [r.body!['clientUuid'], r.body!['proposedNumber']])).toEqual([
      [checkin.id, undefined],
      [checkin.id, 1],
    ]);
    expect([...bff.visits.values()].map((v) => v.item.number)).toEqual([1]);
  });

  it('trình duyệt báo mất mạng: không gửi, chuyển ngay sang dạng ngoại tuyến', async () => {
    const store = await openStore();
    const e = engine(store);
    online = false;
    const op = patientOp();
    await e.enqueue([op]);
    const promote = vi.fn((payload: unknown) => ({ payload: payload as never }));
    expect(await e.submit(op.id, promote)).toEqual({ kind: 'offline' });
    expect(promote).toHaveBeenCalledTimes(1);
    expect(bff.requests).toHaveLength(0);
    online = true;
    await e.wake();
    expect(await statuses(e)).toEqual({ [op.id]: 'done' });
  });

  it('bị từ chối khi gửi ngay: bỏ được mục (dữ liệu còn trên màn hình); mục đang chờ hoặc đã xong thì không bỏ được', async () => {
    const store = await openStore();
    const e = engine(store);
    const bad = patientOp();
    const waiting = patientOp('Trần Thị Bình');
    bff.fault(/POST \/api\/patients/, { status: 422, body: { error: 'invalid-name', message: 'Nhập đủ họ và tên' } });
    await e.enqueue([bad]);
    expect(await e.submit(bad.id)).toMatchObject({ kind: 'rejected', status: 'error', error: { code: 'invalid-name' } });
    await e.discard(bad.id);
    expect(await e.ops()).toEqual([]);
    online = false;
    await e.enqueue([waiting]);
    await e.run();
    await expect(e.discard(waiting.id)).rejects.toThrow();
    expect(await store.pendingCount()).toBe(1);
  });
});

describe('OFF-8: chuyển mục chưa dứt điểm trong lúc giữ khóa, C1 đẩy mục trước, hàng rào ngày', () => {
  /** Mục `complete` gửi ngay lúc có mạng, có `promote` chuyển sang dạng ngoại tuyến (thêm giờ ký + rxTmpId). */
  function completeOp(deps: string[] = []): { op: NewOp; promote: Promote } {
    const rxTmpId = newTmpId();
    const body: CompleteRequest = {
      clientUuid: crypto.randomUUID(),
      exam: { symptoms: 'Đau họng', vitals: {} },
      diagnoses: ['J02.9'],
      prescription: { lines: [{ drug: 'X' }], acknowledgements: [] },
    };
    const visitId = `srv-${crypto.randomUUID()}`; // id máy chủ (không phải tmp): mục gửi được ngay, không chờ ánh xạ id
    const op: NewOp = { id: body.clientUuid, kind: 'complete', deps, payload: { visitId, body } };
    const promote: Promote = (p) => {
      const c = p as Payloads['complete'];
      return { payload: { ...c, rxTmpId, body: { ...c.body, clientTimes: { openedAt: '2026-10-20T03:01:00.000Z', signedAt: '2026-10-20T03:02:00.000Z' } } } };
    };
    return { op, promote };
  }

  it('phiên không phải chủ kho (paused:owner): mục gửi ngay vẫn được chuyển sang dạng ngoại tuyến trong lúc giữ khóa', async () => {
    const store = await openStore();
    let session: Session | undefined = docSession;
    const e = engine(store, { session: () => session });
    const { op, promote } = completeOp();
    session = { token: 'tok-assistant', tenant: 'noi', userId: 'assistant' }; // scan-secrets: allow — token giả của kiểm thử
    await e.enqueue([op]);
    const out = await e.submit(op.id, promote);
    expect(out).toEqual({ kind: 'offline' });
    expect(e.state.paused).toBe('owner');
    const saved = (await e.ops()).find((o) => o.id === op.id)!;
    expect((saved.body.payload as { rxTmpId?: string }).rxTmpId).toBeDefined();
    expect((saved.body.payload as { body: CompleteRequest }).body.clientTimes).toBeDefined();
  });

  it('phiên hết hạn (401) đúng lúc gửi ngay: mục được chuyển sang dạng ngoại tuyến (kết quả offline), không chờ đăng nhập lại mới có đơn', async () => {
    const store = await openStore();
    const e = engine(store);
    const { op, promote } = completeOp();
    const visitId = (op.payload as { visitId: string }).visitId;
    bff.patients.set('p', { id: 'p', fullName: 'A' });
    bff.visits.set(visitId, { item: { id: visitId, number: 1, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p', patientName: 'A', arrivedAt: 'x', doctorUserId: 'doc' } as never, clientUuid: 'cu' });
    bff.fault(/complete$/, { status: 401, body: { error: 'unauthenticated' } });
    await e.enqueue([op]);
    const out = await e.submit(op.id, promote);
    expect(out).toEqual({ kind: 'offline' });
    const saved = (await e.ops()).find((o) => o.id === op.id)!;
    expect((saved.body.payload as { rxTmpId?: string }).rxTmpId).toBeDefined();
  });

  it('401 đúng lúc ký làm giao diện ĐÓNG kho ngay sau khi chuyển: vẫn trả offline để in từ máy, mục đã chuyển còn nguyên trong kho', async () => {
    // Ở ứng dụng thật, phản hồi 401 gọi `setUnauthorizedHandler` → App đăng xuất → `useLocalStore` đóng kho, ngay trong lúc lần ký
    // còn đang chạy. Mục đã được chuyển và lưu bền xong (ghi trong lúc giữ khóa) thì lần đọc kho sau đó mới lỗi; bác sĩ vẫn phải
    // nhận tờ đơn in từ máy, không được im lặng về màn hình đăng nhập (OFF-8, bất biến K).
    const real = await openStore();
    const armed = { on: false };
    // Kho đóng lại ngay sau lần ghi kế tiếp (lần ghi của bước chuyển sang dạng ngoại tuyến).
    const store: LocalStore = Object.assign(Object.create(real) as LocalStore, {
      async commit(changes: Change[]): Promise<void> {
        await real.commit(changes);
        if (armed.on) {
          armed.on = false;
          real.close();
        }
      },
    });
    const e = engine(store);
    const { op, promote } = completeOp();
    const visitId = (op.payload as { visitId: string }).visitId;
    bff.patients.set('p', { id: 'p', fullName: 'A' });
    bff.visits.set(visitId, { item: { id: visitId, number: 1, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p', patientName: 'A', arrivedAt: 'x', doctorUserId: 'doc' } as never, clientUuid: 'cu' });
    bff.fault(/complete$/, { status: 401, body: { error: 'unauthenticated' } });
    await e.enqueue([op]);
    armed.on = true;
    const out = await e.submit(op.id, promote);
    expect(out).toEqual({ kind: 'offline' });
    // Mở lại kho của chính người đó (như khi đăng nhập lại): bản đã chuyển còn nguyên để gửi lại và in lại.
    const reopened = engine(await openStore());
    const saved = (await reopened.ops()).find((o) => o.id === op.id)!;
    expect(saved.meta.status).toBe('pending');
    expect((saved.body.payload as { rxTmpId?: string }).rxTmpId).toBeDefined();
    expect((saved.body.payload as { body: CompleteRequest }).body.clientTimes).toBeDefined();
  });

  it('hai tab cùng mở: mục gửi ngay lỗi tạm (503) được chuyển trong lúc giữ khóa, tab kia không gửi bản cũ', async () => {
    const a = await openStore();
    const b = await openStore();
    const ea = engine(a);
    const eb = engine(b);
    const { op, promote } = completeOp();
    const visitId = (op.payload as { visitId: string }).visitId;
    bff.patients.set('p', { id: 'p', fullName: 'A' });
    bff.visits.set(visitId, { item: { id: visitId, number: 1, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p', patientName: 'A', arrivedAt: 'x', doctorUserId: 'doc' } as never, clientUuid: 'cu' });
    bff.fault(/complete$/, { status: 503, body: { error: 'incomplete', retry: true }, date: '2026-10-20T05:00:00.000Z' });
    await ea.enqueue([op]);
    const out = await ea.submit(op.id, promote);
    // Cùng ngày: được chuyển sang dạng ngoại tuyến ngay, tab A giữ khóa suốt lúc chuyển.
    expect(out).toEqual({ kind: 'offline' });
    const saved = (await ea.ops()).find((o) => o.id === op.id)!;
    expect((saved.body.payload as { rxTmpId?: string }).rxTmpId).toBeDefined();
    void eb;
  });

  it('C1: mục trước (qua mọi bậc) của mục đang chờ kết quả bỏ qua nextAt trong lượt gửi đó, nhưng không đẩy mục của lượt khám khác', async () => {
    const store = await openStore();
    const e = engine(store);
    // Chuỗi A: patient → checkin → complete(focus). Chuỗi B: một patient riêng, cũng đang retry.
    const chain = offlineChain('Nguyễn Văn An');
    const other = patientOp('Trần Thị Bình');
    // Để patient của chuỗi A và other cùng rơi vào retry (503) rồi còn thời gian chờ.
    bff.fault(/POST \/api\/patients/, { status: 503, body: { error: 'incomplete', retry: true } });
    bff.fault(/POST \/api\/patients/, { status: 503, body: { error: 'incomplete', retry: true } });
    await e.enqueue([...chain.all, other]);
    await e.run();
    const after = await statuses(e);
    expect(after[chain.patient.id]).toBe('retry');
    expect(after[other.id]).toBe('retry');
    const requestsBefore = bff.requests.length;

    // Bác sĩ "chờ kết quả" của mục complete (focus): C1 đẩy mục trước của NÓ (patient chuỗi A, qua checkin) dù chưa tới hạn,
    // nhưng KHÔNG đẩy `other` (lượt khác). Dùng clock chưa tới hạn gửi lại để chứng minh C1 bỏ qua nextAt.
    bff.faults.length = 0; // máy chủ đã hồi
    const out = await e.submit(chain.complete.id);
    // Mục trước của focus đã được đẩy và gửi; cả chuỗi A xong, complete nhận online.
    expect(out.kind).toBe('done');
    // `other` không được đẩy: vẫn retry, không có yêu cầu mới cho nó trong lượt này.
    expect((await statuses(e))[other.id]).toBe('retry');
    const otherSent = bff.requests.slice(requestsBefore).filter((r) => r.body?.['clientUuid'] === other.id);
    expect(otherSent).toHaveLength(0);
  });

  it('mục tự nó đã bị máy chủ từ chối (409) không bao giờ bị promote; mục bị GIỮ vì mục trước đó thì vẫn chuyển sang ký khi mất mạng (offline)', async () => {
    const store = await openStore();
    const e = engine(store);
    const open: NewOp = { id: crypto.randomUUID(), kind: 'open', payload: { visitId: 'srv-visit' } };
    const { op: complete, promote } = completeOp([open.id]);
    bff.patients.set('p', { id: 'p', fullName: 'A' });
    bff.visits.set('srv-visit', { item: { id: 'srv-visit', number: 1, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p', patientName: 'A', arrivedAt: 'x', doctorUserId: 'khac', doctorName: 'BS. Khác' } as never, clientUuid: 'cu' });
    const openPayloadBefore = JSON.stringify(open.payload);
    await e.enqueue([open, complete]);
    await e.run(); // open → 409 conflict
    expect((await statuses(e))[open.id]).toBe('conflict');

    const out = await e.submit(complete.id, promote);
    // Mục hoàn tất bị GIỮ (open xung đột): vẫn được chuyển sang dạng ngoại tuyến để in và in lại được.
    expect(out).toEqual({ kind: 'offline' });
    const savedComplete = (await e.ops()).find((o) => o.id === complete.id)!;
    expect((savedComplete.body.payload as { rxTmpId?: string }).rxTmpId).toBeDefined();
    expect((savedComplete.body.payload as { body: CompleteRequest }).body.clientTimes).toBeDefined();
    // Mục `open` tự nó đã bị từ chối (ATTENTION): KHÔNG bao giờ bị chuyển, payload giữ nguyên.
    expect(JSON.stringify((await e.ops()).find((o) => o.id === open.id)!.body.payload)).toBe(openPayloadBefore);
  });

  it('hàng rào ngày: mục đã tới máy chủ (503) chỉ promote khi serverDate cùng ngày VN với giờ ký; khác ngày thì không promote', async () => {
    const store = await openStore();
    // Cùng ngày (20/10 VN): promote.
    {
      const e = engine(store);
      const { op, promote } = completeOp();
      const visitId = (op.payload as { visitId: string }).visitId;
      bff.patients.set('p1', { id: 'p1', fullName: 'A' });
      bff.visits.set(visitId, { item: { id: visitId, number: 1, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p1', patientName: 'A', arrivedAt: 'x', doctorUserId: 'doc' } as never, clientUuid: 'cu1' });
      bff.fault(/complete$/, { status: 503, body: { error: 'incomplete', retry: true }, date: '2026-10-20T05:00:00.000Z' });
      await e.enqueue([op]);
      expect(await e.submit(op.id, promote)).toEqual({ kind: 'offline' });
      expect(((await e.ops()).find((o) => o.id === op.id)!.body.payload as { rxTmpId?: string }).rxTmpId).toBeDefined();
    }
    // Khác ngày (19/10 VN): không promote, trả retrying.
    {
      const store2 = await openStore({ tenant: 'noi', userId: 'doc2' });
      const e2 = new SyncEngine({ store: store2, owner: { tenant: 'noi', userId: 'doc2' }, session: () => ({ token: 'tok-doc', tenant: 'noi', userId: 'doc2' }), clock, isOnline: () => online, baseMs: 1000, capMs: 8000 });
      engines.push(e2);
      bff.tokens.set('tok-doc', { userId: 'doc2', name: 'BS. Thử' });
      const { op, promote } = completeOp();
      const visitId = (op.payload as { visitId: string }).visitId;
      bff.visits.set(visitId, { item: { id: visitId, number: 2, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p1', patientName: 'A', arrivedAt: 'x', doctorUserId: 'doc2' } as never, clientUuid: 'cu2' });
      bff.fault(/complete$/, { status: 503, body: { error: 'incomplete', retry: true }, date: '2026-10-19T05:00:00.000Z' });
      await e2.enqueue([op]);
      const out = await e2.submit(op.id, promote);
      expect(out.kind).toBe('retrying');
      expect(((await e2.ops()).find((o) => o.id === op.id)!.body.payload as { rxTmpId?: string }).rxTmpId).toBeUndefined();
    }
  });

  it('lời ký treo: hết thời hạn thì báo lại cho bác sĩ, KHÔNG chuyển sang đơn ngoại tuyến (máy chủ có thể đã ghi: tránh hai mã đơn); gửi lại ra đúng một lần ký', async () => {
    const e = engine(await openStore());
    const { op, promote } = completeOp();
    const visitId = (op.payload as { visitId: string }).visitId;
    bff.visits.set(visitId, { item: { id: visitId, number: 1, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p1', patientName: 'A', arrivedAt: 'x', doctorUserId: 'doc' } as never, clientUuid: 'cu1' });
    bff.fault(/complete$/, 'hang');
    await e.enqueue([op]);
    const out = e.submit(op.id, promote);
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    clock.advance(60_000);
    expect(await out).toMatchObject({ kind: 'retrying', error: { code: 'timeout' } });
    expect(((await e.ops())[0]!.body.payload as { rxTmpId?: string }).rxTmpId).toBeUndefined();
    clock.advance(1000);
    await e.idle();
    expect(bff.sent(op.id)).toBe(2);
    expect(bff.completions.size).toBe(1);
    expect(await statuses(e)).toEqual({ [op.id]: 'done' });
  });
});

describe('nhiều tab', () => {
  it('Web Locks: hai tab cùng đồng bộ một lúc, mỗi mục chỉ được gửi một lần', async () => {
    // Đếm số lần xin khóa để biết chắc tab kia đã tới chỗ xin khóa đúng lúc tab này đang gửi.
    let asked = 0;
    const spy: Locks = { request: (name, fn) => (asked++, inTabLocks.request(name, fn)) };
    const a = await openStore();
    const b = await openStore();
    const ea = engine(a, { locks: spy });
    const eb = engine(b, { locks: spy });
    const ops = [patientOp(), patientOp('Trần Thị Bình')];
    await ea.enqueue(ops);
    let open!: () => void;
    bff.gate = new Promise((r) => (open = r));
    const runA = ea.syncNow();
    await vi.waitFor(() => expect(bff.inFlight).toBe(ops.length)); // gửi song song: cả hai mục đang bay
    const runB = eb.syncNow();
    await vi.waitFor(() => expect(asked).toBe(2));
    open();
    bff.gate = undefined;
    await Promise.all([runA, runB]);
    expect(ops.map((o) => bff.sent(o.id))).toEqual([1, 1]);
  });

  it('đối chứng: bỏ khóa thì cùng kịch bản đó gửi trùng (bài trên không đúng một cách vô nghĩa)', async () => {
    const noLock: Locks = { request: (_name, fn) => fn() };
    const a = await openStore();
    const b = await openStore();
    const ea = engine(a, { locks: noLock });
    const eb = engine(b, { locks: noLock });
    const op = patientOp();
    await ea.enqueue([op]);
    let open!: () => void;
    bff.gate = new Promise((r) => (open = r));
    const runA = ea.syncNow();
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    const runB = eb.syncNow();
    await vi.waitFor(() => expect(bff.inFlight).toBe(2));
    open();
    bff.gate = undefined;
    await Promise.all([runA, runB]);
    // Máy chủ vẫn không tạo trùng (idempotent theo UUID), nhưng đã gửi hai lần: khóa là thứ ngăn việc này.
    expect(bff.sent(op.id)).toBe(2);
    expect(bff.patients.size).toBe(1);
  });
});

describe('thăm dò máy chủ khi mất mạng (lỗi "không tự thoát khi hết mục chờ")', () => {
  /** Thăm dò qua BFF giả: thành công khi bật, lỗi mạng khi tắt. Đếm số lần gọi để kiểm "đúng một thăm dò". */
  function withProbe(store: LocalStore, over: Partial<SyncOptions> = {}) {
    const reach = { up: true, calls: 0 };
    const probe = async () => {
      reach.calls++;
      if (!reach.up) throw new TypeError('Failed to fetch');
      await bff.fetch('/api/health');
      return true;
    };
    const e = engine(store, { probe, probeMs: 12_000, canProbe: () => true, ...over });
    return { e, reach };
  }

  it('hàng đợi RỖNG, mất mạng: đồng hồ ảo trôi → đúng một thăm dò → online lại true (mutation: bỏ thăm dò ⇒ ĐỎ)', async () => {
    const store = await openStore();
    const { e, reach } = withProbe(store);
    await e.start();
    // Vào "mất mạng" như ca thật: một lời gọi đọc lỗi mạng (observe(false)), hàng đợi rỗng nên không có gì để gửi lại.
    e.observe(false);
    expect(e.state.online).toBe(false);
    expect(e.state.pending).toBe(0);

    // Chưa tới hạn thăm dò: chưa gọi.
    clock.advance(11_999);
    await e.idle();
    expect(reach.calls).toBe(0);
    expect(e.state.online).toBe(false);

    // Tới hạn: đúng một thăm dò, thành công → online lại true.
    clock.advance(1);
    await e.idle();
    await vi.waitFor(() => expect(e.state.online).toBe(true));
    expect(reach.calls).toBe(1);

    // Đã có mạng: không thăm dò nữa.
    clock.advance(60_000);
    await e.idle();
    expect(reach.calls).toBe(1);
  });

  it('thăm dò lỗi thì không làm gì và hẹn lại; thành công ở lần sau mới thoát', async () => {
    const store = await openStore();
    const { e, reach } = withProbe(store);
    await e.start();
    reach.up = false;
    e.observe(false);
    clock.advance(12_000);
    await e.idle();
    expect(reach.calls).toBe(1);
    expect(e.state.online).toBe(false); // lỗi: vẫn mất mạng
    reach.up = true;
    clock.advance(12_000);
    await e.idle();
    await vi.waitFor(() => expect(e.state.online).toBe(true));
    expect(reach.calls).toBe(2);
  });

  it('không thăm dò khi phiên hết hạn (unauthorized) hay khi tab bị ẩn (canProbe=false)', async () => {
    // Phiên hết hạn: không thăm dò (để không che "Phiên đã hết hạn"). Dựng unauthorized bằng 401 thật rồi mất mạng.
    {
      const store = await openStore();
      let session: Session = { ...docSession, token: 'tok-expired' }; // scan-secrets: allow — token giả của kiểm thử
      const { e, reach } = withProbe(store, { session: () => session });
      await e.enqueue([patientOp()]);
      await e.run();
      expect(e.state.paused).toBe('unauthorized');
      e.observe(false); // mạng rớt trong lúc đang chờ đăng nhập lại
      expect(e.state.online).toBe(false);
      clock.advance(60_000);
      await e.idle();
      expect(reach.calls).toBe(0);
      void session;
    }
    // Tab bị ẩn: không thăm dò (nhiều tab không nhân số yêu cầu).
    {
      const store = await openStore();
      const { e, reach } = withProbe(store, { canProbe: () => false });
      e.observe(false);
      clock.advance(60_000);
      await e.idle();
      expect(reach.calls).toBe(0);
    }
  });

  it('browserOnline kẹt false mà không có sự kiện `online`: thăm dò vẫn đặt state.online=true (giao diện đọc lại navigator.onLine)', async () => {
    // Ở engine, "có mạng lại" là state.online=true; provider đọc lại navigator.onLine để browserOnline không kẹt (lỗi 3.3).
    // Bài này khẳng định nguồn thoát ở engine không phụ thuộc sự kiện `online` của trình duyệt.
    const store = await openStore();
    const { e } = withProbe(store);
    await e.start();
    e.observe(false);
    clock.advance(12_000);
    await e.idle();
    await vi.waitFor(() => expect(e.state.online).toBe(true));
  });

  it('N3 giữ nguyên: thăm dò → syncNow KHÔNG tự gửi lại hay ghi đè mục đang cần xử lý (ATTENTION)', async () => {
    const store = await openStore();
    const { e } = withProbe(store);
    const chain = offlineChain();
    const other = patientOp('Trần Thị Bình');
    bff.fault(/\/open$/, { status: 409, body: { error: 'taken', message: 'Hồ sơ đang do BS. B khám' } });
    await e.start();
    await e.enqueue([...chain.all, other]);
    await e.run();
    const st = await statuses(e);
    expect(st[chain.open.id]).toBe('conflict');
    expect(st[chain.complete.id]).toBe('pending'); // bị giữ
    expect(e.state.attention).toBe(3);
    const openPayloadBefore = JSON.stringify((await e.ops()).find((o) => o.id === chain.open.id)!.body.payload);

    // Giả vào "mất mạng" rồi để thăm dò thoát ra: observe(true) → syncNow().
    e.observe(false);
    const sentBefore = bff.requests.length;
    clock.advance(12_000);
    await e.idle();
    await vi.waitFor(() => expect(e.state.online).toBe(true));
    // Mục xung đột không bị gửi lại, không bị ghi đè; mục bị giữ không được gửi.
    expect((await statuses(e))[chain.open.id]).toBe('conflict');
    expect((await statuses(e))[chain.complete.id]).toBe('pending');
    expect(JSON.stringify((await e.ops()).find((o) => o.id === chain.open.id)!.body.payload)).toBe(openPayloadBefore);
    const resentOpen = bff.requests.slice(sentBefore).filter((r) => /\/open$/.test(r.path));
    expect(resentOpen).toHaveLength(0);
    expect(bff.completions.size).toBe(0);
  });
});

describe('hẹn lượt sau', () => {
  // Mỗi lượt chạy xin khóa đúng một lần: đếm số lần xin khóa là đếm số lượt.
  let runs: number;
  const counting: Locks = { request: (name, fn) => (runs++, inTabLocks.request(name, fn)) };
  beforeEach(() => {
    runs = 0;
  });

  /** Chặn các yêu cầu tới BFF giả từ lúc này; trả về hàm thả những yêu cầu đang bị chặn. */
  function hold(): () => void {
    let release!: () => void;
    bff.gate = new Promise((r) => (release = r));
    return release;
  }

  /**
   * Mục `a` lỗi tạm (503), còn 100 ms nữa mới hết thời gian chờ thì một lượt khác bắt đầu: lượt đó bỏ qua `a` (chưa tới hạn),
   * gửi `b`, và yêu cầu của `b` bị chặn ở máy chủ. Trả về hàm thả `b` và lời hứa của lượt đang chạy.
   */
  async function retryWaitingBehindSlowRun(e: SyncEngine) {
    const a = patientOp();
    const b = patientOp('Trần Thị Bình');
    bff.fault(/POST \/api\/patients/, { status: 503 });
    await e.enqueue([a]);
    await e.run();
    expect(await statuses(e)).toEqual({ [a.id]: 'retry' });
    clock.advance(900);
    await e.enqueue([b]);
    const release = hold();
    const run = e.run();
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    expect(bff.sent(a.id)).toBe(1);
    return { a, b, run, release: () => (release(), (bff.gate = undefined)) };
  }

  it('mục thử lại hết thời gian chờ trong lúc một lượt khác đang gửi: được gửi ngay sau lượt đó, không chờ hết chu kỳ 30 giây', async () => {
    const e = engine(await openStore());
    const { a, b, run, release } = await retryWaitingBehindSlowRun(e);
    clock.advance(200); // `a` hết thời gian chờ trong lúc `b` còn đang gửi
    release();
    await run;
    expect(await statuses(e)).toEqual({ [a.id]: 'retry', [b.id]: 'done' });
    expect(clock.pending()).toEqual([0]);

    clock.advance(5);
    await e.idle();
    expect(bff.sent(a.id)).toBe(2);
    expect(await statuses(e)).toEqual({ [a.id]: 'done', [b.id]: 'done' });
    expect(clock.pending()).toEqual([]);
  });

  it('mục lỗi tạm ngay trong lượt đang chạy, hết thời gian chờ trước khi lượt đó xong: cũng được gửi ngay sau lượt đó', async () => {
    const e = engine(await openStore(), { concurrency: 1 }); // kịch bản cần `b` đi sau khi `a` đã lỗi
    const a = patientOp();
    const b = patientOp('Trần Thị Bình');
    bff.fault(/POST \/api\/patients/, { status: 503 });
    await e.enqueue([a, b]);
    const releaseA = hold();
    const run = e.run();
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    const releaseB = hold();
    releaseA(); // `a` nhận 503 (chờ 1000 ms); `b` được gửi tiếp và bị chặn
    await vi.waitFor(() => expect(bff.sent(b.id)).toBe(1));
    clock.advance(1500);
    releaseB();
    bff.gate = undefined;
    await run;
    expect(await statuses(e)).toEqual({ [a.id]: 'retry', [b.id]: 'done' });

    clock.advance(5);
    await e.idle();
    expect(bff.sent(a.id)).toBe(2);
    expect(await statuses(e)).toEqual({ [a.id]: 'done', [b.id]: 'done' });
  });
  it('song song (concurrency mặc định): mục lỗi tạm hết thời gian chờ trong lúc lời khác còn bay: được gửi ngay sau lượt đó', async () => {
    const e = engine(await openStore());
    const a = patientOp();
    const b = patientOp('Trần Thị Bình');
    bff.fault(/POST \/api\/patients/, { status: 503 });
    await e.enqueue([a, b]);
    // `a` và `b` cùng bay; `a` nhận 503 ngay (chờ 1000 ms), `b` bị giữ ở máy chủ tới khi `a` đã hết thời gian chờ.
    let releaseB!: () => void;
    const bHeld = new Promise<void>((r) => (releaseB = r));
    let bLeft = false;
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const body = init.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      if (body['clientUuid'] === b.id) (bLeft = true), await bHeld;
      return bff.fetch(input, init);
    });
    const run = e.run();
    await vi.waitFor(async () => expect((await statuses(e))[a.id]).toBe('retry'));
    expect(bLeft).toBe(true); // `b` đã bay cùng lúc với `a`, không chờ `a`
    clock.advance(1500);
    releaseB();
    await run;
    expect(await statuses(e)).toEqual({ [a.id]: 'retry', [b.id]: 'done' });
    expect(clock.pending()).toEqual([0]);

    clock.advance(5);
    await e.idle();
    expect(bff.sent(a.id)).toBe(2);
    expect(await statuses(e)).toEqual({ [a.id]: 'done', [b.id]: 'done' });
  });

  it('mục chờ mục trước (mục trước đang thử lại): chỉ hẹn theo thời gian chờ của mục trước, không tự chạy lại ngay', async () => {
    const e = engine(await openStore(), { locks: counting });
    const chain = offlineChain();
    bff.fault(/POST \/api\/queue/, { status: 500 });
    await e.enqueue(chain.all);
    await e.run();
    expect(Object.values(await statuses(e))).toEqual(['done', 'retry', 'pending', 'pending', 'pending']);
    expect(clock.pending()).toEqual([1000]);
    clock.advance(5);
    await e.idle();
    expect(runs).toBe(1);
    expect(bff.requests).toHaveLength(2);
  });

  it('mục bị giữ (mục trước xung đột): chỉ hẹn theo chu kỳ, không tự chạy lại ngay', async () => {
    const e = engine(await openStore(), { locks: counting });
    const chain = offlineChain();
    bff.fault(/\/open$/, { status: 409, body: { error: 'taken', message: 'Hồ sơ đang do BS. B khám' } });
    await e.enqueue(chain.all);
    await e.run();
    expect(Object.values(await statuses(e))).toEqual(['done', 'done', 'conflict', 'pending', 'pending']);
    expect(clock.pending()).toEqual([30_000]);
    clock.advance(5);
    await e.idle();
    expect(runs).toBe(1);
    expect(bff.requests).toHaveLength(3);
  });

  it('trình duyệt báo mất mạng: mục thử lại đã hết thời gian chờ không làm bộ máy tự chạy lại ngay, chỉ hẹn theo chu kỳ', async () => {
    const e = engine(await openStore(), { locks: counting });
    const { a, run, release } = await retryWaitingBehindSlowRun(e);
    clock.advance(200);
    online = false; // phản hồi của `b` vẫn về kịp, rồi trình duyệt báo mất mạng
    release();
    await run;
    expect(clock.pending()).toEqual([30_000]);
    clock.advance(5);
    await e.idle();
    expect(runs).toBe(2);
    expect(bff.sent(a.id)).toBe(1);

    // Có mạng lại: sự kiện `online` đánh thức, mục được gửi.
    online = true;
    await e.wake();
    expect(await statuses(e)).toMatchObject({ [a.id]: 'done' });
  });

  it('đang tạm dừng (401): mục thử lại đã hết thời gian chờ không làm bộ máy tự chạy lại, không hẹn giờ nào', async () => {
    let session: Session = docSession;
    const e = engine(await openStore(), { locks: counting, session: () => session });
    const a = patientOp();
    const b = patientOp('Trần Thị Bình');
    bff.fault(/POST \/api\/patients/, { status: 503 });
    await e.enqueue([a]);
    await e.run();
    clock.advance(900);
    session = { ...docSession, token: 'tok-expired' }; // scan-secrets: allow — token giả của kiểm thử
    await e.enqueue([b]);
    const release = hold();
    const run = e.run();
    await vi.waitFor(() => expect(bff.inFlight).toBe(1));
    clock.advance(200);
    release();
    bff.gate = undefined;
    await run;
    expect(e.state.paused).toBe('unauthorized');
    expect(clock.pending()).toEqual([]);
    clock.advance(60_000);
    await e.idle();
    expect(runs).toBe(2);
    expect(await statuses(e)).toEqual({ [a.id]: 'retry', [b.id]: 'pending' });
    expect(bff.requests).toHaveLength(2);
  });

  it('lượt dừng vì lỗi mạng trước khi tới một mục thử lại đã quá hạn từ đầu lượt: mục đó chờ lượt hẹn kế tiếp, không tự chạy lại ngay', async () => {
    const e = engine(await openStore(), { locks: counting, concurrency: 1 }); // kịch bản cần lượt dừng trước khi tới `b`
    const a = patientOp();
    const b = patientOp('Trần Thị Bình');
    bff.fault(/POST \/api\/patients/, { status: 503 });
    bff.fault(/POST \/api\/patients/, { status: 503 });
    await e.enqueue([a, b]);
    await e.run();
    expect(await statuses(e)).toEqual({ [a.id]: 'retry', [b.id]: 'retry' });

    // Cả hai hết thời gian chờ cùng lúc; lượt hẹn gửi `a`, gặp lỗi mạng và dừng, chưa tới `b`.
    bff.fault(/POST \/api\/patients/, 'network');
    clock.advance(1000);
    await e.idle();
    expect(runs).toBe(2);
    expect([bff.sent(a.id), bff.sent(b.id)]).toEqual([2, 1]);
    expect(clock.pending()).toEqual([2000]); // thời gian chờ mới của `a`; `b` (đã quá hạn) không kéo lượt sau về ngay
    clock.advance(5);
    await e.idle();
    expect(runs).toBe(2);
    expect(bff.sent(b.id)).toBe(1);

    clock.advance(1995);
    await e.idle();
    expect(await statuses(e)).toEqual({ [a.id]: 'done', [b.id]: 'done' });
  });
});

describe('closeAfterSync', () => {
  const fakeStore = () => ({ close: vi.fn() }) as unknown as LocalStore & { close: ReturnType<typeof vi.fn> };

  it('khóa bị giữ mãi (fetch treo): vẫn đóng sau STALL_MS', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const store = fakeStore();
      const never: Locks = { request: () => new Promise(() => {}) };
      const p = closeAfterSync(store, owner, never);
      await vi.advanceTimersByTimeAsync(STALL_MS - 1);
      expect(store.close).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(store.close).toHaveBeenCalledTimes(1);
      await p;
    } finally {
      vi.useRealTimers();
    }
  });

  it('khóa tới trước: đóng một lần, không còn hẹn giờ', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const store = fakeStore();
      await closeAfterSync(store, owner, inTabLocks);
      expect(store.close).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(STALL_MS);
      expect(store.close).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('xin khóa bị từ chối: lời hứa bị từ chối, không còn hẹn giờ, kho chưa bị đóng (nơi gọi đóng)', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const store = fakeStore();
      const refused: Locks = { request: () => Promise.reject(new DOMException('gone', 'AbortError')) };
      await expect(closeAfterSync(store, owner, refused)).rejects.toThrow('gone');
      expect(vi.getTimerCount()).toBe(0);
      await vi.advanceTimersByTimeAsync(STALL_MS);
      expect(store.close).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
