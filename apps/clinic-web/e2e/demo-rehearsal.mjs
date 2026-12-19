#!/usr/bin/env node
// Bài diễn tập TỰ ĐỘNG cho buổi trình diễn 10 phút (M0-6, "Ổn định khi trình diễn"), trên Chromium thật và BẢN BUILD của giao diện.
// Bài đi hết 7 nhịp của kịch bản ở docs/ke-hoach-trien-khai.md mục 5.3 (chi tiết từng phút: docs/kich-ban-trinh-dien.md) bằng
// CHÍNH giao diện (bấm, gõ như người dùng) và KHẲNG ĐỊNH từng nhịp bằng một dấu hiệu quan sát được. Nhịp nào hỏng thì bài thoát mã 1.
//
//   pnpm demo:rehearsal     (ở gốc kho; cần stack Medplum đang chạy. Lệnh tự nạp hai phòng khám demo mới, build giao diện,
//                            chạy BFF riêng và `vite preview` ở http://127.0.0.1:4173; xem infra/demo-rehearsal.mjs)
//
// Chạy riêng bài này (đã có BFF + bản build ở E2E_URL, phòng khám Nội tổng quát + Nhi vừa nạp vào
// services/bff/.data/demo-rehearsal/tenants.json, hàng chờ chưa ai đụng; BFF chạy với cùng DEMO_REHEARSAL_ID, ít nhất 16 ký tự):
//   DEMO_REHEARSAL_ID=<mã> E2E_URL=http://127.0.0.1:4173 pnpm --filter @phongmach/clinic-web e2e:demo
//
// Bài GHI dữ liệu vào hai phòng khám mà nó đang chạy trên (cấp số, ký đơn, đồng bộ, hủy hàng chờ) nên CHỈ chạy trên cặp phòng khám
// tạm do `pnpm demo:rehearsal` vừa nạp, KHÔNG chạy trên phòng khám demo dùng chung. Bước 0 dừng bài TRƯỚC mọi lời gọi ghi (kể cả
// đăng nhập) khi: thiếu DEMO_REHEARSAL_ID, thiếu tệp phòng khám tạm ở trên, hoặc BFF sau E2E_URL không trả đúng mã đó ở
// /api/session/demo-users. Phòng khám demo dùng chung vừa nạp cũng có đúng hai slug và hàng chờ [1, 3, 2], nên chỉ kiểm slug và
// hàng chờ thì không phân biệt được.
// Ngắt mạng bằng `context.setOffline` (sự kiện offline/online thật của trình duyệt), không dừng container hay chặn cổng.
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { chromiumPath } from './browser.mjs';
import { assertOneA5Page, device, eventually, lastPrintHtml, nameTag, login as deviceLogin, prefetched, resetDemoQueue, session, setOffline, settle } from './offline-helpers.mjs';

const BASE = process.env.E2E_URL ?? 'http://127.0.0.1:4173';
const shots = fileURLToPath(new URL('./screenshots/', import.meta.url));
const planFile = fileURLToPath(new URL('../../../docs/ke-hoach-trien-khai.md', import.meta.url));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: chromiumPath() });
const problems = [];
const d = await device(browser, 'máy trình diễn', problems);
const { context, page } = d;

// Tổng cố định của bài: thêm/bớt bước hay nhịp thì sửa ở đây (và ở README, docs/kich-ban-trinh-dien.md), không để bài tự đếm rồi tự đạt.
const TOTAL_STEPS = 25;
const TOTAL_BEATS = 7;
// Tệp phòng khám tạm do `pnpm demo:rehearsal` (infra/demo-rehearsal.mjs) nạp, và mã của lần chạy đó (BFF riêng trả lại mã này).
// Thiếu một trong hai, hoặc BFF sau BASE trả mã khác, thì bước 0 dừng bài trước mọi lời gọi ghi.
const rehearsalTenants = fileURLToPath(new URL('../../../services/bff/.data/demo-rehearsal/tenants.json', import.meta.url));
const REHEARSAL_ID = process.env.DEMO_REHEARSAL_ID;
let beat = 0;
let beatStart = Date.now();
const started = Date.now();
/** Các khối đã chạy: "Chuẩn bị" rồi 7 nhịp "Kịch bản N"; mỗi khối giữ số bước và tổng thời lượng để in bảng cuối bài. */
const phases = [];
/** Đóng một bước: in thời lượng của bước vừa xong và cộng vào khối đang chạy. */
const ok = (msg) => {
  const ms = Date.now() - beatStart;
  const current = phases.at(-1);
  current.steps += 1;
  current.ms += ms;
  console.log(`✓ ${String(++beat).padStart(2)}. ${msg}  (${ms} ms)`);
  beatStart = Date.now();
};
const phase = (name) => {
  phases.push({ name, steps: 0, ms: 0 });
  console.log(`\n── ${name}`);
};
// Bật khi bước 0 đã xác nhận BASE là BFF riêng của lần diễn tập này và cặp phòng khám tạm của nó; mọi lần hủy hàng chờ đi sau đó.
let guardPassed = false;
const shot = (name) => page.screenshot({ path: `${shots}demo-${name}.png` });
const tag = nameTag();
const NEW_NAME = `Zq Diễn Tập ${tag}`;
const SYMPTOMS = `Ho khan về đêm ${tag}`;
const phone = `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
const cccd = `0011${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;

const login = (userId) => deviceLogin(d, BASE, userId);
async function logout() {
  await page.getByRole('button', { name: 'Đăng xuất' }).click();
  await page.getByRole('heading', { name: /Chọn phòng khám/ }).waitFor();
}
const resultsSettled = () => page.getByTestId('search-status').filter({ hasText: /\d+ kết quả/ }).waitFor();
async function openPatient(query, name) {
  await page.getByTestId('tab-reception').click();
  await page.getByTestId('search').fill(query);
  await resultsSettled();
  await page.getByTestId('result').filter({ hasText: name }).first().click();
  await page.getByTestId('patient-detail').filter({ hasText: name }).waitFor();
}
async function checkIn(reason) {
  await page.getByTestId('reason').fill(reason);
  await page.getByTestId('check-in').click();
  await page.getByTestId('notice').filter({ hasText: /Đã cấp số/ }).waitFor();
  return /số (\d+)/.exec(await page.getByTestId('notice').innerText())[1];
}
async function callPatient(name) {
  await page.getByTestId('tab-queue').click();
  const row = page.getByTestId('queue-row').filter({ hasText: name }).filter({ has: page.getByTestId('call') }).first();
  await row.getByTestId('call').click();
  await page.getByTestId('visit').waitFor();
}
async function pickDiagnosis(query) {
  await page.getByTestId('dx-search').fill(query);
  await page.getByTestId('dx-search-item').first().waitFor();
  await page.getByTestId('dx-search').press('Enter');
}
async function ackAll(text) {
  const reasons = page.getByTestId('ack-reason');
  for (let i = 0; i < (await reasons.count()); i++) await reasons.nth(i).fill(text);
}
/** Số giây đồng hồ phiên khám đang hiện trên màn khám ("m:ss" hoặc "h:mm:ss"); -1 nếu không đọc được. */
async function timerSeconds() {
  const m = /(?:(\d+):)?(\d+):(\d\d)/.exec(await page.getByTestId('visit-timer').innerText());
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : -1;
}
const syncedAll = () => page.locator('[data-testid="sync-status"][data-pending="0"]').waitFor({ state: 'attached', timeout: 30_000 });
// Khung in gắn vào trang trước, `print()` gọi sau khi khung tải xong VÀ kho trên máy hết thao tác đang dở (src/print.ts,
// whileLocalStoreQuiet), nên lúc bài thấy khung in thì lần in đó có thể chưa được ghi: chờ đủ `min` lần rồi mới kiểm.
const printedAtZero = async (min) => {
  const atPrint = await settle(() => page.evaluate(() => window.__idb.atPrint), (a) => a.length >= min, 10_000);
  assert.ok(atPrint.length >= min, `phải đo được ≥ ${min} lần in, thực tế ${JSON.stringify(atPrint)}`);
  assert.ok(atPrint.every((n) => n === 0), `mọi lần in phải không còn yêu cầu IndexedDB đang dở, thực tế ${JSON.stringify(atPrint)}`);
};

try {
  // ───────────────────────────────────────────────────── Nhịp 0: hai phòng khám demo, hàng chờ có sẵn
  phase('Chuẩn bị: hai phòng khám demo (dữ liệu giả)');
  // Các khẳng định này đi TRƯỚC mọi lời gọi ghi (đăng nhập, cấp số, hủy hàng chờ): chỉ một GET không xác thực tới BASE.
  assert.ok(REHEARSAL_ID, 'thiếu DEMO_REHEARSAL_ID: chạy bài này qua `pnpm demo:rehearsal`, không chạy thẳng vào phòng khám demo dùng chung');
  assert.ok(existsSync(rehearsalTenants), `không có tệp phòng khám tạm ${rehearsalTenants}: chạy bài này qua \`pnpm demo:rehearsal\``);
  const demoUsers = await (await fetch(`${BASE}/api/session/demo-users`)).json();
  assert.equal(demoUsers.rehearsal, REHEARSAL_ID, `BFF sau ${BASE} không phải BFF riêng của lần diễn tập này (mã không khớp): không đụng vào hàng chờ của nó`);
  const slugs = demoUsers.tenants.map((t) => t.slug).sort();
  assert.deepEqual(slugs, ['nhi', 'noi-tong-quat'], `phải có đúng hai phòng khám demo, thực tế: ${slugs.join(', ')}`);
  const assistant0 = await session(BASE, 'noi-tong-quat', 'noi-assistant');
  const seeded = (await assistant0('GET', '/api/queue')).items ?? [];
  const states = seeded.map((i) => i.status);
  const count = (s) => states.filter((x) => x === s).length;
  assert.equal(states.length, 6, `hàng chờ Nội hôm nay phải có 6 ca, thực tế ${states.length}`);
  assert.deepEqual([count('in-exam'), count('waiting'), count('done')], [1, 3, 2], `hàng chờ Nội phải trộn 1 đang khám, 3 chờ, 2 xong, thực tế ${JSON.stringify(states)}`);
  guardPassed = true;
  // Bắt đầu kịch bản từ hàng chờ trống để số thứ tự và thứ tự gọi do chính bài này tạo ra.
  await resetDemoQueue(BASE);
  ok(`BFF riêng của lần diễn tập này (mã khớp); hai phòng khám demo (${demoUsers.tenants.map((t) => t.slug).join(', ')}); hàng chờ Nội có sẵn 6 ca trộn (1 đang khám, 3 chờ, 2 xong), đã dọn để bắt đầu kịch bản`);

  // ───────────────────────────────────────────────────── Nhịp 1 (kịch bản mục 1): tiếp đón, tìm, cấp số, màn hình chờ
  phase('Kịch bản 1 — Phụ tá tìm bệnh nhân, cấp số, màn hình chờ cập nhật');
  await login('noi-assistant');
  await page.getByTestId('tab-reception').click();
  await page.getByTestId('search').fill('nguyen van');
  await resultsSettled();
  const nguyenVan = await page.getByTestId('result').count();
  assert.ok(nguyenVan >= 2, `tìm "nguyen van" phải ra nhiều kết quả phân biệt được, thực tế ${nguyenVan}`);
  await openPatient('nguyen van an', 'Nguyễn Văn An');
  assert.match(await page.getByTestId('allergies').innerText(), /Penicillin/, 'bệnh nhân demo có dị ứng penicillin');
  const anNumber = await checkIn('Đau họng 2 ngày');
  ok(`gõ "nguyen van" ra ${nguyenVan} kết quả; "nguyen van an" ra bệnh nhân, thấy dị ứng Penicillin, cấp số ${anNumber}`);

  const phoneOfAn = ((await assistant0('GET', '/api/patients/search?q=nguyen%20van%20an')).results ?? []).find((p) => p.phone)?.phone;
  assert.ok(phoneOfAn, 'phải có bệnh nhân "nguyen van an" kèm số điện thoại để thử tìm 4 số cuối');
  const last4 = phoneOfAn.slice(-4);
  await page.getByTestId('tab-reception').click();
  await page.getByTestId('search').fill(last4);
  await resultsSettled();
  assert.ok((await page.getByTestId('result').count()) >= 1, `tìm 4 số cuối "${last4}" phải ra kết quả`);
  const byLast4 = await assistant0('GET', `/api/patients/search?q=${last4}`);
  assert.equal(byLast4.intent, 'phone-fragment', `"${last4}" phải được hiểu là tìm theo đoạn số điện thoại`);
  ok(`tìm theo 4 số cuối "${last4}": ${byLast4.results.length} kết quả (intent=${byLast4.intent})`);

  await openPatient('tran thi', 'Trần Thị Bình');
  // Ưu tiên "đã hẹn" do hệ thống tự gắn khi có lịch hẹn hôm nay (T-APPT), không chọn tay. Phòng khám tạm của bài chưa có lịch nào.
  const appt = page.getByTestId('patient-appointments');
  await appt.getByTestId('appt-new').or(appt.getByTestId('appt-form')).first().waitFor();
  if ((await appt.getByTestId('appt-form').count()) === 0) await appt.getByTestId('appt-new').click();
  await appt.getByTestId('appt-day').fill((await assistant0('GET', '/api/appointments?day=2026-01-01')).today);
  await appt.getByTestId('appt-time').fill('23:30');
  await appt.getByTestId('appt-submit').click();
  await appt.getByTestId('appt-notice').waitFor();
  const binhNumber = await checkIn('Hắt hơi, ngạt mũi');
  await page.getByTestId('tab-queue').click();
  const waitingRows = page.getByTestId('waiting').getByTestId('queue-row');
  // Chờ CẢ HAI dòng có mặt rồi mới so vị trí: thiếu một dòng thì findIndex trả -1 và phép so sánh đỗ sai.
  await waitingRows.filter({ hasText: 'Trần Thị Bình' }).first().waitFor();
  await waitingRows.filter({ hasText: 'Nguyễn Văn An' }).first().waitFor();
  const waiting = await waitingRows.allInnerTexts();
  const binhAt = waiting.findIndex((t) => t.includes('Trần Thị Bình'));
  const anAt = waiting.findIndex((t) => t.includes('Nguyễn Văn An'));
  assert.ok(binhAt >= 0 && anAt >= 0, `hàng chờ phải có cả Trần Thị Bình và Nguyễn Văn An, thực tế ${JSON.stringify(waiting)}`);
  assert.ok(binhAt < anAt, 'người đã hẹn được gọi trước dù đến sau');
  assert.equal(await page.getByTestId('call').count(), 0, 'phụ tá không có nút "Gọi vào khám"');
  ok(`hàng chờ: số ${binhNumber} (đã hẹn) đứng trước số ${anNumber} (thường)`);

  await page.getByTestId('tab-display').click();
  await page.getByTestId('display-cell').first().waitFor();
  const board = await page.getByTestId('display').innerText();
  assert.match(board, /N\.V\.A/);
  assert.ok(!/Nguyễn|Trần/.test(board), 'màn hình chờ không được có họ tên đầy đủ');
  await shot('01-display');
  ok('màn hình chờ cập nhật: chỉ số thứ tự và chữ cái đầu (N.V.A), không có họ tên');

  // ───────────────────────────────────────────────────── Nhịp 2 (mục 2): bác sĩ khám một trang, kê đơn có quy tắc, Ký & In
  phase('Kịch bản 2 — Bác sĩ khám một trang, cảnh báo, Ký & In, A5 + QR, đồng hồ phiên khám');
  await logout();
  await login('noi-doctor');
  // Mốc trước khi bấm "Gọi vào khám": máy chủ ghi giờ mở hồ sơ SAU mốc này, nên phiên khám máy chủ đo không dài hơn từ đây tới lúc ký.
  const examStart = Date.now();
  await callPatient('Nguyễn Văn An');
  assert.match(await page.getByTestId('visit-timer').innerText(), /\d+:\d\d/);
  assert.match(await page.getByTestId('allergies').innerText(), /Penicillin/);
  assert.equal(await page.getByTestId('exam-reason').inputValue(), 'Đau họng 2 ngày', 'lý do khám lấy từ lúc cấp số');
  await page.getByTestId('vital-temperatureC').fill('38,5');
  await page.getByTestId('vital-pulse').fill('96');
  await page.getByTestId('exam-symptoms').fill('Đau họng, sốt nhẹ, không ho');
  await pickDiagnosis('viem hong');
  assert.match(await page.getByTestId('dx-selected').innerText(), /J02\.9/);
  ok('bác sĩ mở hồ sơ: đồng hồ phiên khám chạy, thấy dị ứng; gõ tắt "viem hong" chọn bằng bàn phím ra J02.9');

  await page.getByTestId('template').selectOption('viem-hong-cap');
  await page.getByTestId('line').first().waitFor();
  await page.getByTestId('drug-search').fill('paracetamol 250');
  await page.getByTestId('drug-search-item').first().waitFor();
  await page.getByTestId('drug-search').press('Enter');
  const sachet = page.locator('[data-testid=line][data-drug="PARACETAMOL-250-MG-GOI"]');
  await sachet.getByTestId('line-perDose').fill('1');
  await sachet.getByTestId('line-timesPerDay').fill('3');
  await sachet.getByTestId('line-days').fill('3');
  await sachet.getByTestId('line-quantity').fill('9');
  const rules = await page.getByTestId('rule').evaluateAll((els) => els.map((e) => e.getAttribute('data-rule')));
  assert.ok(rules.includes('allergy'), `cảnh báo dị ứng (cố ý), có: ${rules}`);
  assert.ok(rules.includes('duplicate-ingredient'), `cảnh báo trùng hoạt chất (cố ý), có: ${rules}`);
  assert.equal(await page.getByTestId('sign').isDisabled(), true, 'chưa xác nhận thì không ký được');
  await shot('02-warnings');
  ok('đơn mẫu viêm họng + paracetamol hai dạng: cảnh báo dị ứng penicillin và trùng hoạt chất; "Ký & In" bị khóa');

  // Sửa: giảm số ngày dùng gói paracetamol, rồi xác nhận lý do vẫn kê (lý do 2 ký tự không đủ).
  await sachet.getByTestId('line-days').fill('2');
  await sachet.getByTestId('line-quantity').fill('6');
  const reasons = page.getByTestId('ack-reason');
  assert.ok((await reasons.count()) >= 2);
  await reasons.nth(0).fill('ok');
  assert.equal(await page.getByTestId('sign').isDisabled(), true, 'lý do quá ngắn không đủ');
  await ackAll('Đã dùng nhiều lần, dung nạp tốt');
  assert.equal(await page.getByTestId('sign').isDisabled(), false);
  ok('sửa đơn (giảm số ngày gói paracetamol), nhập lý do vẫn kê thì mở khóa "Ký & In"');

  await page.locator('[data-testid="draft-saved"][data-dirty="false"]').waitFor();
  // Đồng hồ trên màn khám đếm từ giờ máy chủ ghi lúc mở hồ sơ. Chờ nó qua 0:01 rồi mới ký: vừa thấy đồng hồ thật sự chạy, vừa bảo
  // đảm phiên khám dài ≥ 1 giây theo đồng hồ máy chủ (trình duyệt và BFF cùng một máy). Máy chủ làm tròn tới giây, nên bài bấm
  // nhanh hơn 0,5 giây thì ra "0 giây" (run 48977641011 lần 2, xem .agents/tasks/phongmach-outbox-resend-2026-12-12/flake2-diagnosis.md).
  await eventually(async () => (await timerSeconds()) >= 1, 'đồng hồ phiên khám trên màn khám phải chạy qua 0:01');
  const completed = page.waitForResponse((r) => /\/api\/visits\/.+\/complete/.test(r.url()) && r.request().method() === 'POST');
  await page.getByTestId('sign').click();
  const res = await completed;
  assert.equal(res.status(), 201);
  const signed = await res.json();
  await page.getByTestId('sign-result').waitFor();
  assert.match(await page.getByTestId('rx-code').innerText(), /^PM-\d{6}-[0-9A-Z]{6}$/);
  assert.ok(signed.prescription.acknowledgements.length >= 2, 'lý do xác nhận được lưu cùng đơn');
  const seconds = Number(/\((\d+) giây/.exec(await page.getByTestId('visit-seconds').innerText())[1]);
  assert.equal(seconds, signed.visit.visitSeconds, 'số giây trên màn hình là số máy chủ đo (trong kết quả ký)');
  const upper = Math.ceil((Date.now() - examStart) / 1000);
  assert.ok(seconds >= 1 && seconds <= upper, `phiên khám máy chủ đo phải từ 1 tới ${upper} giây (từ lúc bấm "Gọi vào khám" tới giờ), thực tế ${seconds}`);
  const frame = page.frameLocator('iframe[data-testid="print-frame"]');
  await frame.locator('svg').first().waitFor({ state: 'attached' });
  const printed = await frame.locator('body').innerText();
  assert.ok(printed.includes(signed.prescription.code) && printed.includes('BẢN MÔ PHỎNG') && printed.includes('Nguyễn Văn An'), 'đơn in có mã đơn, nhãn mô phỏng, tên bệnh nhân');
  await assertOneA5Page(context, await lastPrintHtml(page), `${shots}demo-03-print-a5.png`);
  await printedAtZero(1);
  await shot('03-signed');
  ok(`Ký & In: mã đơn ${signed.prescription.code}, đồng hồ phiên khám ${seconds} giây, in A5 có mã QR (SVG) và nhãn mô phỏng, PDF đúng 1 trang A5`);

  // Nút Zalo là MÔ PHỎNG: chỉ mở bản xem trước, không gửi gì.
  await page.getByTestId('zalo-open').click();
  await page.getByTestId('zalo-preview').waitFor();
  assert.equal(await page.getByTestId('zalo-simulated').innerText(), 'MÔ PHỎNG: không có tin nhắn nào được gửi');
  const zaloText = await page.getByTestId('zalo-preview').innerText();
  for (const secret of ['Amoxicillin', 'J02', 'Viêm họng', 'Penicillin', phoneOfAn]) assert.ok(!zaloText.includes(secret), `bản xem trước Zalo không được có "${secret}"`);
  await page.getByTestId('zalo-close').click();
  await page.getByTestId('zalo-preview').waitFor({ state: 'detached' });
  ok('"Gửi đơn qua Zalo" là MÔ PHỎNG: có nhãn "không có tin nhắn nào được gửi", không thuốc/chẩn đoán/số điện thoại đầy đủ');

  // ───────────────────────────────────────────────────── Nhịp 3 (mục 3): liên thông, chèn lỗi cổng, tự thử lại
  phase('Kịch bản 3 — Liên thông: đã gửi; chèn lỗi cổng, chờ gửi, tự thử lại, không mất đơn (cổng MÔ PHỎNG)');
  await page.getByTestId('gateway-status').filter({ hasText: 'Đã gửi' }).waitFor({ timeout: 20_000 });
  assert.match(await page.getByTestId('gateway-status').innerText(), /SIM-[0-9A-F]{10}/);
  ok('liên thông: đơn tự chuyển "Đã ký" → "Đã gửi" kèm mã quốc gia mô phỏng (SIM-…)');

  await page.getByTestId('back-to-queue').click();
  await page.getByTestId('queue-row').filter({ hasText: 'Nguyễn Văn An' }).filter({ hasText: 'Đã xong' }).first().waitFor();
  await page.getByTestId('tab-gateway').click();
  await page.getByTestId('sim-panel').waitFor();
  assert.match(await page.getByTestId('sim-panel').innerText(), /MÔ PHỎNG/, 'bảng điều khiển cổng phải có nhãn MÔ PHỎNG');
  await page.getByTestId('sim-down').click();
  await page.getByTestId('sim-state').filter({ hasText: 'mất kết nối' }).waitFor();
  await shot('04-gateway-down');
  ok('màn "Liên thông": bảng điều khiển có nhãn MÔ PHỎNG; chèn lỗi "Mất kết nối cổng"');

  await callPatient('Trần Thị Bình');
  await page.getByTestId('repeat').first().click();
  await page.getByTestId('line').first().waitFor();
  assert.match(await page.getByTestId('dx-selected').innerText(), /J30\.4/);
  await page.getByTestId('exam-symptoms').fill('Hắt hơi từng cơn, ngạt mũi');
  assert.equal(await page.getByTestId('sign').isDisabled(), false);
  await page.getByTestId('sign').click();
  await page.getByTestId('sign-result').waitFor();
  await page.getByTestId('gateway-status').filter({ hasText: 'Chờ gửi lại' }).waitFor({ timeout: 20_000 });
  assert.match(await page.getByTestId('gateway-status').innerText(), /không phản hồi/);
  await shot('05-gateway-retry');
  ok('"Kê lại đơn này" một nút rồi ký khi cổng lỗi: đơn đã ký vẫn lưu, hiện "Chờ gửi lại" kèm lý do (không mất đơn)');

  await page.getByTestId('back-to-queue').click();
  await page.getByTestId('tab-gateway').click();
  await page.getByTestId('pending-row').first().waitFor();
  await page.getByTestId('sim-up').click();
  await page.getByTestId('pending-empty').waitFor({ timeout: 60_000 });
  ok('bật lại cổng: đơn chờ TỰ gửi được (không bấm gì), danh sách "Đơn chưa gửi được" trống');

  // ───────────────────────────────────────────────────── Nhịp 4 (mục 4): ngắt mạng giữa buổi khám, một máy, bác sĩ tự tiếp đón
  phase('Kịch bản 4 — Ngắt mạng giữa buổi khám: tiếp đón, khám, kê đơn, in; bật lại, đồng bộ, không trùng (một máy)');
  await page.getByTestId('tab-reception').click();
  await page.getByTestId('search').fill('nguyen van an');
  await resultsSettled();
  await page.getByTestId('result').filter({ hasText: 'Nguyễn Văn An' }).first().click();
  await page.getByTestId('patient-detail').filter({ hasText: 'Nguyễn Văn An' }).waitFor();
  await page.getByTestId('check-in').click();
  const anNumber2 = Number(/số (\d+)/.exec(await page.getByTestId('notice').filter({ hasText: /Đã cấp số/ }).innerText())[1]);
  await page.getByTestId('tab-queue').click();
  // Màn hàng chờ vẽ ngay từ ảnh chụp trên máy (có thể đã cũ: số đầu tiên của An còn "chờ") gộp với lượt vừa cấp, rồi vẽ lại khi
  // GET /api/queue về. Vì vậy chờ đúng dòng của số vừa cấp, rồi chờ "Đang chờ" chỉ còn MỘT dòng của An: lượt khám xong ở nhịp 2
  // không được quay lại hàng chờ (run 48977641011 lần 1, xem .agents/tasks/phongmach-outbox-resend-2026-12-12/flake2-diagnosis.md).
  const anWaiting = page.getByTestId('waiting').getByTestId('queue-row').filter({ hasText: 'Nguyễn Văn An' });
  await anWaiting.and(page.locator(`[data-number="${anNumber2}"]`)).waitFor();
  await eventually(async () => (await anWaiting.count()) === 1, `"Đang chờ" chỉ còn một dòng của Nguyễn Văn An (số ${anNumber2}); số ${anNumber} đã khám xong`);
  await prefetched(page);
  ok(`có mạng: cấp số ${anNumber2}; máy đã nạp trước hàng chờ và hồ sơ vào bộ đệm mã hóa`);

  await setOffline(d, true);
  await page.getByTestId('offline-badge').waitFor();
  await page.getByTestId('tab-reception').click();
  await page.getByTestId('search').fill('nguyen van an');
  await resultsSettled();
  assert.match(await page.getByTestId('search-status').innerText(), /Mất mạng: chỉ tìm trong \d+ hồ sơ trên máy này/);
  await page.getByTestId('result').filter({ hasText: 'Nguyễn Văn An' }).first().click();
  await page.getByTestId('from-cache').waitFor();
  assert.match(await page.getByTestId('allergies').innerText(), /Penicillin/, 'dị ứng đã nạp trước vẫn hiện khi mất mạng');
  ok('ngắt mạng: thanh trên đổi "Mất mạng"; tìm trong bộ đệm trên máy, vẫn thấy dị ứng Penicillin');

  await page.getByTestId('search').fill(NEW_NAME);
  await resultsSettled();
  await page.getByTestId('new-patient').click();
  await page.getByTestId('f-phone').fill(phone);
  await page.getByTestId('f-cccd').fill(cccd);
  await page.getByTestId('f-birth').fill('1990-05-17');
  await page.getByTestId('f-gender').selectOption('female');
  await page.getByTestId('f-submit').click();
  await page.getByTestId('notice').filter({ hasText: /Mất mạng: đã tạo bệnh nhân trên máy này/ }).waitFor();
  await page.getByTestId('check-in').click();
  const tentativeText = await page.getByTestId('notice').filter({ hasText: /\(tạm\)/ }).innerText();
  const tentative = Number(/số (\d+) \(tạm\)/.exec(tentativeText)[1]);
  assert.ok(tentative > anNumber2, `số tạm ${tentative} phải lớn hơn số máy đã biết ${anNumber2}`);
  ok(`mất mạng: tạo "${NEW_NAME}" và cấp số ${String(tentative).padStart(3, '0')} (tạm)`);

  await page.getByTestId('tab-queue').click();
  await page.getByTestId('queue-offline').waitFor();
  const row = page.getByTestId('queue-row').filter({ hasText: NEW_NAME });
  assert.equal(await row.getAttribute('data-tentative'), 'true');
  await row.getByTestId('call').click();
  await page.getByTestId('visit').waitFor();
  await page.getByTestId('opened-offline').waitFor();
  await page.getByTestId('exam-symptoms').fill(SYMPTOMS);
  await pickDiagnosis('viem hong');
  await page.getByTestId('template').selectOption('viem-hong-cap');
  await page.getByTestId('line').first().waitFor();
  const offlineRules = await page.getByTestId('rule').evaluateAll((els) => els.map((e) => e.getAttribute('data-rule')));
  assert.ok(offlineRules.includes('allergy-unknown'), `phải đòi xác nhận "chưa rõ dị ứng", có: ${offlineRules}`);
  await ackAll('Đã hỏi bệnh nhân trực tiếp, không dị ứng thuốc');
  await page.locator('[data-testid="draft-saved"][data-dirty="false"]').waitFor();
  const framesBefore = await page.locator('iframe[data-testid="print-frame"]').count();
  await page.getByTestId('sign').click();
  await page.getByTestId('offline-sign-result').waitFor();
  const code = await page.getByTestId('rx-code').innerText();
  assert.match(code, /^PM-\d{6}-[0-9A-Z]{6}$/);
  await page.locator('iframe[data-testid="print-frame"]').nth(framesBefore).waitFor({ state: 'attached' });
  const offlineHtml = await lastPrintHtml(page);
  for (const part of ['KÝ KHI MẤT MẠNG', code, NEW_NAME, '<svg']) assert.ok(offlineHtml.includes(part), `trang in phải có "${part}"`);
  await assertOneA5Page(context, offlineHtml, `${shots}demo-06-print-a5-offline.png`);
  await printedAtZero(2);
  assert.equal(await page.getByTestId('offline-sync-state').getAttribute('data-status'), 'pending');
  await shot('06-offline-signed');
  ok(`mất mạng: khám và ký ngay trên máy, mã đơn ${code}, in A5 có nhãn "KÝ KHI MẤT MẠNG" và mã QR, PDF đúng 1 trang`);

  await setOffline(d, false);
  d.expected = undefined;
  await syncedAll();
  await page.locator('[data-testid="offline-sync-state"][data-status="done"]').waitFor();
  const doctorApi = await session(BASE, 'noi-tong-quat', 'noi-doctor');
  const found = (await doctorApi('GET', `/api/patients/search?q=${encodeURIComponent(NEW_NAME)}`)).results;
  assert.equal(found.length, 1, `đúng một bệnh nhân "${NEW_NAME}" trên máy chủ, thực tế ${found.length}`);
  const visits = (await doctorApi('GET', `/api/patients/${found[0].id}/visits?limit=10`)).visits;
  assert.equal(visits.length, 1, `đúng một lượt khám, thực tế ${visits.length}`);
  assert.equal(visits[0].prescription.code, code, 'mã đơn trên máy chủ trùng mã đã in');
  const synced = (await doctorApi('GET', '/api/queue')).items.find((i) => i.patientName === NEW_NAME);
  assert.equal(synced.number, tentative, 'máy chủ giữ số tạm');
  assert.equal(synced.status, 'done');
  await shot('07-synced');
  ok(`bật mạng: tự đồng bộ hết; máy chủ có đúng 1 bệnh nhân, 1 lượt khám, 1 đơn mã ${code}, giữ số ${tentative} (không mất, không trùng)`);

  await page.getByTestId('back-to-queue').click();
  await resetDemoQueue(BASE);

  // ───────────────────────────────────────────────────── Nhịp 5 (mục 5): cách ly + nhật ký truy cập
  phase('Kịch bản 5 — Cách ly: phòng khám B không thấy bệnh nhân của A; nhật ký truy cập của A');
  await logout();
  await login('noi-owner');
  await page.getByTestId('tab-audit').click();
  await page.getByTestId('audit-table').waitFor();
  const audit = await page.getByTestId('audit-table').innerText();
  for (const label of ['Cho vào hàng chờ', 'Mở hồ sơ khám', 'Kết thúc khám / ký đơn', 'In đơn thuốc', 'Gửi đơn lên cổng', 'Chỉnh cổng mô phỏng']) assert.ok(audit.includes(label), `thiếu "${label}" trong nhật ký`);
  for (const secret of ['Nguyễn Văn An', 'Trần Thị Bình', NEW_NAME, 'Amoxicillin', 'Cetirizin', 'J02', SYMPTOMS]) assert.ok(!audit.includes(secret), `nhật ký không được chứa "${secret}"`);
  await shot('08-audit');
  ok('nhật ký truy cập của phòng Nội cho biết ai đã mở hồ sơ, ký, in, gửi cổng; không chứa tên bệnh nhân, thuốc, chẩn đoán');

  await logout();
  await login('nhi-owner');
  await page.getByTestId('tab-queue').click();
  await eventually(async () => (await page.getByTestId('queue-row').count()) > 0, 'hàng chờ Nhi có người');
  const nhiQueue = await page.locator('main').innerText();
  for (const foreign of ['Nguyễn Văn An', 'Trần Thị Bình', NEW_NAME]) assert.ok(!nhiQueue.includes(foreign), `phòng Nhi không được thấy "${foreign}" của phòng Nội`);
  const nhiApi = await session(BASE, 'nhi', 'nhi-owner');
  assert.equal((await nhiApi('GET', `/api/patients/search?q=${encodeURIComponent(NEW_NAME)}`)).results.length, 0, 'phòng Nhi tìm không ra bệnh nhân của phòng Nội');
  assert.equal(((await nhiApi('GET', '/api/queue')).items ?? []).length, 6, 'phòng Nhi có hàng chờ riêng 6 ca');
  await page.getByTestId('tab-gateway').click();
  await page.getByTestId('sim-state').filter({ hasText: 'đang chạy' }).waitFor();
  await shot('09-nhi');
  ok('đăng nhập phòng Nhi: hàng chờ riêng 6 ca, không thấy bệnh nhân của phòng Nội (giao diện và tìm kiếm); cổng mô phỏng độc lập');

  // ───────────────────────────────────────────────────── Nhịp 6 (mục 6): số đo thật của phiên khám
  phase('Kịch bản 6 — Số đo: thời gian phiên khám (kèm nhãn dữ liệu demo mô phỏng)');
  await logout();
  await login('noi-owner');
  await page.getByTestId('tab-metrics').click();
  await page.getByTestId('metrics-row').first().waitFor();
  const metricsText = await page.getByTestId('metrics-table').innerText();
  assert.match(metricsText, /giây/);
  const note = await page.getByTestId('metrics-demo-note').innerText();
  assert.match(note, /mô phỏng/, 'màn "Thời gian khám" phải có nhãn nói số đang xem là dữ liệu demo mô phỏng');
  assert.match(note, /M0-1/, 'nhãn phải nhắc rõ mốc M0-1 (bác sĩ thật) chưa đo');
  const ownerApi = await session(BASE, 'noi-tong-quat', 'noi-owner');
  const m = await ownerApi('GET', '/api/metrics/visits?days=14');
  assert.ok(m.all.visits > 0 && m.doctors.length > 0, `Metrics phòng Nội phải có lượt khám và bác sĩ, thực tế ${m.all.visits} lượt`);
  assert.ok(typeof m.all.p50Seconds === 'number' && typeof m.all.p90Seconds === 'number', 'Metrics phải có p50 và p90');
  await shot('10-metrics');
  ok(`Thời gian khám phòng Nội (14 ngày): ${m.all.visits} lượt, p50 ${m.all.p50Seconds}s / p90 ${m.all.p90Seconds}s, kèm nhãn "dữ liệu demo mô phỏng, M0-1 với bác sĩ thật chưa đo"`);
  console.log('   ⓘ Chi phí hạ tầng trên mỗi phòng khám theo số đo: không có màn hình trong ứng dụng; người trình bày đọc từ mục 8 của docs/ke-hoach-trien-khai.md (không tự động hóa được).');

  // ───────────────────────────────────────────────────── Nhịp 7 (mục 7): trang "Phạm vi" + gói bằng chứng
  phase('Kịch bản 7 — Gói bằng chứng: trang "Phạm vi" (thật / mô phỏng / chưa làm), T1–T10');
  await page.getByTestId('tab-scope').click();
  await page.getByTestId('scope').waitFor();
  const scope = await page.getByTestId('scope').innerText();
  for (const label of ['Đã làm thật', 'Mô phỏng', 'Chưa làm ở M0', 'Chữ ký số', 'Cổng đơn thuốc quốc gia', 'Ngoại tuyến']) assert.ok(scope.includes(label), `trang "Phạm vi" thiếu "${label}"`);
  const scopeBlock = async (name) => (await page.getByTestId('scope').locator(`section[aria-label="${name}"] li`).allInnerTexts()).map((t) => t.trim());
  const simulated = await scopeBlock('Mô phỏng (có nhãn trên màn hình)');
  const missing = await scopeBlock('Chưa làm ở M0');
  assert.ok(simulated.some((t) => /chữ ký số/i.test(t)) && simulated.some((t) => /cổng đơn thuốc/i.test(t)) && simulated.some((t) => /zalo/i.test(t)), 'ký số, cổng đơn thuốc, Zalo phải ở khối "Mô phỏng"');
  assert.equal(missing.filter((t) => /M0-1/.test(t) && /chưa đo/.test(t)).length, 1, 'khối "Chưa làm ở M0" phải có đúng một dòng M0-1 chưa đo');
  const bannerText = await page.locator('.demo-banner').innerText();
  assert.match(bannerText, /Mô phỏng/, 'dải nhãn đầu màn hình phải nêu phần mô phỏng');
  await shot('11-scope');
  ok('trang "Phạm vi" và dải nhãn: ký số, cổng đơn thuốc, Zalo ở "Mô phỏng"; M0-1 (3 bác sĩ thật) ở "Chưa làm"');

  const plan = existsSync(planFile) ? readFileSync(planFile, 'utf8') : '';
  for (let n = 1; n <= 10; n++) assert.match(plan, new RegExp(`^\\| T${n} \\|`, 'm'), `docs/ke-hoach-trien-khai.md thiếu dòng tiêu chí T${n}`);
  ok('gói bằng chứng: bảng tiêu chí T1–T10 có trong docs/ke-hoach-trien-khai.md');
  console.log('   ⓘ Thư cam kết, rủi ro và phương án B là tài liệu do người trình bày đưa ra; bài này không kiểm được nội dung của chúng.');

  await logout();
  await resetDemoQueue(BASE);
  assert.deepEqual(problems, [], `lỗi trong console:\n${problems.join('\n')}`);
  ok('không có lỗi nào trong console của trình duyệt (ngoài lỗi tải do cố ý ngắt mạng)');

  const beats = phases.filter((p) => /^Kịch bản \d/.test(p.name));
  assert.equal(beat, TOTAL_STEPS, `bài phải đi đủ ${TOTAL_STEPS} bước, thực tế ${beat}`);
  assert.deepEqual(beats.map((p) => Number(/^Kịch bản (\d+)/.exec(p.name)[1])), Array.from({ length: TOTAL_BEATS }, (_, i) => i + 1), `bài phải đi đủ ${TOTAL_BEATS} nhịp theo thứ tự`);
  assert.ok(phases.every((p) => p.steps > 0), 'nhịp nào cũng phải có ít nhất một bước');
  const total = Date.now() - started;
  console.log('\nThời lượng từng nhịp:');
  for (const p of phases) console.log(`  ${(p.ms / 1000).toFixed(1).padStart(6)} giây  ${String(p.steps).padStart(2)} bước  ${p.name.split(' — ')[0]}`);
  console.log(`\nĐạt ${TOTAL_STEPS}/${TOTAL_STEPS} bước (đủ ${TOTAL_BEATS} nhịp của kịch bản 5.3) trên ${BASE}. Tổng thời lượng: ${total} ms (${(total / 1000).toFixed(1)} giây). Ảnh chụp: ${shots}`);
} catch (err) {
  await shot('FAILED').catch(() => {});
  console.error(`\n✗ Hỏng ở bước ${beat + 1}\n`, err);
  console.error(`Ảnh lúc hỏng: ${shots}demo-FAILED.png`);
  if (problems.length) console.error('Console:', problems.join('\n'));
  process.exitCode = 1;
} finally {
  try {
    await context.setOffline(false);
    // Chỉ dọn khi bước 0 đã xác nhận BASE là BFF riêng của lần diễn tập này (mã, tệp phòng khám tạm, slug, hàng chờ): bài chạy nhầm
    // vào phòng khám demo dùng chung (E2E_URL sai) thì không hủy hàng chờ của người khác.
    if (guardPassed && existsSync(rehearsalTenants)) await resetDemoQueue(BASE);
    else console.error('Không dọn hàng chờ: bước 0 chưa xác nhận BFF và cặp phòng khám tạm của pnpm demo:rehearsal.');
  } catch {
    // bỏ qua
  }
  await browser.close().catch(() => {});
}
