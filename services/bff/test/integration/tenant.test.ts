// Kiểm thử tích hợp T-TEN trên Medplum thật: cấp phòng khám bằng lệnh `pnpm tenant` (createTenant / setTenantStatus), BFF chế độ
// thật đọc sổ phòng khám và STAFF_FILE sống. Chủ phòng khám mới đăng nhập (mật khẩu + đăng ký MFA), chạy bộ cách ly kiểu M0-4,
// kiểm AccessPolicy của tài khoản máy, chạy lại lệnh tạo, tạm khóa, mở lại. Mỗi lần chạy tạo phòng khám mới, sổ nằm trong thư mục tạm.
import { randomInt, randomUUID } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MedplumClient } from '@medplum/core';
import type { ClientApplication, Patient, ProjectMembership, Resource, ValueSet } from '@medplum/fhirtypes';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MemoryAuditSink } from '../../src/audit.js';
import { buildApp } from '../../src/app.js';
import { identityFromFile, readStaffFile } from '../../src/identity/index.js';
import { generateTotp } from '../../src/identity/totp.js';
import { MedplumTenants } from '../../src/medplum.js';
import { SessionService } from '../../src/session.js';
import { SqliteSessionStore } from '../../src/sessionStore.js';
import { watchTenantsFile, type Tenant, type TenantsFile } from '../../src/tenants.js';
import { ADMIN_LOGIN_MAX_WAIT_MS, BFF_POLICY_NAME, FHIR_QUOTA, MEDPLUM_URL, ensureCatalogProject, tenantClient } from '../../scripts/medplum-admin.js';
import { sharedAdminClient } from './admin.js';
import { createTenant, setTenantStatus } from '../../scripts/tenant.js';

const RUN = Math.random().toString(36).slice(2, 8);
const dir = mkdtempSync(join(tmpdir(), 'pm-tten-'));
const files = { tenantsFile: join(dir, 'tenants.json'), staffFile: join(dir, 'staff.json') };
const phone = () => `09${randomInt(0, 1e8).toString().padStart(8, '0')}`;
const letters = (n: number) => Array.from({ length: n }, () => 'abcdefghjkmnpqrstuvwxyz'[randomInt(23)]).join('');
type Slug = 'moi' | 'khac';
const NAMES: Record<Slug, string> = { moi: `Phòng khám mới ${RUN}`, khac: `Phòng khám khác ${RUN}` };
const OWNER_LOGIN: Record<Slug, string> = { moi: phone(), khac: phone() };

let admin: MedplumClient;
let app: ReturnType<typeof buildApp>;
let sessionStore: SqliteSessionStore;
let live: TenantsFile;
const tenant: Partial<Record<Slug, Tenant>> = {};
const password: Partial<Record<Slug, string>> = {};
const totpSecret: Partial<Record<Slug, string>> = {};
const token: Partial<Record<Slug, string>> = {};

const call = (who: Slug, method: 'GET' | 'POST', url: string, payload?: object) =>
  app.inject({ method, url, headers: { authorization: `Bearer ${token[who]}` }, ...(payload ? { payload } : {}) });
const search = async (who: Slug, q: string) => (await call(who, 'GET', `/api/patients/search?q=${encodeURIComponent(q)}`)).json() as { results: Array<{ id: string }> };

/** Đăng nhập chủ phòng khám: lần đầu phải đăng ký MFA (bắt buộc với owner), các lần sau nhập mã TOTP. */
async function ownerLogin(slug: Slug) {
  const first = await app.inject({ method: 'POST', url: '/api/session', payload: { loginId: OWNER_LOGIN[slug], password: password[slug] } });
  expect(first.statusCode).toBe(200);
  if (first.json().enrollMfa) totpSecret[slug] = first.json().secret as string;
  else expect(first.json().mfaRequired).toBe(true);
  const secret = totpSecret[slug]!;
  return app.inject({
    method: 'POST',
    url: '/api/session/mfa',
    payload: { mfaToken: first.json().mfaToken, code: generateTotp(secret, new Date()), ...(first.json().enrollMfa ? { secret } : {}) },
  });
}

/** Tạo (hoặc dùng lại) tài khoản máy của người bảo trì danh mục trong project danh mục dùng chung: thứ T-CAT sẽ cần để nạp danh mục. */
async function catalogMaintainer(catalogId: string): Promise<ClientApplication> {
  const found = await admin.searchOne('ClientApplication', { name: 'kiem-thu-bao-tri-danh-muc', _project: catalogId });
  return found ?? ((await admin.post(`admin/projects/${catalogId}/client`, { name: 'kiem-thu-bao-tri-danh-muc' })) as ClientApplication);
}

/**
 * Bài cách ly qua danh mục dùng chung: mọi phòng khám đều link tới cùng một project danh mục. Nếu tài khoản máy của một phòng khám
 * đọc được bí mật tài khoản máy của project đó thì lấy được token ghi vào danh mục mà mọi phòng khám khác đọc. Không có AccessPolicy,
 * Medplum 5.2.0 trả về ClientApplication của project được link KÈM `secret` [Đã đo, 05/12/2026].
 */
async function seesCatalogSecret(t: Tenant): Promise<boolean> {
  const catalogClient = await catalogMaintainer(await ensureCatalogProject(admin));
  const medplum = await tenantClient(MEDPLUM_URL, t);
  const seen = await medplum.searchResources('ClientApplication').catch(() => [] as ClientApplication[]);
  return seen.some((c) => c.id === catalogClient.id || Boolean(c.secret));
}

const forbidden = async (p: Promise<unknown>) => {
  const err = await p.then(
    () => undefined,
    (e: unknown) => e
  );
  expect(err, 'phải bị từ chối').toBeInstanceOf(Error);
  expect(String((err as Error).message)).toMatch(/forbidden/i);
};

beforeAll(async () => {
  admin = await sharedAdminClient();
  // Phòng khám thứ nhất tạo khi BFF chưa chạy; phòng khám thứ hai tạo khi BFF đang chạy (bài "phòng khám mới dùng được ngay").
  const created = await createTenant(admin, files, { slug: 'moi', name: NAMES.moi }, { loginId: OWNER_LOGIN.moi, name: 'Chủ phòng khám mới' });
  tenant.moi = created.tenant;
  password.moi = created.ownerPassword;

  live = watchTenantsFile(files.tenantsFile);
  sessionStore = new SqliteSessionStore(':memory:');
  const totpEncKey = 't'.repeat(40);
  app = buildApp({
    mode: 'real',
    tenants: live,
    stores: new MedplumTenants(MEDPLUM_URL, () => live.tenants).store,
    audit: new MemoryAuditSink(),
    sessions: new SessionService('A'.repeat(40), 15, 'R'.repeat(40), sessionStore),
    identity: identityFromFile(files.staffFile, totpEncKey),
    sessionStore,
    logLevel: 'silent',
  });
}, 120_000 + ADMIN_LOGIN_MAX_WAIT_MS);
afterAll(async () => {
  await app?.close();
  sessionStore?.close();
});

describe('tạo phòng khám bằng một lệnh', () => {
  it('tạo phòng khám thứ hai trong lúc BFF đang chạy; chủ của cả hai đăng nhập được mà không khởi động lại BFF', async () => {
    const created = await createTenant(admin, files, { slug: 'khac', name: NAMES.khac }, { loginId: OWNER_LOGIN.khac });
    expect(created.created).toBe(true);
    tenant.khac = created.tenant;
    password.khac = created.ownerPassword;
    for (const slug of ['moi', 'khac'] as const) {
      expect(password[slug], `mật khẩu ban đầu của ${slug}`).toBeTruthy();
      const res = await ownerLogin(slug);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ user: { role: 'owner' }, tenant: { slug, name: NAMES[slug] } });
      token[slug] = res.json().token as string;
    }
  });

  it('Project có link tới danh mục dùng chung và hạn mức FHIR đặt riêng', async () => {
    const catalogId = await ensureCatalogProject(admin);
    const project = await admin.readResource('Project', tenant.moi!.projectId);
    expect(project.link?.map((l) => l.project.reference)).toContain(`Project/${catalogId}`);
    const setting = Object.fromEntries((project.systemSetting ?? []).map((s) => [s.name, s.valueInteger]));
    expect(setting).toMatchObject({ userFhirQuota: FHIR_QUOTA, totalFhirQuota: FHIR_QUOTA });
  });

  it('chạy lại không tạo trùng: cùng Project, cùng tài khoản máy, một AccessPolicy, một chủ phòng khám, mật khẩu không đổi', async () => {
    const again = await createTenant(admin, files, { slug: 'moi', name: NAMES.moi }, { loginId: OWNER_LOGIN.moi });
    expect(again.created).toBe(false);
    expect(again.ownerPassword).toBeUndefined();
    expect(again.tenant).toMatchObject({ projectId: tenant.moi!.projectId, clientId: tenant.moi!.clientId, secret: tenant.moi!.secret, status: 'active' });
    expect(live.tenants.filter((t) => t.slug === 'moi')).toHaveLength(1);
    expect((await admin.searchResources('AccessPolicy', { _project: tenant.moi!.projectId })).map((p) => p.name)).toEqual([BFF_POLICY_NAME]);
    expect(await admin.searchResources('ClientApplication', { _project: tenant.moi!.projectId })).toHaveLength(1);
    expect((readStaffFile(files.staffFile) ?? []).filter((s) => s.tenants.includes('moi'))).toHaveLength(1);
    // Mật khẩu cũ vẫn dùng được.
    expect((await ownerLogin('moi')).statusCode).toBe(200);
  });
});

describe('cách ly phòng khám vừa tạo (bộ M0-4)', () => {
  it('qua BFF: phòng khám khác không tìm, không đọc được bệnh nhân của phòng khám mới', async () => {
    const family = `Zq${letters(5)}`;
    const phoneNo = phone();
    const created = await call('moi', 'POST', '/api/patients', { clientUuid: randomUUID(), fullName: `${family} Minh Quân`, phone: phoneNo });
    expect(created.statusCode).toBe(201);
    const id = created.json().patient.id as string;
    expect((await search('moi', family)).results.map((r) => r.id)).toContain(id);
    for (const q of [family, phoneNo, phoneNo.slice(-4)]) expect((await search('khac', q)).results.map((r) => r.id)).not.toContain(id);
    expect((await call('khac', 'GET', `/api/patients/${id}`)).statusCode).toBe(404);
  });

  it('qua BFF: cùng clientUuid ở hai phòng khám cho hai bệnh nhân khác nhau', async () => {
    const uuid = randomUUID();
    const a = await call('moi', 'POST', '/api/patients', { clientUuid: uuid, fullName: `Zq${letters(5)} Văn A` });
    const b = await call('khac', 'POST', '/api/patients', { clientUuid: uuid, fullName: `Zq${letters(5)} Văn B` });
    expect([a.statusCode, b.statusCode]).toEqual([201, 201]);
    expect(a.json().patient.id).not.toBe(b.json().patient.id);
  });

  it('tài khoản máy: không đọc, không tìm, không sửa được bệnh nhân của phòng khám khác', async () => {
    const other = await (await tenantClient(MEDPLUM_URL, tenant.khac!)).createResource<Patient>({ resourceType: 'Patient', name: [{ family: `Zq${letters(5)}` }] });
    const mine = await tenantClient(MEDPLUM_URL, tenant.moi!);
    await expect(mine.readResource('Patient', other.id!)).rejects.toThrow();
    expect(await mine.searchResources('Patient', { _id: other.id! })).toHaveLength(0);
    await expect(mine.updateResource<Patient>({ ...other, gender: 'female' })).rejects.toThrow();
    expect((await admin.readResource('Patient', other.id!)).gender).toBeUndefined();
  });
});

// Kiểm trên `khac`: phòng khám chỉ tạo một lần, chưa từng chạy lại lệnh tạo, nên AccessPolicy ở đây là của lần tạo đầu
// (lần chạy lại của `moi` tự gắn lại AccessPolicy và sẽ che lỗi của lần tạo đầu).
describe('AccessPolicy của tài khoản máy', () => {
  it('không lấy được bí mật tài khoản máy, kể cả của project danh mục dùng chung', async () => {
    expect(await seesCatalogSecret(tenant.khac!)).toBe(false);
  });

  it('không tạo được Subscription đẩy dữ liệu ra địa chỉ ngoài, Bot, AccessPolicy', async () => {
    const mine = await tenantClient(MEDPLUM_URL, tenant.khac!);
    const attempts: Resource[] = [
      { resourceType: 'Subscription', status: 'active', reason: 'x', criteria: 'Patient', channel: { type: 'rest-hook', endpoint: 'http://example.invalid/hook' } },
      { resourceType: 'Bot', name: 'x' },
      { resourceType: 'AccessPolicy', name: 'x', resource: [{ resourceType: '*' }] },
    ];
    for (const r of attempts) await forbidden(mine.createResource(r));
  });

  it('đọc được danh mục dùng chung qua Project.link, không sửa được', async () => {
    const catalogId = await ensureCatalogProject(admin);
    const url = 'urn:phongmach:kiem-thu:danh-muc';
    if (!(await admin.searchOne('ValueSet', { url, _project: catalogId }))) {
      await admin.createResource<ValueSet>({ resourceType: 'ValueSet', status: 'active', url, meta: { project: catalogId } });
    }
    const mine = await tenantClient(MEDPLUM_URL, tenant.khac!);
    const shared = await mine.searchResources('ValueSet', { url });
    expect(shared.length).toBeGreaterThan(0);
    await forbidden(mine.updateResource<ValueSet>({ ...shared[0]!, name: 'sua' }));
  });

  it('đột biến: gỡ AccessPolicy khỏi tài khoản máy thì bài cách ly ĐỎ; chạy lại lệnh tạo thì gắn lại và XANH', async () => {
    const membership = (await admin.searchOne('ProjectMembership', { profile: `ClientApplication/${tenant.moi!.clientId}` }))!;
    const { accessPolicy: _removed, ...withoutPolicy } = membership;
    await admin.updateResource<ProjectMembership>(withoutPolicy);
    expect(await seesCatalogSecret(tenant.moi!)).toBe(true);

    await createTenant(admin, files, { slug: 'moi', name: NAMES.moi }, { loginId: OWNER_LOGIN.moi });
    expect(await seesCatalogSecret(tenant.moi!)).toBe(false);
  });
});

describe('tạm khóa và mở lại', () => {
  it('tạm khóa: phiên đang mở bị từ chối, đăng nhập lại bị từ chối; phòng khám khác vẫn chạy', async () => {
    expect(setTenantStatus(files, 'moi', 'suspended')).toBe(true);
    for (const url of ['/api/patients/search?q=zq', '/api/queue', '/api/audit']) {
      const res = await call('moi', 'GET', url);
      expect(res.statusCode, url).toBe(403);
      expect(res.json().error).toBe('tenant-suspended');
    }
    const relogin = await ownerLogin('moi');
    expect(relogin.statusCode).toBe(403);
    expect(relogin.json().error).toBe('tenant-suspended');
    expect((await call('khac', 'GET', '/api/queue')).statusCode).toBe(200);
  });

  it('mở lại: phiên cũ dùng tiếp, đăng nhập lại được', async () => {
    expect(setTenantStatus(files, 'moi', 'active')).toBe(true);
    expect((await call('moi', 'GET', '/api/queue')).statusCode).toBe(200);
    expect((await ownerLogin('moi')).statusCode).toBe(200);
  });
});
