#!/usr/bin/env node
// Bài diễn tập TỰ ĐỘNG cho buổi trình diễn 10 phút (M0-6) trên BẢN BUILD, không phải bản dev:
//   1. nạp MỘT cặp phòng khám demo mới (Nội tổng quát + Nhi, đúng dữ liệu của `pnpm seed`) vào tệp phòng khám tạm, nên hàng chờ,
//      số thứ tự và số đo luôn là số tuyệt đối, và bài không bao giờ đụng hai phòng khám demo dùng chung;
//   2. build giao diện (bỏ qua khi DEMO_SKIP_BUILD=1);
//   3. chạy một BFF riêng (DEMO_AUTH=1, chỉ localhost, cổng 8114) và `vite preview` của bản build ở http://127.0.0.1:4173
//      trỏ /api tới BFF đó;
//   4. chạy apps/clinic-web/e2e/demo-rehearsal.mjs: đi hết 7 nhịp của kịch bản ở mục 5.3 của docs/ke-hoach-trien-khai.md;
//   5. dừng hai tiến trình vừa chạy. Script chỉ dừng tiến trình do chính nó chạy; thoát mã khác 0 nếu một nhịp hỏng.
//
//   pnpm demo:rehearsal                    (cần stack Medplum đang chạy; không cần BFF hay giao diện chạy sẵn)
//   RECORD_VIDEO=1 pnpm demo:rehearsal     quay video bản chạy thật (ghi đường dẫn file .webm ở cuối)
//
// Biến môi trường: DEMO_BFF_PORT (8114), DEMO_WEB_PORT (4173), DEMO_SKIP_BUILD=1, DEMO_SEED_PATIENTS (mặc định 12), MEDPLUM_URL, CHROMIUM_PATH.
// Dữ liệu hoàn toàn là giả. BFF chạy ở chế độ demo (chưa có xác thực thật), chỉ nghe trên localhost.
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, mkdirSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const BFF_DIR = join(ROOT, 'services', 'bff');
const WEB_DIR = join(ROOT, 'apps', 'clinic-web');
const WORK = join(BFF_DIR, '.data', 'demo-rehearsal');
const BFF_PORT = Number(process.env.DEMO_BFF_PORT ?? 8114);
const WEB_PORT = Number(process.env.DEMO_WEB_PORT ?? 4173);
const BFF = `http://127.0.0.1:${BFF_PORT}`;
const WEB = `http://127.0.0.1:${WEB_PORT}`;
const TENANTS_FILE = join(WORK, 'tenants.json');
// pnpm trên Windows là tệp .cmd: phải gọi qua shell. Hai tiến trình chạy lâu thì gọi thẳng node (một tiến trình, dừng gọn trên mọi hệ điều hành).
const SHELL = process.platform === 'win32';
const say = (msg) => console.log(`▶ ${msg}`);
const seconds = (from) => `${((Date.now() - from) / 1000).toFixed(1)} giây`;
const children = [];
const stopAll = () => {
  for (const c of children) if (c.exitCode === null) c.kill();
};
function fail(msg, logs = []) {
  console.error(`✗ ${msg}`);
  for (const file of logs) {
    try {
      console.error(`--- ${file} (40 dòng cuối)\n${readFileSync(file, 'utf8').split('\n').slice(-40).join('\n')}`);
    } catch {
      // chưa có log
    }
  }
  stopAll();
  process.exit(1);
}
const portBusy = (port) =>
  new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port });
    socket.once('connect', () => (socket.destroy(), resolve(true)));
    socket.once('error', () => resolve(false));
  });
function run(what, args, options = {}) {
  const started = Date.now();
  const r = spawnSync('pnpm', args, { cwd: ROOT, stdio: 'inherit', shell: SHELL, ...options });
  if (r.status !== 0) fail(`${what} lỗi (mã ${r.status})`);
  say(`${what}: ${seconds(started)}`);
}
function launch(name, cwd, args, env) {
  const log = join(WORK, `${name}.log`);
  const fd = openSync(log, 'w');
  const child = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ['ignore', fd, fd] });
  closeSync(fd);
  children.push(child);
  return { child, log };
}
async function ready(url, { child, log }, what) {
  for (let i = 0; i < 120; i++) {
    if (child.exitCode !== null) fail(`${what} đã thoát (mã ${child.exitCode})`, [log]);
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(2000) })).ok) return;
    } catch {
      // chưa lên
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  fail(`${what} không sẵn sàng ở ${url} sau 60 giây`, [log]);
}
process.on('SIGINT', () => (stopAll(), process.exit(130)));
process.on('SIGTERM', () => (stopAll(), process.exit(143)));
const total = Date.now();
mkdirSync(WORK, { recursive: true });
// Cổng đang có tiến trình khác giữ thì không dừng nó và không chạy chồng lên nó.
for (const [port, name] of [[BFF_PORT, 'DEMO_BFF_PORT'], [WEB_PORT, 'DEMO_WEB_PORT']]) {
  if (await portBusy(port)) fail(`Cổng ${port} đang do một tiến trình khác giữ. Script không dừng tiến trình lạ: đặt ${name} sang một cổng trống.`);
}
// Mỗi lần chạy một cặp phòng khám mới: bỏ tệp phòng khám của lần trước (seed chỉ tạo khi tệp chưa có). Dự án Medplum cũ để nguyên.
rmSync(TENANTS_FILE, { force: true });
run('nạp hai phòng khám demo mới', ['--filter', '@phongmach/bff', 'seed'], { env: { ...process.env, TENANTS_FILE, SEED_PATIENTS: process.env.DEMO_SEED_PATIENTS ?? '12' } });
if (process.env.DEMO_SKIP_BUILD === '1') say('bỏ qua build (DEMO_SKIP_BUILD=1): dùng apps/clinic-web/dist đang có');
else run('build giao diện', ['--filter', '@phongmach/clinic-web', 'build']);
const started = Date.now();
// OUTBOX_*: rút ngắn thời gian chờ thử lại của hộp thư đi để nhịp "chèn lỗi cổng rồi tự gửi lại" không phải chờ nhiều giây.
const bff = launch('bff', BFF_DIR, ['--import', 'tsx', 'src/server.ts'], {
  AUTH_MODE: 'demo', DEMO_AUTH: '1', PORT: String(BFF_PORT), TENANTS_FILE, AUDIT_FILE: join(WORK, 'audit.ndjson'), OUTBOX_BASE_MS: '500', OUTBOX_CAP_MS: '2000',
});
// `vite preview` phục vụ thư mục dist (bản build), KHÔNG phải `vite` (bản dev).
const web = launch('web', WEB_DIR, [join('node_modules', 'vite', 'bin', 'vite.js'), 'preview', '--host', '127.0.0.1', '--port', String(WEB_PORT), '--strictPort'], { BFF_URL: BFF, PREVIEW_PORT: String(WEB_PORT) });
await ready(`${BFF}/api/health`, bff, 'BFF của bài diễn tập');
await ready(`${WEB}/`, web, 'bản build của giao diện (vite preview)');
say(`BFF ${BFF} và bản build ${WEB} (vite preview) sẵn sàng: ${seconds(started)} (log: ${WORK})`);
const testStarted = Date.now();
const test = spawn(process.execPath, [join(WEB_DIR, 'e2e', 'demo-rehearsal.mjs')], { cwd: WEB_DIR, env: { ...process.env, E2E_URL: WEB }, stdio: 'inherit' });
children.push(test);
const code = await new Promise((resolve) => test.on('exit', (c) => resolve(c ?? 1)));
say(`bài diễn tập: ${seconds(testStarted)}; cả lần chạy: ${seconds(total)}`);
if (code !== 0) fail(`bài diễn tập đỏ (mã ${code}); log của BFF và giao diện ở ${WORK}`);
stopAll();
