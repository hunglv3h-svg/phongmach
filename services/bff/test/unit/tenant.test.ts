// T-TEN: tạm khóa / mở lại phòng khám, sổ phòng khám đọc lại khi tệp đổi, STAFF_FILE ghi gộp từng hồ sơ.
import { mkdtempSync, readFileSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { hashPassword } from '../../src/identity/crypto.js';
import { identityFromFile, readStaffFile, upsertStaffFile, type StaffRecord } from '../../src/identity/index.js';
import { parseTenantsFile, watchTenantsFile, writeFileAtomic, type TenantsFile } from '../../src/tenants.js';
import { deleteTenant, saveTenant, setTenantStatus } from '../../scripts/tenant.js';
import { login, makeApp, tenantsFile } from './helpers.js';
import { makeReal, realTenants, refreshCookie } from './real-helpers.js';

const UUID = '3f2b8d1e-6c4a-4f0e-9a57-2d1c8b7e5a10';
const PASS = 'm@tKhauRatManh123';
const copy = (f: TenantsFile): TenantsFile => parseTenantsFile(structuredClone(f));
const setStatus = (f: TenantsFile, slug: string, status: 'active' | 'suspended') => {
  f.tenants.find((t) => t.slug === slug)!.status = status;
};
const tmp = () => mkdtempSync(join(tmpdir(), 'pm-tenant-'));
/** Đẩy mtime tệp về sau để lần đọc kế tiếp chắc chắn thấy tệp đã đổi (độ phân giải mtime khác nhau giữa các hệ tệp). */
const touchLater = (path: string, n: number) => utimesSync(path, new Date(), new Date(Date.now() + n * 1000));

describe('tạm khóa phòng khám, chế độ demo', () => {
  it('phiên đang mở bị từ chối ở mọi route và không chạm kho; phòng khám khác vẫn chạy; mở lại thì phiên cũ dùng tiếp', async () => {
    const tenants = copy(tenantsFile);
    const { app, requested } = makeApp({ tenants });
    const tokenA = await login(app, 'a', 'a-owner');
    const tokenB = await login(app, 'b', 'b-owner');
    const call = (token: string, method: 'GET' | 'POST', url: string, payload?: object) =>
      app.inject({ method, url, headers: { authorization: `Bearer ${token}` }, ...(payload ? { payload } : {}) });
    expect((await call(tokenA, 'GET', '/api/patients/search?q=an')).statusCode).toBe(200);

    setStatus(tenants, 'a', 'suspended');
    requested.length = 0;
    const routes: Array<['GET' | 'POST', string, object?]> = [
      ['GET', '/api/patients/search?q=an'],
      ['GET', `/api/patients/${UUID}`],
      ['POST', '/api/patients', { clientUuid: UUID, fullName: 'Nguyễn Văn An' }],
      ['GET', '/api/queue'],
      ['GET', '/api/display'],
      ['GET', '/api/audit'],
      ['GET', '/api/prescriptions/pending'],
    ];
    for (const [method, url, payload] of routes) {
      const res = await call(tokenA, method, url, payload);
      expect(res.statusCode, `${method} ${url}`).toBe(403);
      expect(res.json().error).toBe('tenant-suspended');
    }
    expect(requested).toEqual([]);
    const relogin = await app.inject({ method: 'POST', url: '/api/session', payload: { tenant: 'a', userId: 'a-owner' } });
    expect(relogin.statusCode).toBe(403);
    expect((await call(tokenB, 'GET', '/api/patients/search?q=an')).statusCode).toBe(200);

    setStatus(tenants, 'a', 'active');
    expect((await call(tokenA, 'GET', '/api/patients/search?q=an')).statusCode).toBe(200);
  });

  it('phòng khám không còn trong sổ cũng bị từ chối', async () => {
    const tenants = copy(tenantsFile);
    const { app } = makeApp({ tenants });
    const token = await login(app, 'b', 'b-owner');
    tenants.tenants.splice(tenants.tenants.findIndex((t) => t.slug === 'b'), 1);
    const res = await app.inject({ method: 'GET', url: '/api/queue', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode).toBe(403);
  });
});

describe('tạm khóa phòng khám, chế độ thật', () => {
  const staff = [
    { userId: 'ass', loginId: '0900000001', name: 'Phụ tá', role: 'assistant' as const, tenants: ['a'], password: PASS },
    { userId: 'multi', loginId: '0900000004', name: 'Phụ tá hai nơi', role: 'assistant' as const, tenants: ['a', 'b'], password: PASS },
  ];
  const loginAs = (app: Awaited<ReturnType<typeof makeReal>>['app'], loginId: string) =>
    app.inject({ method: 'POST', url: '/api/session', payload: { loginId, password: PASS } });

  it('đăng nhập vào phòng khám bị khóa → 403; người làm hai nơi chỉ còn nơi đang mở', async () => {
    const tenants = copy(realTenants);
    const { app } = await makeReal({ staff, tenants });
    setStatus(tenants, 'a', 'suspended');
    const one = await loginAs(app, '0900000001');
    expect(one.statusCode).toBe(403);
    expect(one.json().error).toBe('tenant-suspended');
    const multi = await loginAs(app, '0900000004');
    expect(multi.statusCode).toBe(200);
    expect(multi.json().tenant.slug).toBe('b');
    expect(multi.json().chooseTenant).toBeUndefined();
  });

  it('chọn phòng khám vừa bị khóa sau khi đã có pre-tenant token → 403', async () => {
    const tenants = copy(realTenants);
    const { app } = await makeReal({ staff, tenants });
    const pre = (await loginAs(app, '0900000004')).json().pretenantToken as string;
    setStatus(tenants, 'a', 'suspended');
    const res = await app.inject({ method: 'POST', url: '/api/session/select-tenant', payload: { pretenantToken: pre, tenant: 'a' } });
    expect(res.statusCode).toBe(403);
    expect(res.json().error).toBe('tenant-suspended');
  });

  it('refresh khi bị khóa → 403 nhưng giữ phiên; mở lại thì refresh và access cũ dùng tiếp', async () => {
    const tenants = copy(realTenants);
    const { app } = await makeReal({ staff, tenants });
    const first = await loginAs(app, '0900000001');
    const token = first.json().token as string;
    setStatus(tenants, 'a', 'suspended');
    const queue = () => app.inject({ method: 'GET', url: '/api/queue', headers: { authorization: `Bearer ${token}` } });
    expect((await queue()).statusCode).toBe(403);
    const r1 = await app.inject({ method: 'POST', url: '/api/session/refresh', cookies: { pm_refresh: refreshCookie(first)! } });
    expect(r1.statusCode).toBe(403);
    expect(r1.json().token).toBeUndefined();

    setStatus(tenants, 'a', 'active');
    expect((await queue()).statusCode).toBe(200);
    const r2 = await app.inject({ method: 'POST', url: '/api/session/refresh', cookies: { pm_refresh: refreshCookie(r1)! } });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().token).toBeTruthy();
  });
});

describe('sổ phòng khám đọc lại khi tệp đổi', () => {
  it('thấy phòng khám mới và trạng thái mới; tệp hỏng thì giữ bản cũ', () => {
    const path = join(tmp(), 'tenants.json');
    const base = { tenants: [{ slug: 'a', name: 'A', projectId: 'pa', clientId: 'ca', secret: 'sa' }], users: [] };
    writeFileSync(path, JSON.stringify(base));
    const live = watchTenantsFile(path);
    expect(live.tenants.map((t) => [t.slug, t.status])).toEqual([['a', 'active']]);

    writeFileSync(path, JSON.stringify({ ...base, tenants: [{ ...base.tenants[0], status: 'suspended' }, { slug: 'b', name: 'B', projectId: 'pb', clientId: 'cb', secret: 'sb' }] }));
    touchLater(path, 1);
    expect(live.tenants.map((t) => [t.slug, t.status])).toEqual([['a', 'suspended'], ['b', 'active']]);

    writeFileSync(path, '{"tenants": [');
    touchLater(path, 2);
    expect(live.tenants.map((t) => t.slug)).toEqual(['a', 'b']);
  });

  it('hai lần ghi rơi vào cùng một nhịp mtime và cùng cỡ tệp vẫn được thấy (ghi nguyên tử đổi inode)', () => {
    const path = join(tmp(), 'tenants.json');
    const entry = (status: string) => JSON.stringify({ tenants: [{ slug: 'a', name: 'A', projectId: 'pa', clientId: 'ca', secret: 'sa', status }] });
    writeFileAtomic(path, entry('active'));
    const live = watchTenantsFile(path);
    const { atime, mtime } = statSync(path);
    // Lần ghi thứ hai và thứ ba đặt cùng mtime và cùng cỡ tệp (đổi tên A → B), chỉ khác nội dung và inode.
    writeFileAtomic(path, entry('suspended'));
    utimesSync(path, atime, mtime);
    expect(live.tenants[0]!.status).toBe('suspended');
    writeFileAtomic(path, JSON.stringify({ tenants: [{ slug: 'a', name: 'B', projectId: 'pa', clientId: 'ca', secret: 'sa', status: 'suspended' }] }));
    utimesSync(path, atime, mtime);
    expect(live.tenants[0]!.name).toBe('B');
  });

  it('lệnh create ghi sổ không xóa thay đổi lệnh khác vừa làm (suspend chạy trong lúc create chờ Medplum)', () => {
    const path = join(tmp(), 'tenants.json');
    const t = (slug: string) => ({ slug, name: slug, projectId: `p${slug}`, clientId: `c${slug}`, secret: `s${slug}`, status: 'active' as const });
    writeFileSync(path, JSON.stringify({ tenants: [t('a'), t('b')] }));
    // create b đọc sổ, chờ Medplum; trong lúc đó có người suspend a và suspend b.
    setTenantStatus({ tenantsFile: path }, 'a', 'suspended');
    setTenantStatus({ tenantsFile: path }, 'b', 'suspended');
    const saved = saveTenant(path, { ...t('b'), name: 'B mới' }, { id: 'b-owner', name: 'Chủ B', role: 'owner', tenant: 'b' });
    expect(saved.status).toBe('suspended');
    const file = JSON.parse(readFileSync(path, 'utf8')) as TenantsFile;
    expect(file.tenants.map((x) => [x.slug, x.status, x.name])).toEqual([['a', 'suspended', 'a'], ['b', 'suspended', 'B mới']]);
    expect(file.users.map((u) => u.id)).toEqual(['b-owner']);
    saveTenant(path, t('b'), { id: 'b-owner', name: 'Chủ B', role: 'owner', tenant: 'b' });
    expect((JSON.parse(readFileSync(path, 'utf8')) as TenantsFile).users).toHaveLength(1);
  });

  it('pnpm tenant suspend / reopen chỉ sửa trạng thái trong sổ; delete chưa làm (T-OFFB)', () => {
    const path = join(tmp(), 'tenants.json');
    writeFileSync(path, JSON.stringify({ tenants: [{ slug: 'a', name: 'A', projectId: 'pa', clientId: 'ca', secret: 'sa' }] }));
    expect(setTenantStatus({ tenantsFile: path }, 'a', 'suspended')).toBe(true);
    expect(setTenantStatus({ tenantsFile: path }, 'a', 'suspended')).toBe(false);
    expect(JSON.parse(readFileSync(path, 'utf8')).tenants[0]).toMatchObject({ slug: 'a', secret: 'sa', status: 'suspended' });
    expect(setTenantStatus({ tenantsFile: path }, 'a', 'active')).toBe(true);
    expect(() => setTenantStatus({ tenantsFile: path }, 'zzz', 'active')).toThrow(/Không có phòng khám/);
    expect(() => deleteTenant({ tenantsFile: path }, 'a')).toThrow(/T-OFFB/);
  });
});

describe('STAFF_FILE ghi gộp từng hồ sơ', () => {
  const record = async (userId: string, loginId: string): Promise<StaffRecord> => ({
    userId,
    loginId,
    name: userId,
    role: 'owner',
    tenants: ['a'],
    passwordHash: await hashPassword(PASS),
    recoveryHashes: [],
    trustedDeviceEpoch: 0,
  });

  it('BFF đang chạy thấy chủ phòng khám do lệnh khác thêm, và lần ghi của BFF không xóa hồ sơ đó', async () => {
    const path = join(tmp(), 'staff.json');
    upsertStaffFile(path, await record('cu', '0900000100'));
    const identity = identityFromFile(path, 'k'.repeat(40));
    expect(identity.list().map((s) => s.userId)).toEqual(['cu']);

    // `pnpm tenant create` ghi thêm chủ phòng khám mới trong lúc BFF chạy.
    upsertStaffFile(path, await record('moi-owner', '0900000101'));
    touchLater(path, 1);
    expect((await identity.authenticate('0900000101', PASS, new Date())).kind).toBe('ok');

    // BFF ghi một hồ sơ của nó: hồ sơ do lệnh kia thêm vẫn còn trong tệp.
    await identity.createStaff({ userId: 'bs', loginId: '0900000102', name: 'BS', role: 'doctor', tenants: ['a'], password: PASS });
    expect((readStaffFile(path) ?? []).map((s) => s.userId).sort()).toEqual(['bs', 'cu', 'moi-owner']);
  });

  it('tệp có mà đọc không được (hỏng, đang ghi dở): không ghi đè cả danh sách bằng một hồ sơ', async () => {
    const path = join(tmp(), 'staff.json');
    writeFileSync(path, '{"staff": [');
    expect(() => upsertStaffFile(path, { userId: 'x', loginId: '0900000200', name: 'x', role: 'owner', tenants: ['a'], passwordHash: 'h', recoveryHashes: [], trustedDeviceEpoch: 0 })).toThrow(/không ghi/);
    expect(readFileSync(path, 'utf8')).toBe('{"staff": [');
  });
});
