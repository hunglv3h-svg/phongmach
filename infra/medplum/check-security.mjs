#!/usr/bin/env node
// Smoke test bảo mật của một stack Medplum (T-SEC0). Chỉ đọc, không tạo gì nếu stack đúng cấu hình.
//
//   node infra/medplum/check-security.mjs [baseUrl]      (mặc định MEDPLUM_URL hoặc http://localhost:8103)
//
// Đạt khi: (1) admin@example.com / medplum_admin bị từ chối đăng nhập (F1); (2) tự đăng ký người dùng
// (/auth/newuser) và tự tạo project (/auth/newproject) bị từ chối vì registerEnabled: false.
// Mã thoát 1 nếu có mục không đạt. Ba yêu cầu này cùng hạn mức đăng nhập 5 lần/phút theo IP của Medplum:
// gặp 429 thì chờ 61 giây và thử lại một lần (429 không chứng minh được gì).
import { randomBytes, randomUUID } from 'node:crypto';

const BASE = (process.argv[2] ?? process.env.MEDPLUM_URL ?? 'http://localhost:8103').replace(/\/$/, '');
let failed = 0;

async function post(path, body) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(BASE + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    if (res.status !== 429 || attempt > 0) return { status: res.status, text };
    console.log(`  ${path}: 429 (hạn mức đăng nhập), chờ 61 giây…`);
    await new Promise((r) => setTimeout(r, 61_000));
  }
}

function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  —  ${detail}`);
  if (!ok) failed++;
}

const login = await post('/auth/login', {
  email: 'admin@example.com',
  password: 'medplum_admin', // scan-secrets: allow — mật khẩu mặc định công khai của Medplum, kiểm rằng nó bị từ chối
  scope: 'openid',
  codeChallenge: randomBytes(32).toString('base64url'),
  codeChallengeMethod: 'plain',
});
check(
  'đăng nhập admin@example.com bằng mật khẩu mặc định bị từ chối',
  login.status === 400,
  login.status === 400 ? 'HTTP 400' : `HTTP ${login.status} ${login.text.slice(0, 150)}`
);

const email = `tu-dang-ky-${randomBytes(4).toString('hex')}@example.com`;
const newUser = await post('/auth/newuser', {
  firstName: 'Tu',
  lastName: 'Dang Ky',
  email,
  password: randomBytes(18).toString('base64url'),
  recaptchaToken: 'x',
});
check(
  'tự đăng ký người dùng (/auth/newuser) bị từ chối',
  newUser.status === 400 && newUser.text.includes('Registration is disabled'),
  `HTTP ${newUser.status} ${newUser.text.slice(0, 150)}`
);

const newProject = await post('/auth/newproject', { login: randomUUID(), projectName: 'Tu dang ky' });
check(
  'tự tạo project (/auth/newproject) bị từ chối',
  newProject.status === 400 && newProject.text.includes('Registration is disabled'),
  `HTTP ${newProject.status} ${newProject.text.slice(0, 150)}`
);

console.log(failed ? `\n✗ ${failed} mục không đạt ở ${BASE}` : `\n✓ ${BASE}: đạt cả 3 mục`);
process.exit(failed ? 1 : 0);
