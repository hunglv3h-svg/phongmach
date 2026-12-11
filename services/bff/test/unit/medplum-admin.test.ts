// adminClient(): Medplum giới hạn đăng nhập siêu quản trị 5 lần/phút theo IP; gặp 429 thì chờ rồi thử lại, có giới hạn.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ADMIN_LOGIN_ATTEMPTS, ADMIN_LOGIN_RETRY_MS, adminClient } from '../../scripts/medplum-admin.js';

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
  it('429 một lần: chờ 61 giây rồi đăng nhập lại, lấy được token', async () => {
    const calls = fakeFetch([TOO_MANY, () => json(200, { code: 'c' })]);
    const wait = vi.fn(async () => {});
    const medplum = await adminClient(BASE, wait);
    expect(medplum.getAccessToken()).toBe('tok');
    expect(wait.mock.calls).toEqual([[ADMIN_LOGIN_RETRY_MS]]);
    expect(ADMIN_LOGIN_RETRY_MS).toBeGreaterThan(60_000);
    expect(calls).toEqual(['/auth/login', '/auth/login', '/oauth2/token']);
  });

  it('429 mãi: dừng sau đúng 3 lần gửi (2 lần chờ, không chờ sau lần cuối), báo HTTP 429', async () => {
    const calls = fakeFetch([]);
    const wait = vi.fn(async () => {});
    await expect(adminClient(BASE, wait)).rejects.toThrow(/HTTP 429/);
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
