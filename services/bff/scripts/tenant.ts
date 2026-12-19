// Cấp và vận hành phòng khám (T-TEN). Thay cách cấp tối thiểu của M0 (seed tự tạo hai phòng khám demo).
//
//   pnpm tenant create <slug> <Tên phòng khám>   tạo, hoặc cập nhật nếu đã có (chạy lại không tạo trùng); tạo chủ phòng khám đầu tiên
//   pnpm tenant suspend <slug>                    tạm khóa: BFF từ chối mọi yêu cầu của phòng khám, kể cả phiên đang mở
//   pnpm tenant reopen <slug>                     mở lại
//   pnpm tenant list                              liệt kê (không in bí mật)
//   pnpm tenant import-account <slug>             tạo hoặc dựng lại tài khoản nhập dữ liệu hạn mức cao của phòng khám, chỉ cho T-MIG (T-QUOTA-2)
//   pnpm tenant delete <slug>                     chưa làm: thuộc T-OFFB
//
// Biến môi trường:
//   TENANTS_FILE   sổ phòng khám, mặc định services/bff/.demo-tenants.json. BFF đang chạy đọc lại ngay khi tệp đổi.
//   STAFF_FILE     có đặt (chế độ thật): chủ phòng khám là nhân viên có mật khẩu (in ra một lần) và phải đăng ký MFA ở lần đăng
//                  nhập đầu. Không đặt (chế độ demo): chủ phòng khám là người dùng demo trong sổ.
//   OWNER_LOGIN    mã đăng nhập (số điện thoại) của chủ phòng khám; bắt buộc khi có STAFF_FILE.
//   OWNER_NAME     tên chủ phòng khám, mặc định "Chủ <tên phòng khám>".
//   IMPORT_ACCOUNTS_FILE   nơi `import-account` ghi tài khoản nhập liệu, mặc định services/bff/.data/import-accounts.json (chứa bí mật,
//                  không commit). Tách khỏi TENANTS_FILE vì BFF không được dùng tài khoản này. Mất tệp thì chạy lại lệnh.
//   MEDPLUM_URL, MEDPLUM_ADMIN_EMAIL, MEDPLUM_ADMIN_PASSWORD   chỉ `create` và `import-account` cần (Medplum chỉ cho siêu quản trị tạo Project).
//                  Không đặt tài khoản thì đọc .env của stack (infra/medplum/admin-credentials.mjs, T-SEC0).
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { MedplumClient } from '@medplum/core';
import { hashPassword } from '../src/identity/crypto.js';
import { readStaffFile, upsertStaffFile } from '../src/identity/index.js';
import { loadTenantsFile, parseTenantsFile, writeFileAtomic, type DemoUser, type Tenant, type TenantsFile } from '../src/tenants.js';
import { IMPORT_FHIR_QUOTA, adminClient, provisionImportAccount, provisionTenant, type ImportAccount } from './medplum-admin.js';

export interface TenantFiles {
  tenantsFile: string;
  /** Có ⇒ chế độ thật: chủ phòng khám vào STAFF_FILE. */
  staffFile?: string | undefined;
}

export interface OwnerSpec {
  loginId?: string | undefined;
  name?: string | undefined;
}

const SLUG = /^[a-z0-9-]+$/;
const ownerId = (slug: string) => `${slug}-owner`;

function readRegistry(path: string): TenantsFile {
  return existsSync(path) ? loadTenantsFile(path) : { tenants: [], users: [] };
}

function writeRegistry(path: string, file: TenantsFile): void {
  // parseTenantsFile kiểm lại cả tệp trước khi ghi: không bao giờ để lại một sổ mà BFF không đọc được. Ghi nguyên tử (tệp tạm + đổi tên).
  writeFileAtomic(path, JSON.stringify(parseTenantsFile(file), null, 2));
}

/**
 * Ghi MỘT phòng khám (và người dùng demo của nó nếu có) vào sổ: đọc lại sổ ngay lúc ghi rồi chỉ thay mục của slug này, để không
 * ghi đè thay đổi mà lệnh khác vừa làm trong lúc lệnh này chờ Medplum. Trạng thái (`suspend` / `reopen`) lấy theo sổ lúc ghi.
 * ponytail: không khóa giữa hai tiến trình; cửa sổ còn lại là một lần đọc-ghi đồng bộ (vài mili giây). Sổ chuyển vào CSDL thì dùng giao dịch.
 */
export function saveTenant(path: string, tenant: Tenant, user?: DemoUser): Tenant {
  const registry = readRegistry(path);
  const status = registry.tenants.find((t) => t.slug === tenant.slug)?.status ?? tenant.status;
  writeRegistry(path, {
    tenants: [...registry.tenants.filter((t) => t.slug !== tenant.slug), { ...tenant, status }],
    users: user && !registry.users.some((u) => u.id === user.id) ? [...registry.users, user] : registry.users,
  });
  return { ...tenant, status };
}

/**
 * Tạo hoặc cập nhật phòng khám. Chạy lại cùng slug: dùng lại Project và tài khoản máy trong sổ, chỉ sửa cho khớp (AccessPolicy,
 * link danh mục, hạn mức, tên); không tạo chủ phòng khám thứ hai, không đổi mật khẩu đã cấp.
 */
export async function createTenant(admin: MedplumClient, files: TenantFiles, spec: { slug: string; name: string }, owner: OwnerSpec = {}) {
  if (!SLUG.test(spec.slug)) throw new Error(`slug chỉ gồm chữ thường, số và "-": ${spec.slug}`);
  if (!spec.name.trim()) throw new Error('Thiếu tên phòng khám');
  const registry = readRegistry(files.tenantsFile);
  const existing = registry.tenants.find((t) => t.slug === spec.slug);
  // Ghi sổ ngay sau khi Medplum xong: bước chủ phòng khám có lỗi (trùng mã đăng nhập...) thì chạy lại vẫn dùng đúng Project này.
  const tenant = saveTenant(files.tenantsFile, await provisionTenant(admin, spec, existing));

  const name = owner.name?.trim() || `Chủ ${spec.name}`;
  let ownerPassword: string | undefined;
  if (files.staffFile) {
    const staff = readStaffFile(files.staffFile) ?? [];
    if (!staff.some((s) => s.userId === ownerId(spec.slug))) {
      const loginId = owner.loginId?.trim();
      if (!loginId) throw new Error('Chế độ thật cần OWNER_LOGIN (mã đăng nhập của chủ phòng khám)');
      if (staff.some((s) => s.loginId === loginId)) throw new Error(`Mã đăng nhập ${loginId} đã có người dùng`);
      ownerPassword = randomBytes(12).toString('base64url');
      upsertStaffFile(files.staffFile, {
        userId: ownerId(spec.slug),
        loginId,
        name,
        role: 'owner',
        tenants: [spec.slug],
        passwordHash: await hashPassword(ownerPassword),
        recoveryHashes: [],
        trustedDeviceEpoch: 0,
      });
    }
  } else {
    saveTenant(files.tenantsFile, tenant, { id: ownerId(spec.slug), name, role: 'owner', tenant: spec.slug });
  }
  return { tenant, created: !existing, ownerId: ownerId(spec.slug), ownerPassword };
}

/** Tạo hoặc dựng lại tài khoản nhập dữ liệu (T-MIG) của một phòng khám có trong sổ, rồi ghi vào tệp tài khoản nhập liệu. */
export async function createImportAccount(admin: MedplumClient, files: TenantFiles, importFile: string, slug: string): Promise<ImportAccount> {
  const tenant = readRegistry(files.tenantsFile).tenants.find((t) => t.slug === slug);
  if (!tenant) throw new Error(`Không có phòng khám ${slug} trong ${files.tenantsFile}`);
  const account = await provisionImportAccount(admin, tenant);
  const all = existsSync(importFile) ? (JSON.parse(readFileSync(importFile, 'utf8')) as Record<string, ImportAccount>) : {};
  mkdirSync(dirname(importFile), { recursive: true });
  writeFileAtomic(importFile, JSON.stringify({ ...all, [slug]: account }, null, 2));
  return account;
}

/** Tạm khóa / mở lại: chỉ sửa sổ phòng khám, không gọi Medplum, không cần siêu quản trị. Trả false nếu đã ở trạng thái đó. */
export function setTenantStatus(files: TenantFiles, slug: string, status: Tenant['status']): boolean {
  const registry = readRegistry(files.tenantsFile);
  const tenant = registry.tenants.find((t) => t.slug === slug);
  if (!tenant) throw new Error(`Không có phòng khám ${slug} trong ${files.tenantsFile}`);
  if (tenant.status === status) return false;
  writeRegistry(files.tenantsFile, { ...registry, tenants: registry.tenants.map((t) => (t.slug === slug ? { ...t, status } : t)) });
  return true;
}

/** Chỗ gọi cho việc xóa phòng khám. Xóa thật (xuất dữ liệu, sao nhật ký ra ngoài, $expunge, dọn Binary) thuộc T-OFFB. */
export function deleteTenant(_files: TenantFiles, slug: string): never {
  throw new Error(`Chưa làm: xóa phòng khám ${slug} thuộc T-OFFB. Muốn chặn truy cập ngay thì dùng "pnpm tenant suspend ${slug}".`);
}

async function main() {
  const { positionals } = parseArgs({ allowPositionals: true });
  const [command, slug, ...words] = positionals;
  const files: TenantFiles = {
    tenantsFile: process.env['TENANTS_FILE'] ?? fileURLToPath(new URL('../.demo-tenants.json', import.meta.url)),
    staffFile: process.env['STAFF_FILE'],
  };
  if (command === 'list') {
    for (const t of readRegistry(files.tenantsFile).tenants) console.log(`${t.slug.padEnd(24)} ${t.status.padEnd(10)} ${t.name}`);
    return;
  }
  if (!slug) throw new Error('Cách dùng: pnpm tenant create <slug> <Tên phòng khám> | import-account <slug> | suspend <slug> | reopen <slug> | list | delete <slug>');
  switch (command) {
    case 'create': {
      // Tên ghép từ mọi tham số còn lại: tham số có dấu cách có thể bị tách khi đi qua pnpm trên Windows.
      const r = await createTenant(await adminClient(), files, { slug, name: words.join(' ') }, { loginId: process.env['OWNER_LOGIN'], name: process.env['OWNER_NAME'] });
      console.log(`${r.created ? 'Đã tạo' : 'Đã cập nhật'} phòng khám ${slug} (Project ${r.tenant.projectId}, trạng thái ${r.tenant.status}). Sổ: ${files.tenantsFile}`);
      if (r.ownerPassword) console.log(`Chủ phòng khám ${r.ownerId}: mật khẩu ban đầu ${r.ownerPassword} (chỉ in một lần; lần đăng nhập đầu phải đăng ký MFA).`);
      return;
    }
    case 'import-account': {
      const importFile = process.env['IMPORT_ACCOUNTS_FILE'] ?? fileURLToPath(new URL('../.data/import-accounts.json', import.meta.url));
      const account = await createImportAccount(await adminClient(), files, importFile, slug);
      console.log(`Tài khoản nhập liệu của ${slug}: ${account.clientId}, hạn mức ${IMPORT_FHIR_QUOTA} điểm/phút. Bí mật ghi ở ${importFile}`);
      return;
    }
    case 'suspend':
    case 'reopen': {
      const changed = setTenantStatus(files, slug, command === 'suspend' ? 'suspended' : 'active');
      console.log(`${slug}: ${changed ? (command === 'suspend' ? 'đã tạm khóa' : 'đã mở lại') : 'không đổi (đã ở trạng thái này)'}`);
      return;
    }
    case 'delete':
      deleteTenant(files, slug);
    // eslint-disable-next-line no-fallthrough
    default:
      throw new Error(`Lệnh lạ: ${command}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
