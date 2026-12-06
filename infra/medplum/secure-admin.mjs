#!/usr/bin/env node
// Khóa tài khoản siêu quản trị mặc định của Medplum và đổi mật khẩu siêu quản trị KHÔNG gọi HIBP (T-SEC0, F1, F2).
//
//   node infra/medplum/secure-admin.mjs            stack còn admin@example.com / medplum_admin: đổi email và mật khẩu,
//                                                  ghi tài khoản mới vào .env của stack. Đã khóa rồi thì chỉ kiểm, không đổi.
//   node infra/medplum/secure-admin.mjs --rotate   đổi mật khẩu siêu quản trị (định kỳ, hoặc khi nghi bị lộ)
//
// MEDPLUM_URL (mặc định http://localhost:8103) chọn stack; .env của stack tìm theo cổng như admin-credentials.mjs.
// Stack dựng bằng setup.mjs từ T-SEC0 đã có tài khoản riêng ngay từ đầu; script này dành cho stack cũ và cho việc đổi định kỳ.
//
// Vì sao không dùng API đổi mật khẩu của Medplum: /auth/setpassword và /auth/changepassword gọi api.pwnedpasswords.com
// (F2), mạng chặn thì lỗi. Ở đây băm bcrypt bằng chính thư viện bcrypt trong image Medplum đang ghim (docker run; mật
// khẩu truyền qua biến môi trường, không qua dòng lệnh), rồi siêu quản trị PATCH User của mình (email, passwordHash):
// siêu quản trị ghi được passwordHash, chỉ admin của project thường bị ẩn trường này. Sau đó thu hồi các phiên (Login)
// còn hạn của tài khoản như Medplum tự làm khi đổi mật khẩu.
// Cần Node >= 18 và Docker có image Medplum. Medplum giới hạn đăng nhập 5 lần/phút theo IP: script đăng nhập 1 lần khi
// không phải đổi gì, 3 lần khi đổi; gặp 429 thì chờ rồi thử lại.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN_EMAIL, findStackEnv } from './admin-credentials.mjs';

const DEFAULT = { email: 'admin@example.com', password: 'medplum_admin' }; // scan-secrets: allow — mật khẩu mặc định công khai của Medplum
const BASE = (process.env.MEDPLUM_URL ?? 'http://localhost:8103').replace(/\/$/, '');
const ROTATE = process.argv.includes('--rotate');
const COMPOSE = join(dirname(fileURLToPath(import.meta.url)), 'docker-compose.yml');
const IMAGE = /image:\s*(medplum\/medplum-server:\S+)/.exec(readFileSync(COMPOSE, 'utf8'))[1];
// Refresh token của Medplum sống 2 tuần, access token 1 giờ: Login cũ hơn 15 ngày không còn dùng được.
const SESSION_WINDOW_MS = 15 * 24 * 3600 * 1000;

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}

async function api(method, path, { token, json, form, type } = {}) {
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(BASE + path, {
      method,
      headers: {
        ...(token ? { authorization: `Bearer ${token}` } : {}),
        ...(json !== undefined ? { 'content-type': type ?? 'application/json' } : {}),
        ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}),
      },
      body: json !== undefined ? JSON.stringify(json) : form ? new URLSearchParams(form) : undefined,
    });
    if (res.status === 429) {
      const what = path === '/auth/login' ? 'đăng nhập 5 lần/phút theo IP' : 'FHIR';
      if (attempt > 3) fail(`Medplum vẫn báo 429 (hạn mức ${what}) sau 3 lần chờ: chạy lại sau.`);
      console.log(`  Medplum báo 429 (hạn mức ${what}): chờ 61 giây…`);
      await new Promise((r) => setTimeout(r, 61_000));
      continue;
    }
    const text = await res.text();
    let body;
    try {
      body = text ? JSON.parse(text) : undefined;
    } catch {
      body = undefined;
    }
    return { status: res.status, body, text };
  }
}

/** Access token, hoặc undefined nếu email/mật khẩu bị từ chối. */
async function login({ email, password }) {
  const verifier = randomBytes(32).toString('base64url');
  const r = await api('POST', '/auth/login', {
    json: { email, password, scope: 'openid', codeChallenge: verifier, codeChallengeMethod: 'plain' },
  });
  if (r.status !== 200 || !r.body?.code) return undefined;
  const t = await api('POST', '/oauth2/token', { form: { grant_type: 'authorization_code', code: r.body.code, code_verifier: verifier } });
  return t.body?.access_token ?? fail(`đổi mã lấy token lỗi: HTTP ${t.status}`);
}

const loginIdOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).login_id;

function setEnvValues(text, values) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/).filter((l) => !Object.keys(values).some((k) => l.startsWith(`${k}=`)));
  while (lines.length && lines.at(-1) === '') lines.pop();
  return [...lines, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), ''].join(eol);
}

function writeFileAtomic(file, text) {
  writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
  renameSync(`${file}.tmp`, file);
}

function bcryptHash(password) {
  const r = spawnSync(
    'docker',
    ['run', '--rm', '-e', 'PHONGMACH_NEW_PASSWORD', '--entrypoint', 'node', IMAGE, '-e', "process.stdout.write(require('bcrypt').hashSync(process.env.PHONGMACH_NEW_PASSWORD, 10))"],
    { encoding: 'utf8', env: { ...process.env, PHONGMACH_NEW_PASSWORD: password } }
  );
  if (r.status !== 0 || !/^\$2[aby]\$10\$/.test(r.stdout)) fail(`không băm được mật khẩu bằng image ${IMAGE}: ${r.error?.message ?? r.stderr.trim()}`);
  return r.stdout;
}

async function revokeSessions(token, userId) {
  const keep = loginIdOf(token);
  const since = new Date(Date.now() - SESSION_WINDOW_MS).toISOString();
  let next = `/fhir/R4/Login?user=User/${userId}&_lastUpdated=gt${since}&_count=100`;
  let revoked = 0;
  while (next) {
    const page = await api('GET', next, { token });
    if (page.status !== 200) fail(`tìm phiên đăng nhập lỗi: HTTP ${page.status} ${page.text.slice(0, 200)}`);
    for (const { resource: l } of page.body.entry ?? []) {
      if (l.revoked || l.id === keep) continue;
      const r = await api('PATCH', `/fhir/R4/Login/${l.id}`, { token, json: [{ op: 'add', path: '/revoked', value: true }], type: 'application/json-patch+json' });
      if (r.status !== 200) fail(`thu hồi phiên ${l.id} lỗi: HTTP ${r.status} ${r.text.slice(0, 200)}`);
      revoked++;
    }
    const link = page.body.link?.find((x) => x.relation === 'next')?.url;
    next = link ? link.slice(new URL(link).origin.length) : undefined;
  }
  return revoked;
}

async function assertDefaultRejected() {
  if (await login(DEFAULT)) fail(`${DEFAULT.email} vẫn đăng nhập được bằng mật khẩu mặc định ở ${BASE}`);
}

const stack = findStackEnv(BASE) ?? fail(`không tìm thấy .env của stack ở ${BASE} (infra/medplum/.env hoặc experiments/.stack-do/.env, ở checkout này hoặc checkout gốc)`);
const configured =
  stack.env.MEDPLUM_ADMIN_EMAIL && stack.env.MEDPLUM_ADMIN_PASSWORD
    ? { email: stack.env.MEDPLUM_ADMIN_EMAIL, password: stack.env.MEDPLUM_ADMIN_PASSWORD }
    : undefined;

// Không --rotate: chỉ một lần đăng nhập (dev-up.sh gọi mỗi lần chạy) để hỏi tài khoản mặc định còn dùng được không.
// Còn: stack dựng trước T-SEC0, hoặc lần chạy trước dừng sau khi ghi .env mà chưa kịp PATCH: khóa nó.
const current = ROTATE ? configured : DEFAULT;
let token;
if (ROTATE) {
  if (!configured) fail(`${stack.file} chưa có MEDPLUM_ADMIN_EMAIL/MEDPLUM_ADMIN_PASSWORD: chạy không có --rotate trước.`);
  token = (await login(configured)) ?? fail(`tài khoản trong ${stack.file} không đăng nhập được ở ${BASE}`);
} else {
  token = await login(DEFAULT);
  if (!token) {
    if (!configured) fail(`${DEFAULT.email} không đăng nhập được nhưng ${stack.file} chưa có MEDPLUM_ADMIN_EMAIL/MEDPLUM_ADMIN_PASSWORD: thêm tài khoản siêu quản trị của stack này vào tệp đó.`);
    console.log(`✓ ${BASE}: tài khoản mặc định đã bị khóa, siêu quản trị là ${configured.email} (${stack.file}). Không đổi gì.`);
    process.exit(0);
  }
}

const users = await api('GET', `/fhir/R4/User?email=${encodeURIComponent(current.email)}`, { token });
const user = users.body?.entry?.length === 1 ? users.body.entry[0].resource : fail(`không tìm được đúng một User có email ${current.email}: HTTP ${users.status}`);
const keepEmail = configured && configured.email !== DEFAULT.email;
const next = { email: keepEmail ? configured.email : ADMIN_EMAIL, password: randomBytes(24).toString('base64url') };
const hash = bcryptHash(next.password);

// Ghi .env trước rồi mới PATCH: PATCH lỗi thì trả lại .env cũ; dừng giữa hai bước thì lần chạy sau thử lại từ tài khoản cũ.
const original = readFileSync(stack.file, 'utf8');
writeFileAtomic(stack.file, setEnvValues(original, { MEDPLUM_ADMIN_EMAIL: next.email, MEDPLUM_ADMIN_PASSWORD: next.password }));
const patch = await api('PATCH', `/fhir/R4/User/${user.id}`, {
  token,
  type: 'application/json-patch+json',
  json: [
    { op: 'replace', path: '/email', value: next.email },
    { op: 'add', path: '/passwordHash', value: hash },
  ],
});
if (patch.status !== 200) {
  writeFileAtomic(stack.file, original);
  fail(`PATCH User/${user.id} lỗi: HTTP ${patch.status} ${patch.text.slice(0, 300)} (đã trả lại ${stack.file})`);
}

const fresh = (await login(next)) ?? fail(`đã đổi nhưng đăng nhập bằng tài khoản mới không được; tài khoản mới ở ${stack.file}`);
const revoked = await revokeSessions(fresh, user.id);
await assertDefaultRejected();
console.log(
  `✓ ${BASE}: ${current === DEFAULT ? `đã khóa ${DEFAULT.email}; ` : ''}siêu quản trị ${next.email} có mật khẩu mới (ghi ở ${stack.file}). ` +
    `Thu hồi ${revoked} phiên cũ. Không gọi HIBP.`
);
