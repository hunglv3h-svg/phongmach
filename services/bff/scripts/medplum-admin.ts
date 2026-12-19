// Việc cần quyền siêu quản trị Medplum: cấp phòng khám (`pnpm tenant create`, T-TEN), seed và kiểm thử tích hợp.
// KHÔNG dùng trong BFF khi chạy: BFF chỉ cầm tài khoản máy của từng phòng khám. Medplum chỉ cho siêu quản trị tạo Project,
// nên riêng bước tạo phòng khám cần quyền này; tạm khóa / mở lại chỉ sửa sổ phòng khám, không gọi Medplum.
import { randomBytes } from 'node:crypto';
import { MedplumClient } from '@medplum/core';
import type { AccessPolicy, AccessPolicyResource, ClientApplication, Project, ProjectMembership, ProjectSetting } from '@medplum/fhirtypes';
import { adminCredentials } from '../../../infra/medplum/admin-credentials.mjs';
import type { Tenant } from '../src/tenants.js';

export const MEDPLUM_URL = (process.env['MEDPLUM_URL'] ?? 'http://localhost:8103').replace(/\/$/, '');

/** Số lần gửi /auth/login tối đa khi Medplum trả 429, và thời gian chờ mặc định giữa hai lần (qua hết cửa sổ 1 phút của hạn mức). */
export const ADMIN_LOGIN_ATTEMPTS = 3;
export const ADMIN_LOGIN_RETRY_MS = 61_000;
/** Trần thời gian chờ theo `Retry-After` của máy chủ (không để một giá trị lạ treo kiểm thử), và độ lệch ngẫu nhiên cộng thêm. */
export const ADMIN_LOGIN_RETRY_CAP_MS = 65_000;
export const ADMIN_LOGIN_JITTER_MS = 5_000;
/** Thời gian adminClient() có thể chờ hạn mức nhiều nhất: beforeAll của kiểm thử tích hợp cộng thêm vào timeout của mình. */
export const ADMIN_LOGIN_MAX_WAIT_MS = (ADMIN_LOGIN_ATTEMPTS - 1) * (ADMIN_LOGIN_RETRY_CAP_MS + ADMIN_LOGIN_JITTER_MS);
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/**
 * Thời gian chờ trước lần đăng nhập kế sau một 429: theo `Retry-After` (số giây hoặc ngày HTTP) nếu có, không thì 61 giây;
 * tối đa ADMIN_LOGIN_RETRY_CAP_MS; cộng độ lệch ngẫu nhiên 0..ADMIN_LOGIN_JITTER_MS để các tiến trình cùng bị chặn không
 * tỉnh dậy cùng lúc rồi lại tranh cùng một cửa sổ 5 lần/phút.
 */
export function loginRetryDelay(retryAfter: string | null, random: () => number = Math.random, nowMs = Date.now()): number {
  let base = ADMIN_LOGIN_RETRY_MS;
  if (retryAfter) {
    const seconds = Number(retryAfter);
    const date = Date.parse(retryAfter);
    if (Number.isFinite(seconds) && seconds >= 0) base = seconds * 1000 + 1000;
    else if (Number.isFinite(date)) base = Math.max(0, date - nowMs) + 1000;
  }
  return Math.min(base, ADMIN_LOGIN_RETRY_CAP_MS) + Math.floor(random() * ADMIN_LOGIN_JITTER_MS);
}

/**
 * Medplum chỉ cho siêu quản trị đăng nhập 5 lần/phút theo IP (infra/medplum/README.md). Kiểm thử tích hợp đăng nhập MỘT lần cho
 * cả bộ (test/integration/global-setup.ts); seed, `pnpm tenant` và e2e gọi hàm này trực tiếp. Gặp 429 thì chờ theo
 * `loginRetryDelay` rồi thử lại, tối đa 3 lần gửi, như secure-admin.mjs và check-security.mjs.
 */
export async function adminClient(baseUrl = MEDPLUM_URL, wait: (ms: number) => Promise<void> = sleep, random: () => number = Math.random): Promise<MedplumClient> {
  // Không có mật khẩu mặc định (T-SEC0): biến môi trường hoặc .env của stack, xem admin-credentials.mjs.
  const { email, password } = adminCredentials(baseUrl);
  const verifier = randomBytes(32).toString('base64url');
  let login: Response;
  let waited = 0;
  for (let attempt = 1; ; attempt++) {
    login = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email, password, scope: 'openid', codeChallenge: verifier, codeChallengeMethod: 'plain' }),
    });
    if (login.status !== 429 || attempt >= ADMIN_LOGIN_ATTEMPTS) break;
    const delay = loginRetryDelay(login.headers.get('retry-after'), random);
    console.log(`  Medplum báo 429 (hạn mức đăng nhập 5 lần/phút theo IP): chờ ${Math.round(delay / 1000)} giây…`);
    await wait(delay);
    waited += delay;
  }
  if (login.status === 429) {
    throw new Error(
      `Đăng nhập siêu quản trị bị Medplum giới hạn tần suất (HTTP 429, hạn mức 5 lần/phút theo IP): đã gửi ${ADMIN_LOGIN_ATTEMPTS} lần, chờ tổng ${Math.round(waited / 1000)} giây. ` +
        'Tiến trình khác trên cùng máy đang đăng nhập (kiểm thử song song, seed, e2e): chờ một phút rồi chạy lại. Đây không phải lỗi sai mật khẩu.'
    );
  }
  const code = ((await login.json()) as { code?: string }).code;
  if (!login.ok || !code) {
    throw new Error(`Đăng nhập siêu quản trị thất bại (HTTP ${login.status}). Stack Medplum đã chạy chưa? Thông tin đăng nhập đọc được không khớp với stack ở ${baseUrl} (xem infra/medplum/admin-credentials.mjs).`);
  }
  const token = await fetch(`${baseUrl}/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'authorization_code', code, code_verifier: verifier }),
  });
  const accessToken = ((await token.json()) as { access_token?: string }).access_token;
  if (!accessToken) throw new Error('Không lấy được token siêu quản trị');
  return adminClientFromToken(accessToken, baseUrl);
}

/** Client siêu quản trị từ một token đã có (kiểm thử tích hợp dùng chung một lần đăng nhập). Không ghi token ra đâu cả. */
export function adminClientFromToken(accessToken: string, baseUrl = MEDPLUM_URL): MedplumClient {
  const medplum = new MedplumClient({ baseUrl, cacheTime: 0 });
  medplum.setAccessToken(accessToken);
  return medplum;
}

/**
 * Loại tài nguyên tài khoản máy của phòng khám được đọc/ghi trong project của mình: đúng những loại BFF dùng.
 * BFF dùng thêm loại mới thì thêm vào đây rồi chạy lại `pnpm tenant create <slug>` cho từng phòng khám để cập nhật AccessPolicy.
 */
export const CLINIC_TYPES = ['Patient', 'Encounter', 'Condition', 'Observation', 'ClinicalImpression', 'MedicationRequest', 'List', 'Task', 'AllergyIntolerance', 'Provenance', 'Practitioner', 'Appointment'] as const;
/** Danh mục dùng chung (A5, qua Project.link): chỉ đọc. */
export const CATALOG_TYPES = ['ValueSet', 'CodeSystem'] as const;
export const BFF_POLICY_NAME = 'phongmach-bff';
/**
 * Hạn mức FHIR (điểm/phút) đặt riêng cho từng phòng khám, cả `userFhirQuota` lẫn `totalFhirQuota` (T-QUOTA). Mặc định của Medplum
 * (50.000/tài khoản) chỉ đủ khoảng 20 lượt khám mỗi phút qua một tài khoản máy, không đủ cho vế "đồng bộ 40 ca ≤ 60 giây" của T6
 * (khoảng 100.000 điểm/phút). 1.000.000 là mức đã chạy xanh 100 chu kỳ T6, 0 lần 429 (kế hoạch mục 5.9).
 */
export const FHIR_QUOTA = 1_000_000;
const QUOTA_SETTINGS = ['userFhirQuota', 'totalFhirQuota'];
const CATALOG_PROJECT = { system: 'urn:phongmach:project', value: 'danh-muc-dung-chung' };

export const bffPolicyResources = (): AccessPolicyResource[] => [
  ...CLINIC_TYPES.map((resourceType) => ({ resourceType })),
  ...CATALOG_TYPES.map((resourceType) => ({ resourceType, readonly: true })),
];

/** Project danh mục dùng chung (A5), một cái cho cả máy chủ. Nội dung danh mục thuộc T-CAT; ở đây chỉ bảo đảm nó tồn tại. */
export async function ensureCatalogProject(admin: MedplumClient): Promise<string> {
  const query = `identifier=${CATALOG_PROJECT.system}|${CATALOG_PROJECT.value}`;
  try {
    const project = await admin.createResourceIfNoneExist<Project>({ resourceType: 'Project', name: 'PHONGMACH: danh mục dùng chung', identifier: [CATALOG_PROJECT] }, query);
    return project.id!;
  } catch (err) {
    // Hai lần cấp chạy cùng lúc: lời tạo có điều kiện thứ hai có thể nhận 409 (F13). Bản kia đã tạo xong thì dùng nó.
    const found = await admin.searchOne('Project', query);
    if (found?.id) return found.id;
    throw err;
  }
}

async function ensurePolicy(admin: MedplumClient, projectId: string): Promise<AccessPolicy> {
  const resource = bffPolicyResources();
  const found = await admin.searchOne('AccessPolicy', { name: BFF_POLICY_NAME, _project: projectId });
  if (!found) return admin.createResource<AccessPolicy>({ resourceType: 'AccessPolicy', name: BFF_POLICY_NAME, meta: { project: projectId }, resource });
  if (JSON.stringify(found.resource) === JSON.stringify(resource)) return found;
  return admin.updateResource<AccessPolicy>({ ...found, resource });
}

export interface TenantSpec {
  slug: string;
  name: string;
  /** Ghi đè FHIR_QUOTA (phòng khám thử của e2e và phiên thử đặt mức riêng). */
  fhirQuota?: number;
}

/**
 * Cấp hoặc cập nhật một phòng khám (T-TEN): Project riêng có `Project.link` tới danh mục dùng chung và hạn mức FHIR riêng;
 * AccessPolicy `phongmach-bff` gắn vào tài khoản máy; tài khoản máy (ClientApplication) cho BFF.
 * Chạy lại được: có `existing` (mục của phòng khám trong sổ) thì sửa Project / AccessPolicy / tài khoản máy cho khớp, không tạo mới.
 * ponytail: tạo mới mà chết trước khi người gọi ghi sổ thì để lại một Project chưa có dữ liệu; chạy lại tạo Project khác. Dọn ở T-OFFB.
 */
export async function provisionTenant(admin: MedplumClient, spec: TenantSpec, existing?: Tenant): Promise<Tenant> {
  const catalogId = await ensureCatalogProject(admin);
  const quota = spec.fhirQuota ?? FHIR_QUOTA;
  const quotaSettings: ProjectSetting[] = QUOTA_SETTINGS.map((name) => ({ name, valueInteger: quota }));
  const catalogLink = { project: { reference: `Project/${catalogId}` } };

  let project: Project;
  if (existing) {
    project = await admin.readResource('Project', existing.projectId);
    const link = project.link?.some((l) => l.project.reference === catalogLink.project.reference) ? project.link : [...(project.link ?? []), catalogLink];
    const systemSetting = [...(project.systemSetting ?? []).filter((s) => !QUOTA_SETTINGS.includes(s.name)), ...quotaSettings];
    if (project.name !== spec.name || link !== project.link || JSON.stringify(systemSetting) !== JSON.stringify(project.systemSetting)) {
      project = await admin.updateResource<Project>({ ...project, name: spec.name, link, systemSetting });
    }
  } else {
    project = await admin.createResource<Project>({ resourceType: 'Project', name: spec.name, link: [catalogLink], systemSetting: quotaSettings });
  }
  const projectId = project.id!;
  const policy = { reference: `AccessPolicy/${(await ensurePolicy(admin, projectId)).id}` };

  if (existing) {
    const membership = await admin.searchOne('ProjectMembership', { profile: `ClientApplication/${existing.clientId}` });
    if (!membership) throw new Error(`Không thấy tài khoản máy ${existing.clientId} của phòng khám ${spec.slug} trên Medplum`);
    if (membership.accessPolicy?.reference !== policy.reference) await admin.updateResource<ProjectMembership>({ ...membership, accessPolicy: policy });
    return { ...existing, name: spec.name, projectId };
  }
  const client = (await admin.post(`admin/projects/${projectId}/client`, { name: `bff-${spec.slug}`, accessPolicy: policy })) as ClientApplication;
  if (!client.id || !client.secret) throw new Error(`Không tạo được tài khoản máy cho ${spec.slug}`);
  return { slug: spec.slug, name: spec.name, projectId, clientId: client.id, secret: client.secret, status: 'active' };
}

/** Phòng khám mới cho seed và kiểm thử (luôn tạo mới, không qua sổ). */
export const createTenantProject = (admin: MedplumClient, slug: string, name: string, fhirQuota?: number): Promise<Tenant> =>
  provisionTenant(admin, { slug, name, ...(fhirQuota ? { fhirQuota } : {}) });

export async function tenantClient(baseUrl: string, t: Tenant): Promise<MedplumClient> {
  const medplum = new MedplumClient({ baseUrl, clientId: t.clientId, clientSecret: t.secret, cacheTime: 0 });
  await medplum.startClientLogin(t.clientId, t.secret);
  return medplum;
}
