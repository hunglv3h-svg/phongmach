#!/usr/bin/env node
// Đột biến cho bài đo dồn T6-40: chốt "0 mất, 0 trùng" của `pnpm e2e:burst` phải ĐỎ khi mã ứng dụng làm mất hoặc làm trùng bản ghi.
//   node .agents/tasks/t6-40-m0-1-2026-12-16/mutate.mjs <trung|mat|khong>
// Mỗi đột biến thay đúng một đoạn (phải gặp đúng một lần), build lại, chạy infra/e2e-cycles.mjs --burst, rồi trả tệp về như cũ.
// "khong" chạy cùng đường mà không đột biến (đối chứng). Môi trường (MEDPLUM_URL, E2E_CYCLES, E2E_SEED…) đi thẳng xuống bài.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../..', import.meta.url));
const MUTATIONS = {
  // Gửi mục "tạo bệnh nhân" hai lần, lần đầu với clientUuid mới: máy chủ không nhận ra là cùng một lần tạo → Patient trùng.
  trung: {
    file: 'apps/clinic-web/src/local/ops.ts',
    from: "      return api.createPatient(token, (payload as Payloads['patient']).input);",
    to: "      { const i = (payload as Payloads['patient']).input; return api.createPatient(token, { ...i, clientUuid: crypto.randomUUID() }).then(() => api.createPatient(token, i)); }",
  },
  // Lần ký khi mất mạng đầu tiên không đưa mục "hoàn tất" vào hàng đợi nhưng vẫn in đơn → lượt khám đó mất đơn, chữ ký, việc gửi cổng.
  mat: {
    file: 'apps/clinic-web/src/local/client.ts',
    from: "        await this.engine.enqueue([{ id: opId, kind: 'complete', deps, payload: off.payload }], off.changes);",
    to: "        if ((globalThis as { __mut?: boolean }).__mut) await this.engine.enqueue([{ id: opId, kind: 'complete', deps, payload: off.payload }], off.changes); else (globalThis as { __mut?: boolean }).__mut = true;",
  },
};

const name = process.argv[2];
if (name !== 'khong' && !MUTATIONS[name]) {
  console.error('Dùng: mutate.mjs <trung|mat|khong>');
  process.exit(2);
}
const m = MUTATIONS[name];
const path = m && join(ROOT, m.file);
const original = m && readFileSync(path, 'utf8');
if (m) {
  // Cây làm việc là CRLF (autocrlf): so khớp trên bản đã bỏ \r rồi ghi lại đúng kiểu xuống dòng cũ.
  const crlf = original.includes('\r\n');
  const text = original.replaceAll('\r\n', '\n');
  const hits = text.split(m.from).length - 1;
  if (hits !== 1) {
    console.error(`✗ Đoạn cần thay xuất hiện ${hits} lần trong ${m.file}, cần đúng 1: đột biến viết sai, không chạy.`);
    process.exit(2);
  }
  const mutated = text.replace(m.from, m.to);
  writeFileSync(path, crlf ? mutated.replaceAll('\n', '\r\n') : mutated);
  console.log(`▶ đột biến "${name}" ở ${m.file}`);
} else console.log('▶ đối chứng: không đột biến');

let code = 1;
try {
  code = spawnSync(process.execPath, [join(ROOT, 'infra', 'e2e-cycles.mjs'), '--burst'], { cwd: ROOT, stdio: 'inherit', env: process.env }).status ?? 1;
} finally {
  if (m) writeFileSync(path, original);
}
const clean = spawnSync('git', ['-C', ROOT, 'status', '--porcelain', '--', 'apps/clinic-web/src'], { encoding: 'utf8' }).stdout.trim();
console.log(`▶ mã thoát của bài: ${code}; mã ứng dụng ${clean ? `CHƯA trả lại:\n${clean}` : 'đã trả lại như cũ'}`);
process.exit(code);
