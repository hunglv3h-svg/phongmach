#!/usr/bin/env node
// Bài diễn tập TỰ ĐỘNG cho buổi trình diễn 10 phút (M0-6, "Ổn định khi trình diễn"), chạy trên Chromium thật
// và bản demo Docker đang phục vụ ở http://localhost:8081. Bài đi theo đúng các nhịp của kịch bản
// (docs/kich-ban-trinh-dien.md) và KHẲNG ĐỊNH từng nhịp bằng một dấu hiệu quan sát được: phần tử hiện ra,
// dữ liệu trả về, hoặc trạng thái đổi. Không chỉ "chạy cho xong".
//
//   pnpm demo:rehearsal                 (demo :8081 đang chạy; E2E_URL để trỏ chỗ khác)
//   RECORD_VIDEO=1 pnpm demo:rehearsal  (quay video bản chạy thật; in đường dẫn file)
//
// CHỈ ĐỌC + tự dọn: gọi resetQueue() ở ĐẦU và CUỐI, không tạo/ký/cấp số vào hai phòng khám demo
// (dữ liệu trộn trạng thái đã có sẵn để assert). Nhịp ngoại tuyến dùng context.setOffline(true/false),
// KHÔNG route.abort (route.abort giữ Wi-Fi còn → ứng dụng kẹt "Mất mạng" không thoát; xem báo cáo
// .agents/tasks/dieu-tra-che-do-mat-mang.md). In thời lượng từng nhịp và tổng thời lượng; khi hỏng nêu TÊN nhịp.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { chromiumPath } from './browser.mjs';

const BASE = process.env.E2E_URL ?? process.env.BASE ?? 'http://localhost:8081';
const RECORD = process.env.RECORD_VIDEO === '1' || process.env.RECORD_VIDEO === 'true';
const shots = fileURLToPath(new URL('./screenshots/', import.meta.url));
const videoDir = fileURLToPath(new URL('./video/', import.meta.url));
mkdirSync(shots, { recursive: true });
if (RECORD) mkdirSync(videoDir, { recursive: true });

const browser = await chromium.launch({ executablePath: chromiumPath() });
const context = await browser.newContext({
  viewport: { width: 1280, height: 900 },
  locale: 'vi-VN',
  ...(RECORD ? { recordVideo: { dir: videoDir, size: { width: 1280, height: 900 } } } : {}),
});
const page = await context.newPage();
const problems = [];
// Khi cố ý ngắt mạng, trình duyệt ghi lỗi tải tài nguyên vào console: đó là điều được chờ đợi, không phải lỗi ứng dụng.
let offline = false;
const expectedOffline = (text) => offline && /ERR_INTERNET_DISCONNECTED|ERR_NETWORK|Failed to fetch|net::ERR/.test(text);
page.on('console', (m) => m.type() === 'error' && !expectedOffline(m.text()) && problems.push(`console: ${m.text()}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

let beat = 0;
let beatStart = Date.now();
const started = Date.now();
/** Đóng một nhịp: in thời lượng của nhịp vừa xong. */
const ok = (msg) => {
  const ms = Date.now() - beatStart;
  console.log(`✓ ${String(++beat).padStart(2)}. ${msg}  (${ms} ms)`);
  beatStart = Date.now();
};
const shot = (name) => page.screenshot({ path: `${shots}demo-${name}.png` });

async function eventually(check, what, ms = 20_000) {
  const until = Date.now() + ms;
  for (;;) {
    const got = await check();
    if (got) return got;
    if (Date.now() > until) throw new Error(`hết thời gian chờ: ${what}`);
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** Gọi API trực tiếp bằng phiên demo (POST /api/session), cho các assert chỉ cần dữ liệu trả về. */
async function as(tenant, userId) {
  const r = await fetch(`${BASE}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant, userId }) });
  if (!r.ok) throw new Error(`đăng nhập API ${tenant}/${userId} lỗi ${r.status}`);
  const { token } = await r.json();
  return async (method, path, body) => {
    const res = await fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    return { status: res.status, json: res.headers.get('content-type')?.includes('json') ? await res.json() : undefined };
  };
}

/** Dọn dấu vết của lần chạy trước (kể cả lần hỏng giữa chừng): hủy người đang chờ bài tự tạo, kết thúc lượt khám dở.
 *  Bài này KHÔNG tạo người/cấp số/ký, nên bình thường không có gì để dọn; vẫn gọi ở đầu+cuối để không bao giờ để lại rác. */
async function resetQueue() {
  const assistant = await as('noi-tong-quat', 'noi-assistant');
  const doctor = await as('noi-tong-quat', 'noi-doctor');
  const { json } = await assistant('GET', '/api/queue');
  for (const i of json.items ?? []) {
    // Chỉ dọn thứ bài này có thể đã tạo (số tạm/đang khám dở của chính noi-doctor); giữ nguyên dữ liệu demo gốc.
    if (i.status === 'in-exam' && i.doctorUserId === 'noi-doctor' && i.local?.pending) {
      await doctor('POST', `/api/visits/${i.id}/complete`, { clientUuid: crypto.randomUUID(), exam: { vitals: {} }, diagnoses: ['J06.9'] });
    }
  }
}

/** Chụp số thứ tự + trạng thái của hàng chờ Nội để so sánh "không đổi" trước và sau khi chạy. */
async function queueFingerprint() {
  const assistant = await as('noi-tong-quat', 'noi-assistant');
  const { json } = await assistant('GET', '/api/queue');
  return (json.items ?? []).map((i) => `${i.number}:${i.status}`).join('|');
}

async function login(userId) {
  await page.goto(BASE);
  await page.getByTestId(`login-${userId}`).click();
  await page.getByTestId('search').waitFor();
}
async function logout() {
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await page.getByRole('heading', { name: /Chọn phòng khám/ }).waitFor();
}

try {
  await resetQueue();
  const before = await queueFingerprint();

  // ───────────────────────────────────────────────────── Nhịp 0: hai tenant có sẵn
  const du = await (await fetch(`${BASE}/api/session/demo-users`)).json();
  const slugs = du.tenants.map((t) => t.slug).sort();
  assert.deepEqual(slugs, ['nhi', 'noi-tong-quat'], `phải có đúng hai phòng khám demo, thực tế: ${slugs.join(', ')}`);
  ok(`hai phòng khám demo sẵn sàng: ${du.tenants.map((t) => `${t.slug} (${t.users.length} người dùng)`).join(', ')}`);

  // ───────────────────────────────────────────────────── Nhịp 1: tiếp đón + tìm bệnh nhân
  await login('noi-assistant');
  await page.getByTestId('tab-reception').click();
  await page.getByTestId('search').fill('nguyen van');
  await eventually(async () => (await page.getByTestId('result').count()) >= 2, 'tìm "nguyen van" ra ≥2 kết quả');
  const nguyenVanCount = await page.getByTestId('result').count();
  assert.ok(nguyenVanCount >= 2, `tìm "nguyen van" phải ra nhiều kết quả phân biệt được, thực tế ${nguyenVanCount}`);
  await shot('01-reception-search');
  ok(`tiếp đón: tìm "nguyen van" ra ${nguyenVanCount} kết quả phân biệt được`);

  // ───────────────────────────────────────────────────── Nhịp 1b: tìm theo 4 số cuối
  const assistantApi = await as('noi-tong-quat', 'noi-assistant');
  const anRes = (await assistantApi('GET', '/api/patients/search?q=nguyen%20van%20an')).json;
  const phone = anRes.results.find((p) => p.phone)?.phone;
  assert.ok(phone, 'phải có bệnh nhân "nguyen van an" kèm số điện thoại để thử tìm 4 số cuối');
  const last4 = phone.slice(-4);
  await page.getByTestId('search').fill(last4);
  await eventually(async () => (await page.getByTestId('result').count()) >= 1, `tìm 4 số cuối "${last4}" ra kết quả`);
  const l4api = (await assistantApi('GET', `/api/patients/search?q=${last4}`)).json;
  assert.equal(l4api.intent, 'phone-fragment', `tìm "${last4}" phải được hiểu là tìm theo đoạn số điện thoại`);
  assert.ok(l4api.results.length >= 1, 'tìm 4 số cuối phải ra kết quả');
  ok(`tiếp đón: tìm 4 số cuối "${last4}" hoạt động (intent=${l4api.intent}, ${l4api.results.length} kết quả)`);

  // ───────────────────────────────────────────────────── Nhịp 2: hàng chờ hôm nay, trạng thái trộn
  await page.getByTestId('tab-queue').click();
  await eventually(async () => (await page.getByTestId('queue-row').count()) > 0, 'hàng chờ Nội có người');
  const qApi = (await assistantApi('GET', '/api/queue')).json;
  const states = (qApi.items ?? []).map((i) => i.status);
  assert.equal(states.length, 6, `hàng chờ Nội hôm nay phải có 6 ca, thực tế ${states.length}`);
  const count = (s) => states.filter((x) => x === s).length;
  assert.equal(count('in-exam'), 1, `phải có 1 ca đang khám, thực tế ${count('in-exam')}`);
  assert.equal(count('waiting'), 3, `phải có 3 ca đang chờ, thực tế ${count('waiting')}`);
  assert.equal(count('done'), 2, `phải có 2 ca đã xong, thực tế ${count('done')}`);
  await shot('02-queue');
  ok(`hàng chờ Nội hôm nay: 6 ca trộn trạng thái (1 đang khám, 3 chờ, 2 xong)`);

  // ───────────────────────────────────────────────────── Nhịp 3: màn hình chờ
  await page.getByTestId('tab-display').click();
  await eventually(async () => (await page.locator('main').innerText()).length > 0, 'màn hình chờ hiện');
  const board = await page.locator('main').innerText();
  for (const secret of ['Nguyễn Văn An', 'Amoxicillin']) assert.ok(!board.includes(secret), `màn hình chờ không được lộ "${secret}"`);
  ok('màn hình chờ hiện số thứ tự, không lộ họ tên bệnh nhân');

  // ───────────────────────────────────────────────────── Nhịp 4: ngoại tuyến (tắt/bật mạng của trình duyệt)
  // Dùng context.setOffline (phát sự kiện offline/online của trình duyệt) — KHÔNG route.abort.
  await page.getByTestId('tab-queue').click();
  await eventually(async () => (await page.getByTestId('sync-status').getAttribute('data-online')) === 'true', 'thanh trên "Có mạng" trước khi ngắt');
  offline = true;
  await context.setOffline(true);
  await eventually(async () => (await page.getByTestId('offline-badge').count()) > 0, 'thanh trên đổi sang "Mất mạng"');
  await shot('04-offline');
  await context.setOffline(false);
  offline = false;
  await eventually(async () => (await page.getByTestId('sync-status').getAttribute('data-online')) === 'true', 'thanh trên tự về "Có mạng" sau khi bật mạng lại', 30_000);
  ok('ngoại tuyến: tắt mạng trình duyệt → "Mất mạng"; bật lại → tự về "Có mạng" (không kẹt)');

  await logout();

  // Cổng đơn thuốc, Thời gian khám và Nhật ký là của người có quyền lâm sàng/chủ phòng khám
  // (phụ tá không được đọc /api/sim/gateway — 403). Đăng nhập chủ phòng khám cho các nhịp còn lại.
  await login('noi-owner');

  // ───────────────────────────────────────────────────── Nhịp 5: liên thông (cổng đơn thuốc MÔ PHỎNG)
  await page.getByTestId('tab-gateway').click();
  await eventually(async () => (await page.getByTestId('sim-state').count()) > 0, 'màn Liên thông hiện trạng thái cổng mô phỏng');
  const simState = await page.getByTestId('sim-state').innerText();
  assert.match(simState, /đang chạy|chạy|lỗi|mất/i, 'màn Liên thông phải hiện trạng thái cổng mô phỏng');
  const simPanel = await page.getByTestId('sim-panel').innerText();
  assert.match(simPanel, /MÔ PHỎNG/, 'màn Liên thông phải có nhãn "MÔ PHỎNG" trên màn hình (cổng quốc gia chưa nối thật)');
  await shot('05-gateway');
  ok(`liên thông: cổng đơn thuốc quốc gia MÔ PHỎNG hiện nhãn + trạng thái ("${simState.trim().slice(0, 40)}")`);

  // ───────────────────────────────────────────────────── Nhịp 6: Thời gian khám + nhãn trung thực
  await page.getByTestId('tab-metrics').click();
  await page.getByTestId('metrics-row').first().waitFor();
  const ownerApi = await as('noi-tong-quat', 'noi-owner');
  const m = (await ownerApi('GET', '/api/metrics/visits?days=14')).json;
  assert.ok(m.all.visits > 0, `Metrics phòng Nội phải có lượt khám, thực tế ${m.all.visits}`);
  assert.ok(m.doctors.length > 0, 'Metrics phải có ít nhất một bác sĩ');
  assert.ok(typeof m.all.p50Seconds === 'number' && typeof m.all.p90Seconds === 'number', 'Metrics phải có p50 và p90');
  // Nhãn trung thực chỉ xuất hiện trên bản build dựng TỪ worktree; demo :8081 có thể là bản cũ.
  // Vì vậy assert mềm: nếu có nhãn thì kiểm nội dung, nếu không có thì cảnh báo (không làm hỏng bài trên :8081).
  if ((await page.getByTestId('metrics-demo-note').count()) > 0) {
    const note = await page.getByTestId('metrics-demo-note').innerText();
    assert.match(note, /mô phỏng/, 'nhãn Metrics phải nói số là dữ liệu demo mô phỏng');
  } else {
    console.log('   ⓘ nhãn "metrics-demo-note" chưa có trên bản demo :8081 (nhãn thuộc bản build từ worktree; bề mặt A kiểm riêng bằng e2e:visit).');
  }
  await shot('06-metrics');
  ok(`Thời gian khám phòng Nội (14 ngày): ${m.all.visits} lượt, p50 ${m.all.p50Seconds}s / p90 ${m.all.p90Seconds}s (số từ dữ liệu demo mô phỏng, M0-1 với bác sĩ thật chưa đo)`);

  // ───────────────────────────────────────────────────── Nhịp 7: Nhật ký truy cập (không PII)
  await page.getByTestId('tab-audit').click();
  await page.getByTestId('audit-table').waitFor();
  const audit = (await ownerApi('GET', '/api/audit?limit=100')).json;
  assert.ok(Array.isArray(audit.entries) && audit.entries.length > 0, `nhật ký phải có dòng, thực tế ${audit.entries?.length}`);
  const auditText = await page.getByTestId('audit-table').innerText();
  for (const secret of ['Nguyễn Văn An', 'Amoxicillin']) assert.ok(!auditText.includes(secret), `nhật ký không được chứa "${secret}"`);
  await shot('07-audit');
  ok(`nhật ký truy cập phòng Nội: ${audit.entries.length} dòng, không lộ tên bệnh nhân/thuốc`);

  // ───────────────────────────────────────────────────── Nhịp 8: trang "Phạm vi" (thật / mô phỏng / chưa làm)
  await page.getByTestId('tab-scope').click();
  await page.getByTestId('scope').waitFor();
  const scope = await page.getByTestId('scope').innerText();
  for (const label of ['Đã làm thật', 'Mô phỏng', 'Chưa làm ở M0', 'Chữ ký số', 'Cổng đơn thuốc quốc gia']) {
    assert.ok(scope.includes(label), `trang "Phạm vi" thiếu "${label}"`);
  }
  await shot('08-scope');
  ok('trang "Phạm vi": nêu rõ phần thật / mô phỏng (chữ ký số, cổng đơn thuốc) / chưa làm');

  await logout();

  // ───────────────────────────────────────────────────── Nhịp 9: cách ly đa tenant (phòng Nhi)
  await login('nhi-owner');
  await page.getByTestId('tab-queue').click();
  await eventually(async () => (await page.getByTestId('queue-row').count()) > 0, 'hàng chờ Nhi có người');
  const nhiApi = await as('nhi', 'nhi-owner');
  const nhiQueue = (await nhiApi('GET', '/api/queue')).json;
  assert.equal((nhiQueue.items ?? []).length, 6, `hàng chờ Nhi hôm nay phải có 6 ca, thực tế ${(nhiQueue.items ?? []).length}`);
  const nhiText = await page.locator('main').innerText();
  assert.ok(!nhiText.includes('Nguyễn Văn An'), 'phòng Nhi không được thấy bệnh nhân của phòng Nội');
  const nhiMetrics = (await nhiApi('GET', '/api/metrics/visits?days=14')).json;
  assert.ok(nhiMetrics.all.visits > 0, 'Metrics phòng Nhi phải có lượt khám');
  await shot('09-nhi');
  ok(`cách ly đa tenant: phòng Nhi có hàng chờ 6 ca riêng, Metrics ${nhiMetrics.all.visits} lượt riêng, không thấy dữ liệu phòng Nội`);

  await logout();

  // ───────────────────────────────────────────────────── Dọn + kiểm hàng chờ không đổi
  await resetQueue();
  const after = await queueFingerprint();
  assert.equal(after, before, `hàng chờ demo phải không đổi thứ tự/trạng thái sau khi chạy.\ntrước: ${before}\nsau:   ${after}`);
  ok('dọn xong: hàng chờ demo giữ nguyên thứ tự và trạng thái như trước khi chạy');

  assert.deepEqual(problems, [], `lỗi trong console:\n${problems.join('\n')}`);
  ok('không có lỗi nào trong console của trình duyệt');

  const total = Date.now() - started;
  console.log(`\nĐạt ${beat}/${beat} nhịp. Tổng thời lượng: ${total} ms (${(total / 1000).toFixed(1)} giây). Ảnh chụp: ${shots}`);

  if (RECORD) {
    const videoPath = await page.video()?.path();
    // Phải đóng context để Playwright hoàn tất ghi file video.
    await context.close();
    await browser.close();
    if (videoPath) console.log(`\n🎬 Video bản chạy thật (đi hết kịch bản): ${videoPath}`);
    else console.log('\n⚠ Không lấy được đường dẫn video dù đã bật RECORD_VIDEO. chrome-headless-shell có thể không hỗ trợ ghi video trong môi trường này — quay tay bằng công cụ ngoài.');
    process.exit(0);
  }
} catch (err) {
  const shown = await shot(`FAILED`).then(() => true, () => false);
  console.error(`\n✗ Hỏng ở nhịp ${beat + 1}\n`, err);
  console.error(shown ? `Ảnh lúc hỏng: ${shots}demo-FAILED.png` : 'Không chụp được ảnh lúc hỏng: trang hoặc trình duyệt đã đóng.');
  if (problems.length) console.error('Console:', problems.join('\n'));
  process.exitCode = 1;
} finally {
  if (!RECORD) {
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
  }
}
