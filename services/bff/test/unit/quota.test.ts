// Hết hạn mức FHIR (kế hoạch 5.9, giới hạn (m)(2)): Medplum trả 429 thì BFF trả 503 `busy` kèm Retry-After, không phải 500.
// Đi qua kho thật (MedplumClinicStore) nối với một Medplum giả ném đúng lỗi Medplum 5.2.0 ném khi chặn theo hạn mức, rồi qua
// bộ xử lý lỗi thật của BFF.
import { OperationOutcomeError, deepClone, serverError, setRateLimitReset, tooManyRequests, type MedplumClient } from '@medplum/core';
import type { NewPatientInput } from '@phongmach/fhir-vn-model';
import { describe, expect, it } from 'vitest';
import { MedplumClinicStore } from '../../src/medplum.js';
import { captureLogs, login, makeApp, type FakeStore } from './helpers.js';

/** Như `FhirRateLimiter.block` của máy chủ Medplum 5.2.0 (đã đọc mã trong ảnh `medplum/medplum-server:5.2.0`). */
function quotaError(msBeforeNext: number): OperationOutcomeError {
  const outcome = deepClone(tooManyRequests);
  outcome.issue[0]!.diagnostics = JSON.stringify({ _remainingPoints: 0, _msBeforeNext: msBeforeNext, _consumedPoints: 50011, _isFirstInDuration: false, limit: 50000 });
  setRateLimitReset(outcome, msBeforeNext);
  return new OperationOutcomeError(outcome);
}

/** Kho thật mà mọi lời gọi Medplum đều bị chặn theo hạn mức. */
const throttled = (msBeforeNext: number) => {
  const fail = async () => {
    throw quotaError(msBeforeNext);
  };
  return new MedplumClinicStore({ search: fail, searchOne: fail, searchResources: fail, readResource: fail, createResourceIfNoneExist: fail, updateResource: fail } as unknown as MedplumClient);
};

describe('BFF khi Medplum báo hết hạn mức FHIR (429)', () => {
  const UUID = '3f2b8d1e-6c4a-4f0e-9a57-2d1c8b7e5a10';

  it('lời ghi: 503 `busy` kèm Retry-After theo lúc Medplum mở lại hạn mức, log không có dữ liệu bệnh nhân', async () => {
    const logs = captureLogs();
    const c = makeApp({ logStream: logs.stream });
    const token = await login(c.app, 'a', 'a-assistant');
    const store = (await c.factory('a')) as FakeStore;
    const real = throttled(41_200);
    store.createPatient = ((input: NewPatientInput) => real.createPatient(input)) as FakeStore['createPatient'];
    const res = await c.app.inject({ method: 'POST', url: '/api/patients', headers: { authorization: `Bearer ${token}` }, payload: { clientUuid: UUID, fullName: 'Nguyễn Văn An', phone: '0912345678' } });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('42');
    expect(res.json()).toEqual({ error: 'busy', retry: true, message: expect.stringContaining('không bị trùng') });
    expect(logs.text()).toContain('"what":"fhir-quota"');
    expect(logs.text()).not.toMatch(/Nguyễn|0912345678/);
  });

  it('lời đọc: 503 `busy` như lời ghi; Medplum không nói lúc mở lại thì chờ 1 giây', async () => {
    const c = makeApp();
    const token = await login(c.app, 'a', 'a-assistant');
    const store = (await c.factory('a')) as FakeStore;
    const real = throttled(0);
    store.listQueue = () => real.listQueue('2026-12-05');
    const res = await c.app.inject({ method: 'GET', url: '/api/queue', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('1');
    expect(res.json()).toMatchObject({ error: 'busy', retry: true });
  });

  // Review PR #31, điểm 2: OperationOutcome bị chặn theo hạn mức (mã `throttled`) mà không mang id `too-many-requests` của
  // Medplum (ví dụ do một lớp khác trả, hay đã qua chuẩn hóa) cũng phải thành `busy`.
  it('lỗi mã `throttled` không mang id của Medplum: vẫn 503 `busy` kèm Retry-After', async () => {
    const c = makeApp();
    const token = await login(c.app, 'a', 'a-assistant');
    const store = (await c.factory('a')) as FakeStore;
    const throttledOnly = async () => {
      throw new OperationOutcomeError({ resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'throttled', details: { text: 'Too Many Requests' } }] });
    };
    const real = new MedplumClinicStore({ search: throttledOnly, searchResources: throttledOnly } as unknown as MedplumClient);
    store.listQueue = () => real.listQueue('2026-12-05');
    const res = await c.app.inject({ method: 'GET', url: '/api/queue', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(503);
    expect(res.headers['retry-after']).toBe('1');
  });

  it('lỗi khác của Medplum vẫn là 500 (chỉ 429 mới thành `busy`)', async () => {
    const c = makeApp();
    const token = await login(c.app, 'a', 'a-assistant');
    const store = (await c.factory('a')) as FakeStore;
    const broken = async () => {
      throw new OperationOutcomeError(serverError(new Error('đĩa đầy')));
    };
    const real = new MedplumClinicStore({ search: broken, searchResources: broken } as unknown as MedplumClient);
    store.listQueue = () => real.listQueue('2026-12-05');
    const res = await c.app.inject({ method: 'GET', url: '/api/queue', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(500);
    expect(res.headers['retry-after']).toBeUndefined();
  });
});
