// adminClient(): Medplum giới hạn đăng nhập siêu quản trị 5 lần/phút theo IP; gặp 429 thì chờ rồi thử lại, có giới hạn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ADMIN_LOGIN_ATTEMPTS,
  ADMIN_LOGIN_JITTER_MS,
  ADMIN_LOGIN_MAX_WAIT_MS,
  ADMIN_LOGIN_RETRY_CAP_MS,
  ADMIN_LOGIN_RETRY_MS,
  adminClient,
  loginRetryDelay,
} from '../../scripts/medplum-admin.js';

const BASE = 'http://medplum.test';
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const TOO_MANY = () => json(429, { resourceType: 'OperationOutcome', issue: [{ severity: 'error', code: 'throttled' }] });

/** fetch giả: /auth/login trả lần lượt các phản hồi trong `logins`, /oauth2/token luôn trả token. */
function fakeFetch(logins: Array<() => Response>) {
  const calls: string[] = [];
  const fetch = vi.fn(async (url: string | URL | Request) => {
    const path = new URL(String(url)).pathname;
    calls.push(path);
    if (path === '/auth/login') return (logins.shift() ?? TOO_MANY)();
    if (path === '/oauth2/token') return json(200, { access_token: 'tok' });
    return json(404, {});
  });
  vi.stubGlobal('fetch', fetch);
  return calls;
}

beforeEach(() => {
  vi.stubEnv('MEDPLUM_ADMIN_EMAIL', 'admin@test.invalid');
  vi.stubEnv('MEDPLUM_ADMIN_PASSWORD', 'p');
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('adminClient: hạn mức đăng nhập của Medplum', () => {
  it('429 một lần, không có Retry-After: chờ 61 giây (+ độ lệch ngẫu nhiên) rồi đăng nhập lại, lấy được token', async () => {
    const calls = fakeFetch([TOO_MANY, () => json(200, { code: 'c' })]);
    const wait = vi.fn(async () => {});
    const medplum = await adminClient(BASE, wait, () => 0);
    expect(medplum.getAccessToken()).toBe('tok');
    expect(wait.mock.calls).toEqual([[ADMIN_LOGIN_RETRY_MS]]);
    expect(ADMIN_LOGIN_RETRY_MS).toBeGreaterThan(60_000);
    expect(calls).toEqual(['/auth/login', '/auth/login', '/oauth2/token']);
  });

  // Finding 13: theo Retry-After của máy chủ và có độ lệch ngẫu nhiên để các tiến trình không tỉnh dậy cùng lúc.
  it('429 có Retry-After: 20 → chờ 21 giây + độ lệch', async () => {
    const limited = () => new Response('{}', { status: 429, headers: { 'retry-after': '20' } });
    fakeFetch([limited, () => json(200, { code: 'c' })]);
    const wait = vi.fn(async () => {});
    await adminClient(BASE, wait, () => 0.5);
    expect(wait.mock.calls).toEqual([[21_000 + ADMIN_LOGIN_JITTER_MS / 2]]);
  });

  it('loginRetryDelay: giây hoặc ngày HTTP; giá trị lạ/quá lớn bị chặn ở trần; độ lệch trong [0, JITTER)', () => {
    expect(loginRetryDelay(null, () => 0)).toBe(ADMIN_LOGIN_RETRY_MS);
    expect(loginRetryDelay('5', () => 0)).toBe(6_000);
    expect(loginRetryDelay(new Date(10_000).toUTCString(), () => 0, 0)).toBe(11_000);
    expect(loginRetryDelay('99999', () => 0)).toBe(ADMIN_LOGIN_RETRY_CAP_MS);
    expect(loginRetryDelay('abc', () => 0)).toBe(ADMIN_LOGIN_RETRY_MS);
    const jittered = loginRetryDelay(null, () => 0.999);
    expect(jittered).toBeGreaterThanOrEqual(ADMIN_LOGIN_RETRY_MS);
    expect(jittered).toBeLessThan(ADMIN_LOGIN_RETRY_MS + ADMIN_LOGIN_JITTER_MS);
    expect(ADMIN_LOGIN_MAX_WAIT_MS).toBe((ADMIN_LOGIN_ATTEMPTS - 1) * (ADMIN_LOGIN_RETRY_CAP_MS + ADMIN_LOGIN_JITTER_MS));
  });

  // Finding 14: hết lượt thử vì 429 thì báo đúng nguyên nhân (giới hạn tần suất), không bảo kiểm tra stack/mật khẩu.
  it('429 mãi: dừng sau đúng 3 lần gửi (2 lần chờ, không chờ sau lần cuối), báo giới hạn tần suất kèm số lần và tổng thời gian chờ', async () => {
    const calls = fakeFetch([]);
    const wait = vi.fn(async () => {});
    const err = await adminClient(BASE, wait, () => 0).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    const message = (err as Error).message;
    expect(message).toMatch(/HTTP 429/);
    expect(message).toMatch(/giới hạn tần suất/);
    expect(message).toContain(`đã gửi ${ADMIN_LOGIN_ATTEMPTS} lần`);
    expect(message).toContain(`chờ tổng ${(2 * ADMIN_LOGIN_RETRY_MS) / 1000} giây`);
    expect(message).not.toMatch(/Stack Medplum đã chạy chưa|không khớp/);
    expect(ADMIN_LOGIN_ATTEMPTS).toBe(3);
    expect(calls).toEqual(['/auth/login', '/auth/login', '/auth/login']);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it('sai mật khẩu (400) không thử lại, không chờ', async () => {
    const calls = fakeFetch([() => json(400, { resourceType: 'OperationOutcome' })]);
    const wait = vi.fn(async () => {});
    await expect(adminClient(BASE, wait)).rejects.toThrow(/HTTP 400/);
    expect(calls).toEqual(['/auth/login']);
    expect(wait).not.toHaveBeenCalled();
  });
});
