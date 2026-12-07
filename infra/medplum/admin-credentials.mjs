// Thông tin đăng nhập siêu quản trị Medplum cho script dev/kiểm thử (seed, kiểm thử tích hợp, smoke test, thử nghiệm).
// KHÔNG dùng trong BFF khi chạy. Không có mật khẩu mặc định: tài khoản admin@example.com của Medplum bị khóa (T-SEC0).
//
// Thứ tự tìm:
//   1. biến môi trường MEDPLUM_ADMIN_EMAIL + MEDPLUM_ADMIN_PASSWORD (CI, container demo, staging);
//   2. tệp .env do setup.mjs sinh (không commit) của stack có MEDPLUM_PORT trùng cổng của baseUrl:
//      infra/medplum/.env rồi infra/medplum/experiments/.stack-do/.env, ở checkout này rồi ở checkout gốc
//      (worktree dùng chung stack dev dựng từ checkout gốc).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Email siêu quản trị của mọi stack dựng bằng script của dự án (setup.mjs, secure-admin.mjs). */
export const ADMIN_EMAIL = 'superadmin@phongmach.local';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

export function parseEnv(text) {
  const env = {};
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=(.*)$/.exec(line);
    if (m) env[m[1]] = m[2].trim();
  }
  return env;
}

function candidateFiles() {
  const roots = [REPO];
  const git = spawnSync('git', ['-C', REPO, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { encoding: 'utf8' });
  if (git.status === 0) roots.push(dirname(git.stdout.trim()));
  return [...new Set(roots)].flatMap((r) => [join(r, 'infra/medplum/.env'), join(r, 'infra/medplum/experiments/.stack-do/.env')]);
}

/** Tệp .env của stack đang phục vụ baseUrl (so theo cổng), hoặc undefined. */
export function findStackEnv(baseUrl, files = candidateFiles()) {
  const url = new URL(baseUrl);
  const port = url.port || (url.protocol === 'https:' ? '443' : '80');
  for (const file of files) {
    if (!existsSync(file)) continue;
    const env = parseEnv(readFileSync(file, 'utf8'));
    if ((env.MEDPLUM_PORT || '8103') === port) return { file, env };
  }
  return undefined;
}

export function adminCredentials(baseUrl = process.env.MEDPLUM_URL ?? 'http://localhost:8103', files = undefined) {
  const { MEDPLUM_ADMIN_EMAIL: email, MEDPLUM_ADMIN_PASSWORD: password } = process.env;
  if (email && password) return { email, password };
  const found = findStackEnv(baseUrl, files);
  if (found?.env.MEDPLUM_ADMIN_EMAIL && found.env.MEDPLUM_ADMIN_PASSWORD) {
    return { email: found.env.MEDPLUM_ADMIN_EMAIL, password: found.env.MEDPLUM_ADMIN_PASSWORD };
  }
  throw new Error(
    found
      ? `${found.file} chưa có MEDPLUM_ADMIN_EMAIL/MEDPLUM_ADMIN_PASSWORD: stack này dựng trước T-SEC0 và còn tài khoản mặc định. ` +
          `Chạy node infra/medplum/secure-admin.mjs (MEDPLUM_URL=${baseUrl}) để khóa nó và ghi tài khoản mới vào tệp đó.`
      : `Không tìm thấy thông tin đăng nhập siêu quản trị cho ${baseUrl}: đặt MEDPLUM_ADMIN_EMAIL và MEDPLUM_ADMIN_PASSWORD ` +
          `(xem .env của thư mục đã chạy infra/medplum/setup.mjs cho stack này).`
  );
}
