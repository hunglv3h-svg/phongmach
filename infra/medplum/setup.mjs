#!/usr/bin/env node
// Sinh bí mật và cấu hình cho backend Medplum cục bộ (môi trường dev/thử nghiệm).
//
//   node infra/medplum/setup.mjs [--force] [--no-rate-limits] [--dir <thư mục>]
//
// Tạo ra (cả hai đã nằm trong .gitignore, KHÔNG commit):
//   .env                         mật khẩu Postgres / Redis (docker-compose.yml dùng) và tài khoản siêu quản trị
//                                MEDPLUM_ADMIN_EMAIL / MEDPLUM_ADMIN_PASSWORD (script dev đọc qua admin-credentials.mjs)
//   config/medplum.config.json   cấu hình server Medplum, gồm khóa ký JWT
//
// Siêu quản trị: Medplum tạo tài khoản này ở lần khởi động đầu (seed) từ defaultSuperAdminEmail/Password, nên stack
// mới không bao giờ có admin@example.com / medplum_admin (T-SEC0, phát hiện F1). Seed băm mật khẩu tại chỗ, không gọi
// HIBP (F2). Stack dựng trước T-SEC0 thì chạy secure-admin.mjs.
//
// Không ghi đè nếu file đã có (đổi mật khẩu sẽ làm hỏng volume Postgres cũ) trừ khi có --force.
// --no-rate-limits tắt hạn mức FHIR và đăng nhập, chỉ để đo hiệu năng / nạp dữ liệu thử (xem experiments/).
// --dir ghi hai tệp vào thư mục khác thay cho thư mục này: dùng cho một stack thứ hai chạy song song với stack dev
// (experiments/stack-do.mjs), chạy compose với --project-directory trỏ tới đó.
// MEDPLUM_PORT là cổng trên máy chủ; server trong container luôn lắng nghe ở 8103 (docker-compose.yml ánh xạ cổng).
// Chỉ cần Node >= 18 và openssl; không cần cài gói nào.

import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN_EMAIL } from './admin-credentials.mjs';

const dirArg = process.argv.indexOf('--dir');
const dir = dirArg > 0 && process.argv[dirArg + 1] ? resolve(process.argv[dirArg + 1]) : dirname(fileURLToPath(import.meta.url));
const force = process.argv.includes('--force');
const noRateLimits = process.argv.includes('--no-rate-limits');
const envPath = join(dir, '.env');
const configPath = join(dir, 'config', 'medplum.config.json');

if (!force && (existsSync(envPath) || existsSync(configPath))) {
  console.error('Đã có .env hoặc config/medplum.config.json. Dùng --force để tạo lại (sẽ mất quyền vào volume Postgres cũ).');
  process.exit(1);
}

const secret = () => randomBytes(18).toString('base64url');
const pgPassword = secret();
const redisPassword = secret();
const keyPassphrase = secret();
const adminPassword = randomBytes(24).toString('base64url');

// Khóa ký JWT: RSA 2048 mã hóa bằng passphrase (định dạng PKCS#8 mà Medplum đọc được).
const signingKey = execFileSync(
  'openssl',
  ['genpkey', '-algorithm', 'RSA', '-aes-256-cbc', '-pass', `pass:${keyPassphrase}`, '-pkeyopt', 'rsa_keygen_bits:2048'],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }
);

const port = Number(process.env.MEDPLUM_PORT ?? 8103);
const baseUrl = `http://localhost:${port}/`;

const config = {
  // Cổng trong container (docker-compose.yml ánh xạ MEDPLUM_PORT → 8103); baseUrl mang cổng trên máy chủ.
  port: 8103,
  baseUrl,
  issuer: baseUrl,
  audience: baseUrl,
  jwksUrl: `${baseUrl}.well-known/jwks.json`,
  authorizeUrl: `${baseUrl}oauth2/authorize`,
  tokenUrl: `${baseUrl}oauth2/token`,
  userInfoUrl: `${baseUrl}oauth2/userinfo`,
  appBaseUrl: 'http://localhost:3000/',
  binaryStorage: 'file:/data/binary/',
  storageBaseUrl: `${baseUrl}storage/`,
  signingKeyId: randomUUID(),
  signingKey,
  signingKeyPassphrase: keyPassphrase,
  supportEmail: 'support@localhost',
  defaultSuperAdminEmail: ADMIN_EMAIL,
  defaultSuperAdminPassword: adminPassword,
  database: { host: 'postgres', port: 5432, dbname: 'medplum', username: 'medplum', password: pgPassword },
  redis: { host: 'redis', port: 6379, password: redisPassword },
  // Lưu AuditEvent cho mọi thao tác đọc/ghi (mặc định Medplum chỉ ghi vào log). Xem kế hoạch, mục T-AUD.
  saveAuditEvents: true,
  // Không cho tự đăng ký project mới: phòng khám được tạo bởi lớp cung cấp (provisioning) của UNIGIS.
  registerEnabled: false,
  // Không gửi email: thiếu smtp thì Medplum mặc định dùng AWS SES (gọi ra ngoài, T-EGR-2). 'none' chỉ ghi cảnh báo.
  emailProvider: 'none',
  logLevel: 'INFO',
  ...(noRateLimits ? { rateLimitsEnabled: false } : {}),
};

mkdirSync(join(dir, 'config'), { recursive: true });
writeFileSync(
  envPath,
  `POSTGRES_PASSWORD=${pgPassword}\nREDIS_PASSWORD=${redisPassword}\nMEDPLUM_PORT=${port}\n` +
    `MEDPLUM_ADMIN_EMAIL=${ADMIN_EMAIL}\nMEDPLUM_ADMIN_PASSWORD=${adminPassword}\n`,
  { mode: 0o600 }
);
// Container chạy bằng uid 1000 nên file cấu hình phải đọc được; chứa bí mật nên chỉ dùng cho dev.
writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', { mode: 0o644 });
chmodSync(envPath, 0o600);

console.log('Đã tạo .env và config/medplum.config.json');
console.log('Tiếp theo:  docker compose -f infra/medplum/docker-compose.yml up -d');
console.log('Kiểm tra:   node infra/medplum/smoke-test.mjs');
