#!/usr/bin/env node
// Khóa tài khoản siêu quản trị mặc định của Medplum và đổi mật khẩu siêu quản trị KHÔNG gọi HIBP (T-SEC0, F1, F2).
//
//   node infra/medplum/secure-admin.mjs            stack còn admin@example.com / medplum_admin: đổi email và mật khẩu,
//                                                  ghi tài khoản mới vào .env của stack. Đã khóa rồi thì chỉ kiểm, không đổi.
//   node infra/medplum/secure-admin.mjs --rotate   đổi mật khẩu siêu quản trị (định kỳ, hoặc khi nghi bị lộ)
//   ... --out <tệp>                                stack không có .env ở đây (staging: tài khoản nằm trong kho bí mật):
//                                                  tài khoản hiện tại lấy từ MEDPLUM_ADMIN_EMAIL / MEDPLUM_ADMIN_PASSWORD,
//                                                  tài khoản mới ghi ra <tệp> (quyền 600, dạng .env) để đưa vào kho bí mật
//                                                  rồi xóa. Có --out thì không đụng .env nào của stack.
//
// MEDPLUM_URL (mặc định http://localhost:8103) chọn stack; .env của stack tìm theo cổng như admin-credentials.mjs.
// Không tìm thấy .env và không có --out (stack dựng từ thư mục khác): chỉ kiểm được, bằng MEDPLUM_ADMIN_EMAIL /
// MEDPLUM_ADMIN_PASSWORD; muốn đổi thì chạy ở thư mục đã dựng stack, hoặc dùng --out.
// Stack dựng bằng setup.mjs từ T-SEC0 đã có tài khoản riêng ngay từ đầu; script này dành cho stack cũ và cho việc đổi định kỳ.
//
// Vì sao không dùng API đổi mật khẩu của Medplum: /auth/setpassword và /auth/changepassword gọi api.pwnedpasswords.com
// (F2), mạng chặn thì lỗi. Ở đây băm bcrypt bằng chính thư viện bcrypt trong image Medplum đang ghim (docker run; mật
// khẩu truyền qua biến môi trường, không qua dòng lệnh), rồi siêu quản trị PATCH User của mình (email, passwordHash):
// siêu quản trị ghi được passwordHash, chỉ admin của project thường bị ẩn trường này. Sau đó thu hồi các phiên (Login)
// còn hạn của tài khoản như Medplum tự làm khi đổi mật khẩu.
// Trong lúc đổi, .env (hoặc tệp --out) giữ cả tài khoản cũ (MEDPLUM_ADMIN_EMAIL_PREVIOUS / MEDPLUM_ADMIN_PASSWORD_PREVIOUS)
// cho tới khi tài khoản mới đăng nhập được: dừng hay lỗi ở bước nào thì tệp vẫn còn tài khoản máy chủ đang nhận.
// Cần Node >= 18 và Docker có image Medplum. Medplum giới hạn đăng nhập 5 lần/phút theo IP: script đăng nhập 1 lần khi
// không phải đổi gì, 3 lần khi đổi; gặp 429 thì chờ rồi thử lại.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADMIN_EMAIL, findStackEnv, parseEnv } from './admin-credentials.mjs';

const DEFAULT = { email: 'admin@example.com', password: 'medplum_admin' }; // scan-secrets: allow — mật khẩu mặc định công khai của Medplum
const BASE = (process.env.MEDPLUM_URL ?? 'http://localhost:8103').replace(/\/$/, '');
const ROTATE = process.argv.includes('--rotate');
const outArg = process.argv.indexOf('--out');
const OUT = outArg > 0 ? process.argv[outArg + 1] : undefined;
const COMPOSE = join(dirname(fileURLToPath(import.meta.url)), 'docker-compose.yml');
const IMAGE = /image:\s*(medplum\/medplum-server:\S+)/.exec(readFileSync(COMPOSE, 'utf8'))[1];
// Refresh token của Medplum sống 2 tuần, access token 1 giờ: Login cũ hơn 15 ngày không còn dùng được.
const SESSION_WINDOW_MS = 15 * 24 * 3600 * 1000;

function fail(msg) {
  console.error(`✗ ${msg}`);
  process.exit(1);
}
// Lỗi không lường trước (mất kết nối, Medplum trả 5xx khi đăng nhập): in gọn một dòng thay cho stack trace.
process.on('uncaughtException', (e) => fail(e.message));

/** Gặp 429 thì chờ 61 giây, tối đa 3 lần; hết lượt thì trả về chính phản hồi 429 để nơi gọi xử lý. */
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
    if (res.status === 429 && attempt <= 3) {
      const what = path === '/auth/login' ? 'đăng nhập 5 lần/phút theo IP' : 'FHIR';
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

/** Access token; undefined nếu Medplum từ chối email/mật khẩu (400/401). Phản hồi khác (5xx, 429 hết lượt) thì ném lỗi. */
async function login({ email, password }) {
  const verifier = randomBytes(32).toString('base64url');
  const r = await api('POST', '/auth/login', {
    json: { email, password, scope: 'openid', codeChallenge: verifier, codeChallengeMethod: 'plain' },
  });
  if (r.status === 400 || r.status === 401) return undefined;
  if (r.status !== 200 || !r.body?.code) throw new Error(`đăng nhập ${email} ở ${BASE}: HTTP ${r.status} ${r.text.slice(0, 200)}`);
  const t = await api('POST', '/oauth2/token', { form: { grant_type: 'authorization_code', code: r.body.code, code_verifier: verifier } });
  if (!t.body?.access_token) throw new Error(`đổi mã lấy token lỗi: HTTP ${t.status}`);
  return t.body.access_token;
}

const loginIdOf = (token) => JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).login_id;

/** Đặt (hoặc, với giá trị undefined, xóa) các khóa trong nội dung .env, giữ nguyên các dòng khác và kiểu xuống dòng. */
function setEnvValues(text, values) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/).filter((l) => !Object.keys(values).some((k) => l.startsWith(`${k}=`)));
  while (lines.length && lines.at(-1) === '') lines.pop();
  const set = Object.entries(values).filter(([, v]) => v !== undefined);
  return [...lines, ...set.map(([k, v]) => `${k}=${v}`), ''].join(eol);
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
  // Gom hết id trước rồi mới thu hồi: PATCH trong lúc còn đi qua các trang làm lệch phân trang và bỏ sót phiên.
  const ids = [];
  let next = `/fhir/R4/Login?user=User/${userId}&_lastUpdated=gt${since}&_sort=_lastUpdated&_count=100`;
  while (next) {
    const page = await api('GET', next, { token });
    if (page.status !== 200) fail(`tìm phiên đăng nhập lỗi: HTTP ${page.status} ${page.text.slice(0, 200)}`);
    for (const { resource: l } of page.body.entry ?? []) if (!l.revoked && l.id !== keep) ids.push(l.id);
    const link = page.body.link?.find((x) => x.relation === 'next')?.url;
    next = link ? link.slice(new URL(link).origin.length) : undefined;
  }
  for (const id of ids) {
    const r = await api('PATCH', `/fhir/R4/Login/${id}`, { token, json: [{ op: 'add', path: '/revoked', value: true }], type: 'application/json-patch+json' });
    if (r.status !== 200) fail(`thu hồi phiên ${id} lỗi: HTTP ${r.status} ${r.text.slice(0, 200)}`);
  }
  return ids.length;
}

async function assertDefaultRejected() {
  if (await login(DEFAULT)) fail(`${DEFAULT.email} vẫn đăng nhập được bằng mật khẩu mặc định ở ${BASE}`);
}

const credsOf = (env, suffix = '') =>
  env[`MEDPLUM_ADMIN_EMAIL${suffix}`] && env[`MEDPLUM_ADMIN_PASSWORD${suffix}`]
    ? { email: env[`MEDPLUM_ADMIN_EMAIL${suffix}`], password: env[`MEDPLUM_ADMIN_PASSWORD${suffix}`] }
    : undefined;

if (outArg > 0 && (!OUT || OUT.startsWith('--'))) fail('--out cần đường dẫn tệp, ví dụ --out /root/medplum-admin.env');
// --out: không đụng .env nào của stack; tài khoản hiện tại từ biến môi trường, tài khoản mới ghi ra tệp đó.
const stack = OUT ? undefined : findStackEnv(BASE);
const target = OUT ? resolve(OUT) : stack?.file;
const targetEnv = target && existsSync(target) ? parseEnv(readFileSync(target, 'utf8')) : {};
const NO_STACK =
  `không tìm thấy .env của stack ở ${BASE} (infra/medplum/.env hoặc experiments/.stack-do/.env, ở checkout này hoặc checkout gốc). ` +
  `Stack dựng từ thư mục khác: chạy script ở thư mục đó, hoặc chép infra/medplum/.env và config/ từ đó sang. ` +
  `Stack không có .env (staging): đặt MEDPLUM_ADMIN_EMAIL / MEDPLUM_ADMIN_PASSWORD (tài khoản hiện tại) và thêm --out <tệp> để ghi tài khoản mới`;
// Có .env thì dùng tài khoản trong đó (nơi script ghi tài khoản mới); không có thì biến môi trường.
const configured = stack ? credsOf(stack.env) : credsOf(process.env);
const source = stack?.file ?? 'biến môi trường MEDPLUM_ADMIN_EMAIL / MEDPLUM_ADMIN_PASSWORD';
const same = (a, b) => a.email === b.email && a.password === b.password;

// Không --rotate: chỉ một lần đăng nhập (dev-up.sh gọi mỗi lần chạy) để hỏi tài khoản mặc định còn dùng được không.
// Còn: stack dựng trước T-SEC0, hoặc lần chạy trước dừng trước khi PATCH: khóa nó.
let current = ROTATE ? configured : DEFAULT;
let token;
if (ROTATE) {
  if (!target) fail(NO_STACK);
  // Thử lần lượt: tài khoản đang cấu hình; tài khoản mới mà lần chạy trước đã ghi ra tệp --out (kho bí mật chưa kịp cập
  // nhật); tài khoản cũ ở *_PREVIOUS (lần đổi trước dừng mà không rõ máy chủ nhận tài khoản nào).
  const tries = [configured, credsOf(targetEnv), credsOf(targetEnv, '_PREVIOUS')]
    .filter(Boolean)
    .filter((c, i, all) => all.findIndex((d) => same(c, d)) === i);
  if (!tries.length) fail(OUT ? `--out cần tài khoản hiện tại trong MEDPLUM_ADMIN_EMAIL / MEDPLUM_ADMIN_PASSWORD.` : `${target} chưa có MEDPLUM_ADMIN_EMAIL/MEDPLUM_ADMIN_PASSWORD: chạy không có --rotate trước.`);
  for (const c of tries) if ((token = await login(c))) { current = c; break; }
  if (!token) fail(`không tài khoản nào (${source}${OUT ? `, ${target}` : ''}) đăng nhập được ở ${BASE}`);
} else {
  token = await login(DEFAULT);
  if (!token) {
    if (!configured) fail(stack ? `${DEFAULT.email} không đăng nhập được nhưng ${stack.file} chưa có MEDPLUM_ADMIN_EMAIL/MEDPLUM_ADMIN_PASSWORD: thêm tài khoản siêu quản trị của stack này vào tệp đó.` : NO_STACK);
    console.log(`✓ ${BASE}: tài khoản mặc định đã bị khóa, siêu quản trị là ${configured.email} (${source}). Không đổi gì.`);
    process.exit(0);
  }
  if (!target) fail(`${DEFAULT.email} còn đăng nhập được nhưng ${NO_STACK}.`);
}

const users = await api('GET', `/fhir/R4/User?email=${encodeURIComponent(current.email)}`, { token });
const user = users.body?.entry?.length === 1 ? users.body.entry[0].resource : fail(`không tìm được đúng một User có email ${current.email}: HTTP ${users.status}`);
const keepEmail = configured && configured.email !== DEFAULT.email;
const next = { email: keepEmail ? configured.email : ADMIN_EMAIL, password: randomBytes(24).toString('base64url') };
const hash = bcryptHash(next.password);

// Ghi tệp (.env hoặc --out) trước rồi mới PATCH, giữ tài khoản đang dùng ở *_PREVIOUS: dừng giữa chừng thì lần chạy
// sau thử cả hai.
const original = existsSync(target) ? readFileSync(target, 'utf8') : undefined;
writeFileAtomic(
  target,
  setEnvValues(original ?? '', {
    MEDPLUM_ADMIN_EMAIL: next.email,
    MEDPLUM_ADMIN_PASSWORD: next.password,
    MEDPLUM_ADMIN_EMAIL_PREVIOUS: current.email,
    MEDPLUM_ADMIN_PASSWORD_PREVIOUS: current.password,
  })
);
const patch = await api('PATCH', `/fhir/R4/User/${user.id}`, {
  token,
  type: 'application/json-patch+json',
  json: [
    { op: 'replace', path: '/email', value: next.email },
    { op: 'add', path: '/passwordHash', value: hash },
  ],
}).catch((e) => ({ status: 0, text: e.message }));

// PATCH báo lỗi vẫn có thể đã áp dụng (mất kết nối, proxy hết giờ), nên hỏi máy chủ bằng chính tài khoản mới.
const fresh = await login(next).catch(() => undefined);
if (!fresh) {
  const why =
    patch.status === 200
      ? 'PATCH trả 200 nhưng tài khoản mới không đăng nhập được'
      : `PATCH User/${user.id} lỗi: HTTP ${patch.status} ${patch.text.slice(0, 300)}`;
  if (await login(current).catch(() => undefined)) {
    if (original === undefined) unlinkSync(target);
    else writeFileAtomic(target, original);
    fail(`${why}. Máy chủ vẫn nhận tài khoản cũ: đã trả lại ${target} như trước khi chạy.`);
  }
  fail(
    `${why}. Không rõ máy chủ đang nhận tài khoản nào: ${target} giữ cả hai (MEDPLUM_ADMIN_EMAIL/PASSWORD là mới, ` +
      `MEDPLUM_ADMIN_EMAIL_PREVIOUS/PASSWORD_PREVIOUS là cũ). Chạy lại script khi Medplum ổn định.`
  );
}
writeFileAtomic(target, setEnvValues(readFileSync(target, 'utf8'), { MEDPLUM_ADMIN_EMAIL_PREVIOUS: undefined, MEDPLUM_ADMIN_PASSWORD_PREVIOUS: undefined }));

const revoked = await revokeSessions(fresh, user.id);
await assertDefaultRejected();
console.log(
  `✓ ${BASE}: ${current === DEFAULT ? `đã khóa ${DEFAULT.email}; ` : ''}siêu quản trị ${next.email} có mật khẩu mới (ghi ở ${target}). ` +
    `Thu hồi ${revoked} phiên cũ. Không gọi HIBP.` +
    (OUT ? ` Đưa tài khoản trong tệp đó vào kho bí mật rồi xóa tệp.` : '')
);
