#!/usr/bin/env node
// Đột biến cho bài đo dồn T6-40: chốt "0 mất, 0 trùng" của `pnpm e2e:burst` phải ĐỎ khi mã ứng dụng làm mất hoặc làm trùng bản ghi.
//   node .agents/tasks/t6-40-m0-1-2026-12-16/mutate.mjs <trung|mat|khong>
// Mỗi đột biến thay đúng một đoạn (phải gặp đúng một lần), build lại, chạy infra/e2e-cycles.mjs --burst, rồi trả tệp về như cũ.
// "khong" chạy cùng đường mà không đột biến (đối chứng). Môi trường (MEDPLUM_URL, E2E_CYCLES, E2E_SEED…) đi thẳng xuống bài,
// trừ CYCLES_SKIP_BUILD: luôn build lại, kẻo bài chạy trên bản build cũ (không có đột biến, hoặc còn đột biến của lần trước).
// Mã thoát: 0 = đúng như kỳ vọng (đột biến làm đỏ ít nhất một bước đếm 5/6/7/9; đối chứng thì các bước đó đều xanh);
// 1 = không như kỳ vọng; 2 = lần chạy không hợp lệ (không đủ 14 bước kiểm chạy, ví dụ build hỏng): không kết luận được gì.
// Đầu ra của bài in sau khi bài xong, đã bỏ mã màu.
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
const git = (...args) => spawnSync('git', ['-C', ROOT, ...args], { encoding: 'utf8' }).stdout.trim();
// Mã ứng dụng phải sạch trước khi đột biến: một lần chạy trước bị ngắt ngang có thể còn để lại đột biến.
const dirty = git('status', '--porcelain', '--', 'apps/clinic-web/src');
if (dirty) {
  console.error(`✗ apps/clinic-web/src đang có thay đổi chưa commit (có thể là đột biến của lần trước bị ngắt):\n${dirty}\nXem lại rồi trả về bằng git checkout -- <tệp> trước khi chạy.`);
  process.exit(2);
}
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

// Ctrl+C gửi SIGINT cho cả nhóm tiến trình: bài con dừng, còn tiến trình này phải sống tới finally để trả tệp về.
// Không có trình xử lý thì Node thoát ngay khi nhận tín hiệu và bỏ qua finally.
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => console.error(`▶ nhận ${sig}: chờ bài dừng rồi trả mã ứng dụng về như cũ`));
const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
delete env.CYCLES_SKIP_BUILD;
let run;
try {
  run = spawnSync(process.execPath, [join(ROOT, 'infra', 'e2e-cycles.mjs'), '--burst'], { cwd: ROOT, env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
} finally {
  if (m) writeFileSync(path, original);
}
const out = `${run.stdout ?? ''}${run.stderr ?? ''}`.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
process.stdout.write(out);
const clean = git('status', '--porcelain', '--', 'apps/clinic-web/src');
console.log(`▶ mã thoát của bài: ${run.status}; mã ứng dụng ${clean ? `CHƯA trả lại:\n${clean}` : 'đã trả lại như cũ'}`);
if (clean) process.exit(2);

// Phán quyết dựa trên chính các bước kiểm đã chạy, không dựa vào mã thoát (build hỏng cũng thoát 1).
const steps = new Map([...out.matchAll(/^([✓✗])\s+(\d+)\. /gm)].map((x) => [Number(x[2]), x[1]]));
if (steps.size !== 14) {
  console.log(`▶ KHÔNG HỢP LỆ: chỉ ${steps.size}/14 bước kiểm chạy; không kết luận được gì về đột biến.`);
  process.exit(2);
}
const COUNT_STEPS = [5, 6, 7, 9];
const red = COUNT_STEPS.filter((s) => steps.get(s) === '✗');
const ok = m ? red.length > 0 : red.length === 0;
console.log(`▶ ${m ? 'đột biến' : 'đối chứng'} "${name}": bước đếm đỏ ${red.length ? red.join(', ') : 'không có'} → ${ok ? 'ĐÚNG như kỳ vọng' : 'KHÔNG như kỳ vọng'}`);
process.exit(ok ? 0 : 1);
