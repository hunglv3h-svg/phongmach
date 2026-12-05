import { readFileSync, statSync } from 'node:fs';
import { z } from 'zod';

export const ROLES = ['owner', 'doctor', 'assistant'] as const;
export type Role = (typeof ROLES)[number];

const tenantSchema = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  projectId: z.string().min(1),
  clientId: z.string().min(1),
  secret: z.string().min(1),
  /** 'suspended': BFF từ chối mọi yêu cầu của phòng khám, kể cả phiên đang mở (T-TEN). Đổi bằng `pnpm tenant suspend|reopen`. */
  status: z.enum(['active', 'suspended']).default('active'),
});

const userSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  role: z.enum(ROLES),
  tenant: z.string().min(1),
  practitionerId: z.string().optional(),
});

// `users`: người dùng chế độ demo. Ở chế độ thật nhân viên nằm trong STAFF_FILE nên danh sách này có thể rỗng.
const fileSchema = z.object({ tenants: z.array(tenantSchema).min(1), users: z.array(userSchema).default([]) });

export type Tenant = z.infer<typeof tenantSchema>;
export type DemoUser = z.infer<typeof userSchema>;
export type TenantsFile = z.infer<typeof fileSchema>;
/** Một mục sổ phòng khám như khi ghi tệp: `status` có thể bỏ (mặc định 'active'). */
export type TenantInput = z.input<typeof tenantSchema>;

export function parseTenantsFile(json: unknown): TenantsFile {
  const parsed = fileSchema.parse(json);
  const slugs = new Set(parsed.tenants.map((t) => t.slug));
  for (const u of parsed.users) {
    if (!slugs.has(u.tenant)) throw new Error(`Người dùng ${u.id} thuộc phòng khám không tồn tại: ${u.tenant}`);
  }
  return parsed;
}

export function loadTenantsFile(path: string): TenantsFile {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    throw new Error(`Không đọc được ${path}. Chạy "pnpm seed" để tạo phòng khám demo.`);
  }
  return parseTenantsFile(JSON.parse(text));
}

/** Phòng khám có trong sổ và đang hoạt động. Không có trong sổ cũng coi như bị khóa. */
export const tenantActive = (file: TenantsFile, slug: string): boolean => file.tenants.find((t) => t.slug === slug)?.status === 'active';

/**
 * Sổ phòng khám đọc lại mỗi khi tệp đổi, để `pnpm tenant create|suspend|reopen` có hiệu lực ngay trên BFF đang chạy, không cần
 * khởi động lại. Tệp đang ghi dở (JSON hỏng) thì giữ bản cũ và đọc lại ở lần sau.
 * ponytail: một lần stat tệp mỗi lần truy cập; chuyển sang fs.watch hoặc sổ trong CSDL khi số yêu cầu hay số phòng khám làm nó đáng kể.
 */
export function watchTenantsFile(path: string): TenantsFile {
  let file = loadTenantsFile(path);
  let mtime = statSync(path).mtimeMs;
  const current = (): TenantsFile => {
    try {
      const m = statSync(path).mtimeMs;
      if (m !== mtime) {
        file = loadTenantsFile(path);
        mtime = m;
      }
    } catch {
      // giữ bản đã đọc được gần nhất
    }
    return file;
  };
  return {
    get tenants() {
      return current().tenants;
    },
    get users() {
      return current().users;
    },
  };
}
