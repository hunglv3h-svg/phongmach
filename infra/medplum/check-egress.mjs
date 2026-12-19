#!/usr/bin/env node
// Kiểm soát egress của Medplum (T-EGR-2): thử gọi ra từ TRONG container medplum-server của một stack đang chạy.
//
//   node infra/medplum/check-egress.mjs [tên project compose]     (mặc định phongmach-medplum)
//
// Đạt khi:
//   1. host trong egress/allowlist.txt (api.pwnedpasswords.com) đi được qua proxy;
//   2. host ngoài danh sách (example.com, meta.medplum.com của kiểm tra phiên bản F7) bị proxy chặn;
//   3. gọi thẳng, không qua proxy, cũng không ra được: mạng của Medplum là internal, không chỉ dựa vào proxy;
//   4. log của proxy có dòng TCP_DENIED cho example.com và cho meta.medplum.com (do chính Medplum gọi lúc khởi động),
//      và TCP_TUNNEL cho api.pwnedpasswords.com.
// Mã thoát 1 nếu có mục không đạt. Không đăng nhập Medplum, không in bí mật.
import { spawnSync } from 'node:child_process';

const PROJECT = process.argv[2] ?? 'phongmach-medplum';
let failed = 0;

function containerOf(service) {
  const r = spawnSync('docker', ['compose', '-p', PROJECT, 'ps', '-q', service], { encoding: 'utf8' });
  const id = r.stdout.trim();
  if (!id) {
    console.error(`✗ Không thấy container ${service} của project ${PROJECT} (stack chưa chạy?)`);
    process.exit(1);
  }
  return id;
}

const medplum = containerOf('medplum-server');
const proxy = containerOf('egress-proxy');

// Chạy fetch bằng Node của chính image Medplum; env thêm vào (ví dụ tắt proxy) qua docker exec -e.
function fetchFromMedplum(url, env = []) {
  const code = `fetch(${JSON.stringify(url)}, { signal: AbortSignal.timeout(20000) })
    .then((r) => console.log('HTTP ' + r.status))
    .catch((e) => console.log('ERR ' + ([e.cause?.code, e.cause?.message].filter(Boolean).join(' ') || e.message)));`;
  const args = ['exec', ...env.flatMap((e) => ['-e', e]), medplum, 'node', '-e', code];
  const r = spawnSync('docker', args, { encoding: 'utf8' });
  return (r.stdout + r.stderr).trim().split('\n').pop();
}

function check(name, ok, detail) {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  —  ${detail}`);
  if (!ok) failed++;
}

const allowed = fetchFromMedplum('https://api.pwnedpasswords.com/range/21BD1');
check('host được phép đi qua proxy (api.pwnedpasswords.com)', allowed === 'HTTP 200', allowed);

for (const url of ['https://example.com/', 'https://meta.medplum.com/releases/latest.json']) {
  const r = fetchFromMedplum(url);
  check(`host ngoài danh sách bị chặn (${new URL(url).host})`, r.startsWith('ERR'), r);
}

const noProxy = ['NODE_USE_ENV_PROXY=', 'HTTPS_PROXY=', 'HTTP_PROXY='];
for (const url of ['https://api.pwnedpasswords.com/range/21BD1', 'https://example.com/']) {
  const r = fetchFromMedplum(url, noProxy);
  check(`gọi thẳng không qua proxy bị chặn (${new URL(url).host})`, r.startsWith('ERR'), r);
}

// Đọc thẳng access.log trong container: `docker logs` chỉ thấy dòng sau khi `tail -F` của entrypoint kịp chép ra stdout,
// và squid ghi dòng CONNECT lúc đường hầm đóng. Thử lại tối đa ~10 giây cho tới khi đủ các dòng cần.
const want = [['TCP_DENIED', 'example.com'], ['TCP_DENIED', 'meta.medplum.com'], ['TCP_TUNNEL', 'api.pwnedpasswords.com']];
let lines = [];
const has = (status, host) => lines.some((l) => l.includes(status) && l.includes(`${host}:443`));
for (let i = 0; i < 20; i++) {
  const log = spawnSync('docker', ['exec', proxy, 'cat', '/var/log/squid/access.log'], { encoding: 'utf8' });
  lines = (log.stdout ?? '').split('\n');
  if (want.every(([status, host]) => has(status, host))) break;
  await new Promise((r) => setTimeout(r, 500));
}
check('log proxy: TCP_DENIED example.com', has('TCP_DENIED', 'example.com'), 'access.log của squid');
check('log proxy: TCP_DENIED meta.medplum.com (kiểm tra phiên bản lúc Medplum khởi động)', has('TCP_DENIED', 'meta.medplum.com'), 'access.log của squid');
check('log proxy: TCP_TUNNEL api.pwnedpasswords.com', has('TCP_TUNNEL', 'api.pwnedpasswords.com'), 'access.log của squid');

console.log(failed ? `\n${failed} mục không đạt` : '\nĐạt: Medplum chỉ ra được host trong allowlist');
process.exit(failed ? 1 : 0);
