import { existsSync, readFileSync } from 'node:fs';
import { fileVersion, writeFileAtomic, type Role } from '../tenants.js';
import { decryptSecret, encryptSecret, hashPassword, verifyPassword } from './crypto.js';
import { LoginRateLimiter } from './rateLimit.js';
import { newTotpSecret, otpauthUri, verifyTotp } from './totp.js';
import { staffFileSchema, type StaffRecord } from './types.js';

export type { StaffRecord } from './types.js';
export { staffFileSchema, staffSchema } from './types.js';

/**
 * Claim mà một IdP OIDC thật sẽ phát ra (ranh giới OIDC-ready, §2.3/§3.1). Ở M0 identity nhúng BFF phát
 * ra chính claim này; sang M1 BFF nhận claim tương đương từ id_token của IdP — lớp route KHÔNG đổi.
 */
export interface StaffClaim {
  sub: string;
  name: string;
  role: Role;
  /** Danh sách tenant đã xác thực. 1 phần tử ⇒ cấp phiên ngay; >1 ⇒ phải chọn tenant (§4.1). */
  tenants: string[];
  practitionerId?: string;
}

/** Vai trò BẮT BUỘC TOTP (§4.1(3)). assistant: khuyến khích, không chặn ở M0. */
export const MFA_REQUIRED_ROLES: Role[] = ['owner', 'doctor'];
export const mfaRequired = (role: Role): boolean => MFA_REQUIRED_ROLES.includes(role);

export type PasswordResult =
  | { kind: 'invalid' }
  | { kind: 'locked' }
  | { kind: 'ok'; claim: StaffClaim; mfa: 'none' | 'verify' | 'enroll' };

export interface IdentityStoreOptions {
  staff: StaffRecord[];
  totpEncKey: string;
  /** Lưu MỘT hồ sơ vừa tạo/sửa (ví dụ gộp vào STAFF_FILE). Thiếu ⇒ chỉ trong bộ nhớ (test). */
  persist?: (changed: StaffRecord) => void;
  /** Đọc lại danh sách khi nguồn đã đổi (ví dụ `pnpm tenant create` thêm chủ phòng khám vào STAFF_FILE). Trả undefined nếu không đổi. */
  reload?: () => StaffRecord[] | undefined;
  /** Giới hạn tốc độ đăng nhập; mặc định 5 lần/phút. */
  rateLimit?: { maxFailures: number; windowMs: number };
}

export class IdentityStore {
  private readonly staff = new Map<string, StaffRecord>();
  private readonly byLogin = new Map<string, string>();
  private readonly limiter: LoginRateLimiter;

  constructor(private readonly opts: IdentityStoreOptions) {
    this.load(opts.staff);
    const rl = opts.rateLimit ?? { maxFailures: 5, windowMs: 60_000 };
    this.limiter = new LoginRateLimiter(rl.maxFailures, rl.windowMs);
  }

  private load(staff: StaffRecord[]): void {
    this.staff.clear();
    this.byLogin.clear();
    for (const s of staff) this.add(s);
  }

  /** Nạp lại nếu nguồn đã đổi. Gọi ở đầu mọi thao tác công khai. */
  private sync(): void {
    const fresh = this.opts.reload?.();
    if (fresh) this.load(fresh);
  }

  private add(s: StaffRecord): void {
    this.staff.set(s.userId, s);
    this.byLogin.set(s.loginId, s.userId);
  }

  private save(changed: StaffRecord): void {
    this.opts.persist?.(changed);
  }

  get(userId: string): StaffRecord | undefined {
    this.sync();
    return this.staff.get(userId);
  }

  private claimOf(s: StaffRecord): StaffClaim {
    return { sub: s.userId, name: s.name, role: s.role, tenants: s.tenants, ...(s.practitionerId ? { practitionerId: s.practitionerId } : {}) };
  }

  /**
   * Bước 1 — xác thực mật khẩu + quyết định MFA. KHÔNG tiết lộ tài khoản có tồn tại hay không ra lỗi
   * (cùng trả 'invalid' cho sai loginId và sai mật khẩu). Rate-limit theo loginId + IP (gọi với khóa gộp).
   * `now`: thời điểm (tiêm cho test). Trả 'locked' nếu đang bị chặn.
   */
  async authenticate(loginId: string, password: string, now: Date, rateKey?: string): Promise<PasswordResult> {
    this.sync();
    const key = rateKey ?? loginId;
    const nowMs = now.getTime();
    if (this.limiter.isLocked(key, nowMs)) return { kind: 'locked' };
    const userId = this.byLogin.get(loginId);
    const s = userId ? this.staff.get(userId) : undefined;
    const ok = s ? await verifyPassword(s.passwordHash, password) : false;
    if (!s || !ok) {
      this.limiter.recordFailure(key, nowMs);
      return { kind: 'invalid' };
    }
    this.limiter.recordSuccess(key);
    const claim = this.claimOf(s);
    if (!mfaRequired(s.role) && !s.totpEnc) return { kind: 'ok', claim, mfa: 'none' };
    return { kind: 'ok', claim, mfa: s.totpEnc ? 'verify' : 'enroll' };
  }

  /** Bước 2a — kiểm mã TOTP đã đăng ký. Trả claim nếu đúng. */
  async verifyMfaCode(userId: string, code: string, now: Date): Promise<StaffClaim | undefined> {
    const s = this.get(userId);
    if (!s?.totpEnc) return undefined;
    const secret = decryptSecret(s.totpEnc, this.opts.totpEncKey);
    if (!verifyTotp(secret, code, now)) return undefined;
    return this.claimOf(s);
  }

  /** Bắt đầu đăng ký TOTP (forced-enrollment): sinh bí mật, trả URI otpauth. Chưa lưu tới khi xác minh. */
  beginEnroll(userId: string): { secret: string; otpauth: string } | undefined {
    const s = this.get(userId);
    if (!s) return undefined;
    const secret = newTotpSecret();
    return { secret, otpauth: otpauthUri(secret, s.loginId) };
  }

  /** Hoàn tất đăng ký TOTP: xác minh một mã trước khi lưu bí mật đã mã hóa. Trả claim nếu thành công. */
  async completeEnroll(userId: string, secret: string, code: string, now: Date): Promise<StaffClaim | undefined> {
    const s = this.get(userId);
    if (!s) return undefined;
    if (!verifyTotp(secret, code, now)) return undefined;
    s.totpEnc = encryptSecret(secret, this.opts.totpEncKey);
    this.save(s);
    return this.claimOf(s);
  }

  // ---- Quản trị (owner): tạo nhân viên, gán vai trò/tenant (§9) ----
  async createStaff(input: { userId: string; loginId: string; name: string; role: Role; tenants: string[]; password: string; practitionerId?: string }): Promise<StaffRecord> {
    this.sync();
    if (this.staff.has(input.userId)) throw Object.assign(new Error('nhân viên đã tồn tại'), { statusCode: 409, code: 'exists' });
    if (this.byLogin.has(input.loginId)) throw Object.assign(new Error('loginId đã dùng'), { statusCode: 409, code: 'exists' });
    const rec: StaffRecord = {
      userId: input.userId,
      loginId: input.loginId,
      name: input.name,
      role: input.role,
      tenants: input.tenants,
      passwordHash: await hashPassword(input.password),
      recoveryHashes: [],
      trustedDeviceEpoch: 0,
      ...(input.practitionerId ? { practitionerId: input.practitionerId } : {}),
    };
    this.add(rec);
    this.save(rec);
    return rec;
  }

  assignRole(userId: string, role: Role, tenants: string[]): StaffRecord | undefined {
    const s = this.get(userId);
    if (!s) return undefined;
    s.role = role;
    s.tenants = tenants;
    this.save(s);
    return s;
  }

  /** Danh sách nhân viên (không lộ băm mật khẩu/bí mật TOTP). */
  list(): Array<{ userId: string; loginId: string; name: string; role: Role; tenants: string[]; mfaEnrolled: boolean }> {
    this.sync();
    return [...this.staff.values()].map((s) => ({ userId: s.userId, loginId: s.loginId, name: s.name, role: s.role, tenants: s.tenants, mfaEnrolled: Boolean(s.totpEnc) }));
  }
}

/** Đọc STAFF_FILE; thiếu hoặc hỏng ⇒ undefined. */
export function readStaffFile(path: string): StaffRecord[] | undefined {
  try {
    return staffFileSchema.parse(JSON.parse(readFileSync(path, 'utf8'))).staff;
  } catch {
    return undefined;
  }
}

/**
 * Thêm hoặc thay MỘT hồ sơ trong STAFF_FILE (đọc, gộp theo userId, ghi). Dùng chung cho BFF và `pnpm tenant create`, để hai bên
 * không ghi đè hồ sơ của nhau.
 * ponytail: không khóa giữa hai tiến trình; hai lời ghi trong cùng vài mili giây có thể mất một. Chuyển sang IdP / CSDL ở T-IDP-2.
 */
export function upsertStaffFile(path: string, changed: StaffRecord): void {
  const current = existsSync(path) ? readStaffFile(path) : [];
  // Tệp có mà đọc không được: dừng, đừng ghi đè cả danh sách nhân viên bằng một hồ sơ.
  if (!current) throw new Error(`Không đọc được ${path}; không ghi để tránh mất hồ sơ nhân viên`);
  const staff = current.filter((s) => s.userId !== changed.userId);
  writeFileAtomic(path, JSON.stringify({ staff: [...staff, changed] }, null, 2));
}

/** Dựng IdentityStore từ STAFF_FILE: ghi từng hồ sơ vào chính file đó, đọc lại khi file đổi. */
export function identityFromFile(path: string, totpEncKey: string): IdentityStore {
  let seen = fileVersion(path);
  return new IdentityStore({
    staff: readStaffFile(path) ?? [],
    totpEncKey,
    // Không cập nhật `seen` sau khi ghi: lần sync sau đọc lại cả tệp, gồm cả hồ sơ tiến trình khác vừa thêm.
    persist: (changed) => upsertStaffFile(path, changed),
    reload: () => {
      const v = fileVersion(path);
      if (v === seen) return undefined;
      const staff = readStaffFile(path);
      // Tệp hỏng thì giữ bản cũ, đọc lại ở lần sau.
      if (staff) seen = v;
      return staff;
    },
  });
}
