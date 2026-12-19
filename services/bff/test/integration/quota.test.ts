// T-QUOTA-2 trên Medplum thật: tài khoản nhập liệu dựng bằng `pnpm tenant import-account`, hạn mức máy chủ ĐANG ÁP DỤNG (header
// RateLimit, không chỉ giá trị đã ghi) đúng mức đặt, và nhập liệu cạn hạn mức không làm BFF của phòng khám bị chặn.
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MedplumClient } from '@medplum/core';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Tenant } from '../../src/tenants.js';
import { ADMIN_LOGIN_MAX_WAIT_MS, FHIR_QUOTA, IMPORT_ACCOUNT_NAME, IMPORT_FHIR_QUOTA, MEDPLUM_URL, createTenantProject, provisionImportAccount, provisionTenant, tenantClient } from '../../scripts/medplum-admin.js';
import { createImportAccount, saveTenant } from '../../scripts/tenant.js';
import { sharedAdminClient } from './admin.js';

const RUN = Math.random().toString(36).slice(2, 8);
const dir = mkdtempSync(join(tmpdir(), 'pm-quota-'));
const files = { tenantsFile: join(dir, 'tenants.json') };
const importFile = join(dir, 'data', 'import-accounts.json');
let admin: MedplumClient;

/** Một lần tìm (20 điểm) bằng tài khoản `account`; trả mã HTTP và số điểm còn lại máy chủ báo (trần thấp hơn trong hai trần). */
async function searchOnce(account: { clientId: string; secret: string }): Promise<{ status: number; remaining: number }> {
  const token = (await tenantClient(MEDPLUM_URL, account)).getAccessToken()!;
  return searchWith(token);
}
async function searchWith(token: string) {
  const res = await fetch(`${MEDPLUM_URL}/fhir/R4/Patient?_count=1`, { headers: { authorization: `Bearer ${token}` } });
  await res.text();
  return { status: res.status, remaining: Number(/"fhirInteractions";r=(-?\d+)/.exec(res.headers.get('ratelimit') ?? '')?.[1]) };
}

beforeAll(async () => {
  admin = await sharedAdminClient();
}, 120_000 + ADMIN_LOGIN_MAX_WAIT_MS);

describe('tài khoản nhập liệu hạn mức cao (T-QUOTA-2)', () => {
  let tenant: Tenant;

  it('hạn mức máy chủ áp dụng đúng mức đặt: nhập liệu IMPORT_FHIR_QUOTA, BFF vẫn FHIR_QUOTA', async () => {
    tenant = await createTenantProject(admin, `quota-${RUN}`, `Phòng khám hạn mức ${RUN}`);
    saveTenant(files.tenantsFile, tenant);
    const account = await createImportAccount(admin, files, importFile, tenant.slug);
    expect(account.clientId).not.toBe(tenant.clientId);
    expect(await searchOnce(account)).toEqual({ status: 200, remaining: IMPORT_FHIR_QUOTA - 20 });
    expect(await searchOnce(tenant)).toEqual({ status: 200, remaining: FHIR_QUOTA - 20 });
  });

  it('dựng lại được: mất tệp thì chạy lại lệnh lấy đúng tài khoản cũ, không tạo trùng; sổ của BFF không có tài khoản này', async () => {
    const before = JSON.parse(readFileSync(importFile, 'utf8'))[tenant.slug];
    rmSync(importFile);
    expect(await createImportAccount(admin, files, importFile, tenant.slug)).toEqual(before);
    expect(JSON.parse(readFileSync(importFile, 'utf8'))).toEqual({ [tenant.slug]: before });
    expect(await admin.searchResources('ClientApplication', { name: IMPORT_ACCOUNT_NAME, _project: tenant.projectId })).toHaveLength(1);
    expect(await admin.searchResources('UserConfiguration', { name: IMPORT_ACCOUNT_NAME, _project: tenant.projectId })).toHaveLength(1);
    expect(readFileSync(files.tenantsFile, 'utf8')).not.toContain(before.clientId);
  });

  it('chạy lại lệnh cấp phòng khám giữ trần tổng đã cộng phần nhập liệu', async () => {
    await provisionTenant(admin, { slug: tenant.slug, name: tenant.name }, tenant);
    const project = await admin.readResource('Project', tenant.projectId);
    const setting = Object.fromEntries((project.systemSetting ?? []).map((s) => [s.name, s.valueInteger]));
    expect(setting).toMatchObject({ userFhirQuota: FHIR_QUOTA, totalFhirQuota: FHIR_QUOTA + IMPORT_FHIR_QUOTA });
  });

  it('cùng AccessPolicy với BFF: không đọc được tài khoản máy nào, không thấy bệnh nhân phòng khám khác', async () => {
    const other = await createTenantProject(admin, `quota-k-${RUN}`, `Phòng khám hạn mức khác ${RUN}`);
    const patient = await (await tenantClient(MEDPLUM_URL, other)).createResource({ resourceType: 'Patient', name: [{ family: `Zq${RUN}` }] });
    const account = JSON.parse(readFileSync(importFile, 'utf8'))[tenant.slug];
    const importer = await tenantClient(MEDPLUM_URL, account);
    await expect(importer.searchResources('ClientApplication')).rejects.toThrow(/forbidden/i);
    await expect(importer.readResource('Patient', patient.id!)).rejects.toThrow();
  });

  it('nhập liệu cạn hạn mức của nó thì nhận 429, BFF của phòng khám vẫn còn nguyên phần mình', async () => {
    const small = await createTenantProject(admin, `quota-n-${RUN}`, `Phòng khám hạn mức nhỏ ${RUN}`, 1000);
    const token = (await tenantClient(MEDPLUM_URL, await provisionImportAccount(admin, small, 600))).getAccessToken()!;
    const statuses: number[] = [];
    for (let i = 0; i < 31; i++) statuses.push((await searchWith(token)).status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(30); // 600 điểm / 20 điểm mỗi lần tìm
    expect(statuses.at(-1)).toBe(429);
    expect(await searchOnce(small)).toEqual({ status: 200, remaining: 980 });
  });
});
