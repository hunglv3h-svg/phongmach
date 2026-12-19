#!/usr/bin/env node
// Kiểm thử giao diện đầu-cuối của M0-S2 trên Chromium thật: hàng chờ, khám một trang, kê đơn có cảnh báo,
// ký & in A5, liên thông (cổng mô phỏng chèn lỗi, tự thử lại), số đo thời gian, cách ly, nhật ký.
//
//   pnpm seed            (tạo dữ liệu demo, gồm dị ứng, tiền sử và các lượt khám cũ)
//   pnpm dev:bff         (DEMO_AUTH=1; đặt OUTBOX_BASE_MS=500 OUTBOX_CAP_MS=2000 để bước thử lại nhanh)
//   pnpm dev:web
//   pnpm --filter @phongmach/clinic-web e2e:visit
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { chromiumPath } from './browser.mjs';

const BASE = process.env.E2E_URL ?? 'http://127.0.0.1:5173';
const shots = fileURLToPath(new URL('./screenshots/', import.meta.url));
mkdirSync(shots, { recursive: true });

const browser = await chromium.launch({ executablePath: chromiumPath() });
const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'vi-VN' });
const page = await context.newPage();
const problems = [];
// Khi cố ý ngắt mạng, trình duyệt ghi lỗi tải tài nguyên vào console: đó là điều được chờ đợi, không phải lỗi ứng dụng.
let offline = false;
const expectedOffline = (text) => offline && /ERR_INTERNET_DISCONNECTED|Failed to fetch/.test(text);
page.on('console', (m) => m.type() === 'error' && !expectedOffline(m.text()) && problems.push(`console: ${m.text()}`));
page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));

let step = 0;
const ok = (msg) => console.log(`✓ ${String(++step).padStart(2)}. ${msg}`);
const shot = (name) => page.screenshot({ path: `${shots}${name}.png` });
const resultsSettled = () => page.getByTestId('search-status').filter({ hasText: /\d+ kết quả/ }).waitFor();
const token = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('phongmach.auth')).token);
const api = async (method, path, body) => {
  const res = await fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${await token()}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: res.status, json: res.headers.get('content-type')?.includes('json') ? await res.json() : undefined, text: await res.text().catch(() => '') };
};

/** Dọn dấu vết của lần chạy trước (kể cả lần hỏng giữa chừng): hủy người đang chờ, kết thúc lượt đang khám, để kịch bản chạy lại được. */
async function resetQueue() {
  const as = async (tenant, userId) => {
    const r = await fetch(`${BASE}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant, userId }) });
    const { token } = await r.json();
    return (method, path, body) => fetch(`${BASE}${path}`, { method, headers: { authorization: `Bearer ${token}`, ...(body ? { 'content-type': 'application/json' } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) }).then((x) => x.json().catch(() => ({})));
  };
  const assistant = await as('noi-tong-quat', 'noi-assistant');
  const doctor = await as('noi-tong-quat', 'noi-doctor');
  const { items } = await assistant('GET', '/api/queue');
  for (const i of items) {
    if (i.status === 'waiting' || i.status === 'planned-remote') await assistant('POST', `/api/queue/${i.id}/cancel`);
    if (i.status === 'in-exam' && i.doctorUserId === 'noi-doctor') {
      await doctor('POST', `/api/visits/${i.id}/complete`, { clientUuid: crypto.randomUUID(), exam: { vitals: {} }, diagnoses: ['J06.9'] });
    }
  }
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
async function openPatient(query, name) {
  await page.getByTestId('tab-reception').click();
  await page.getByTestId('search').fill(query);
  await resultsSettled();
  await page.getByTestId('result').filter({ hasText: name }).first().click();
  await page.getByTestId('patient-detail').filter({ hasText: name }).waitFor();
}
const appointmentsOn = async (day) => (await api('GET', `/api/appointments?day=${day}`)).json;
/** Đặt lịch hẹn hôm nay cho hồ sơ đang mở. Phòng khám demo dùng lại giữa các lần chạy: còn lịch chưa dùng thì dùng luôn lịch đó. */
async function bookToday(name) {
  const card = page.getByTestId('patient-appointments');
  await card.getByTestId('appt-new').or(card.getByTestId('appt-form')).first().waitFor();
  const { today } = await appointmentsOn('2026-01-01');
  if ((await appointmentsOn(today)).items.some((a) => a.patientName === name && !a.visit)) return;
  if ((await card.getByTestId('appt-form').count()) === 0) await card.getByTestId('appt-new').click();
  await card.getByTestId('appt-day').fill(today);
  await card.getByTestId('appt-time').fill('23:30');
  await card.getByTestId('appt-submit').click();
  await card.getByTestId('appt-notice').waitFor();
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
const pendingState = () => page.getByTestId('gateway-status').getAttribute('data-status');
/** Đọc thẳng mọi kho IndexedDB của ứng dụng trong trình duyệt (không qua mã ứng dụng): tên kho, số bản ghi từng bảng, mọi byte dưới dạng chữ. */
const rawLocalDump = () =>
  page.evaluate(async () => {
    const out = { names: [], rows: {}, keys: 0, text: '' };
    const decoder = new TextDecoder();
    const req = (r) => new Promise((resolve, reject) => ((r.onsuccess = () => resolve(r.result)), (r.onerror = () => reject(r.error))));
    for (const { name } of (await indexedDB.databases()).filter((d) => d.name?.startsWith('phongmach:'))) {
      out.names.push(name);
      const db = await req(indexedDB.open(name));
      for (const store of db.objectStoreNames) {
        const rows = await req(db.transaction(store).objectStore(store).getAll());
        out.rows[store] = (out.rows[store] ?? 0) + rows.length;
        if (store === 'meta') out.keys += rows.filter((r) => r.k === 'key').length;
        for (const row of rows) for (const v of Object.values(row)) out.text += `${v instanceof ArrayBuffer || ArrayBuffer.isView(v) ? decoder.decode(v) : JSON.stringify(v)}\n`;
      }
      db.close();
    }
    return out;
  });
/** Xuất PDF như khi in: phải đúng một trang khổ A5 (148×210 mm ≈ 419,5×595,3 pt). */
async function assertOneA5Page(html, name) {
  const printPage = await context.newPage();
  try {
    await printPage.setContent(html);
    const pdf = (await printPage.pdf({ preferCSSPageSize: true })).toString('latin1');
    const pages = (pdf.match(/\/Type\s*\/Page[^s]/g) ?? []).length;
    assert.equal(pages, 1, `đơn phải vừa một trang A5, thực tế ${pages}`);
    const box = /MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(pdf);
    assert.ok(box && Math.abs(Number(box[1]) - 419.5) < 1.5 && Math.abs(Number(box[2]) - 595.3) < 1.5, `khổ A5, thực tế ${box?.slice(1, 3)}`);
    await printPage.screenshot({ path: `${shots}${name}.png` });
  } finally {
    await printPage.close();
  }
}

try {
  await resetQueue();
  // ================================================================== Tiếp đón: cấp số
  await login('noi-assistant');
  await openPatient('nguyen van an', 'Nguyễn Văn An');
  assert.match(await page.getByTestId('allergies').innerText(), /Penicillin/, 'bệnh nhân demo có dị ứng penicillin');
  const anNumber = await checkIn('Đau họng 2 ngày');
  ok(`phụ tá tìm "nguyen van an", thấy dị ứng Penicillin đã ghi, cấp số ${anNumber}`);

  await openPatient('tran thi', 'Trần Thị Bình');
  // Ưu tiên "đã hẹn" không chọn tay: Bình có lịch hẹn hôm nay thì cấp số tự gắn (T-APPT).
  assert.equal(await page.getByTestId('priority').locator('option[value="appointment"]').count(), 0, 'ô ưu tiên không còn mục "Đã hẹn" để chọn tay');
  await bookToday('Trần Thị Bình');
  const binhNumber = await checkIn('Hắt hơi, ngạt mũi');
  assert.match(await page.getByTestId('notice').innerText(), /đã hẹn, được ưu tiên/, 'thông báo cấp số nói rõ được ưu tiên vì có hẹn');
  await page.getByTestId('tab-queue').click();
  const waitingRows = page.getByTestId('waiting').getByTestId('queue-row');
  // Hàng chờ vẽ trước từ ảnh chụp trên máy rồi mới vẽ lại khi GET /api/queue về (Queue.tsx). Chờ CẢ HAI dòng có mặt rồi mới so
  // vị trí: thiếu một dòng thì findIndex trả -1 và phép so sánh đỗ sai (cùng cách với demo-rehearsal.mjs).
  await waitingRows.filter({ hasText: 'Trần Thị Bình' }).first().waitFor();
  await waitingRows.filter({ hasText: 'Nguyễn Văn An' }).first().waitFor();
  const waiting = await waitingRows.allInnerTexts();
  const binhAt = waiting.findIndex((t) => t.includes('Trần Thị Bình'));
  const anAt = waiting.findIndex((t) => t.includes('Nguyễn Văn An'));
  assert.ok(binhAt >= 0 && anAt >= 0, `hàng chờ phải có cả Trần Thị Bình và Nguyễn Văn An, thực tế ${JSON.stringify(waiting)}`);
  assert.ok(binhAt < anAt, 'người đã hẹn được gọi trước dù đến sau');
  assert.equal(await page.getByTestId('call').count(), 0, 'phụ tá không có nút "Gọi vào khám"');
  await shot('10-queue-assistant');
  ok(`hàng chờ: số ${binhNumber} (đã hẹn) đứng trước số ${anNumber} (thường); phụ tá không có nút gọi vào khám`);

  // Hủy lượt là thao tác phá hủy: bấm "Hủy" chỉ MỞ hộp thoại xác nhận, chưa hủy; chỉ khi bấm xác nhận mới thực sự hủy.
  // Dùng một lượt bỏ đi (cấp số lần nữa cho An) để không đụng vào hai dòng An/Bình mà phần bác sĩ phía sau còn cần đang chờ.
  await openPatient('nguyen van an', 'Nguyễn Văn An');
  const throwawayNumber = Number(await checkIn('Hủy thử')); // thông báo hiện số đã đệm 0; data-number là số thô
  await page.getByTestId('tab-queue').click();
  // queue-row mang data-number dạng số thô (không đệm 0); lọc theo đúng dòng số bỏ đi.
  const throwRow = page.locator(`[data-testid="queue-row"][data-number="${throwawayNumber}"]`).filter({ hasText: 'Nguyễn Văn An' }).first();
  await throwRow.waitFor();
  // Id lượt bỏ đi lấy từ máy chủ qua API (dòng hàng chờ không phơi id ra DOM).
  const throwawayVisit = (await api('GET', '/api/queue')).json.items.find((x) => x.number === throwawayNumber && x.patientName === 'Nguyễn Văn An');
  assert.ok(throwawayVisit, `tìm được lượt bỏ đi số ${throwawayNumber} trên máy chủ`);
  const throwId = throwawayVisit.id;
  // 1) Bấm "Hủy": hộp thoại xác nhận mở ra, nêu đúng tên và số; CHƯA hủy.
  await throwRow.getByTestId('cancel').click();
  const cancelDialog = page.getByTestId('cancel-visit-dialog');
  await cancelDialog.waitFor();
  assert.match(await cancelDialog.innerText(), /Nguyễn Văn An/, 'hộp thoại nêu tên bệnh nhân');
  assert.match(await cancelDialog.innerText(), new RegExp(`số 0*${throwawayNumber}\\b`), 'hộp thoại nêu số lượt (đã đệm 0)');
  assert.equal((await api('GET', '/api/queue')).json.items.find((x) => x.id === throwId)?.status, 'waiting', 'bấm "Hủy" KHÔNG được hủy ngay khi hộp thoại còn mở');
  // 2) Bấm "Giữ lại": hộp thoại đóng, lượt vẫn đang chờ.
  await cancelDialog.getByTestId('cancel-visit-dismiss').click();
  await cancelDialog.waitFor({ state: 'detached' });
  assert.equal((await api('GET', '/api/queue')).json.items.find((x) => x.id === throwId)?.status, 'waiting', 'bỏ qua xác nhận: lượt vẫn đang chờ');
  // 3) Mở lại rồi bấm xác nhận: lúc này mới thực sự hủy.
  await throwRow.getByTestId('cancel').click();
  await cancelDialog.waitFor();
  await cancelDialog.getByTestId('cancel-visit-confirm').click();
  await cancelDialog.waitFor({ state: 'detached' });
  await page.locator(`[data-testid="queue-row"][data-number="${throwawayNumber}"]`).filter({ hasText: 'Đã hủy' }).first().waitFor();
  assert.equal((await api('GET', '/api/queue')).json.items.find((x) => x.id === throwId)?.status, 'cancelled', 'xác nhận mới thực sự hủy lượt');
  await shot('10b-cancel-confirm');
  ok('hủy lượt: bấm "Hủy" mở hộp thoại xác nhận và CHƯA hủy; "Giữ lại" không hủy; xác nhận mới thực sự hủy');
  // An/Bình gốc phải còn đang chờ cho phần bác sĩ phía sau.
  const stillWaiting = (await api('GET', '/api/queue')).json.items.filter((x) => x.status === 'waiting').map((x) => x.patientName);
  assert.ok(stillWaiting.includes('Nguyễn Văn An') && stillWaiting.includes('Trần Thị Bình'), 'hai lượt An/Bình gốc vẫn đang chờ sau khi hủy lượt bỏ đi');

  await page.getByTestId('tab-display').click();
  await page.getByTestId('display-cell').first().waitFor();
  const board = await page.getByTestId('display').innerText();
  assert.match(board, /N\.V\.A/);
  assert.ok(!/Nguyễn|Trần/.test(board), 'màn hình chờ không được có họ tên đầy đủ');
  await shot('11-display');
  ok('màn hình chờ chỉ hiện số thứ tự và chữ cái đầu (N.V.A), không có họ tên');

  // ================================================================== Bác sĩ khám bệnh nhân có dị ứng
  await logout();
  await login('noi-doctor');
  await callPatient('Nguyễn Văn An');
  assert.match(await page.getByTestId('visit-timer').innerText(), /\d+:\d\d/);
  assert.match(await page.getByTestId('allergies').innerText(), /Penicillin/);
  assert.match(await page.getByTestId('history').innerText(), /Tăng huyết áp/);
  assert.ok((await page.getByTestId('prev-visit').count()) >= 2, 'ít nhất hai lượt khám cũ (dữ liệu demo)');
  assert.equal(await page.getByTestId('exam-reason').inputValue(), 'Đau họng 2 ngày', 'lý do khám lấy từ lúc cấp số');
  ok('bác sĩ gọi vào khám: đồng hồ chạy, thấy dị ứng, tiền sử, các lượt khám cũ; lý do khám điền sẵn');

  await page.getByTestId('vital-temperatureC').fill('38,5');
  await page.getByTestId('vital-pulse').fill('96');
  await page.getByTestId('vital-weightKg').fill('68');
  await page.getByTestId('exam-symptoms').fill('Đau họng, sốt nhẹ, không ho');
  await page.getByTestId('exam-findings').fill('Họng đỏ, amiđan không to');
  await pickDiagnosis('viem hong'); // gõ tắt không dấu, chọn bằng bàn phím
  assert.match(await page.getByTestId('dx-selected').innerText(), /J02\.9/);
  await page.getByTestId('vital-pulse').fill('chín mươi');
  assert.equal(await page.getByTestId('vital-pulse').getAttribute('aria-invalid'), 'true');
  await page.getByTestId('vital-pulse').fill('96');
  ok('gõ tắt "viem hong" chọn bằng bàn phím ra J02.9; sinh hiệu sai (chữ) bị đánh dấu, dấu phẩy "38,5" được hiểu');

  // Bản nháp nằm trong kho mã hóa trên máy (IndexedDB): chờ lưu xong rồi đọc thẳng kho như người mở tệp của trình duyệt.
  await page.locator('[data-testid="draft-saved"][data-dirty="false"][data-persistent="true"]').waitFor();
  const raw = await rawLocalDump();
  assert.ok(raw.names.includes('phongmach:noi-tong-quat:noi-doctor'), `có kho của bác sĩ, thực tế ${raw.names}`);
  assert.ok(raw.rows.drafts >= 1 && raw.keys === 1, `kho có bản nháp và đúng một khóa: ${JSON.stringify(raw)}`);
  for (const secret of ['Đau họng, sốt nhẹ, không ho', 'Họng đỏ', 'J02.9', 'Nguyễn Văn An', 'symptoms']) assert.ok(!raw.text.includes(secret), `kho trên máy không được có "${secret}" ở dạng rõ`);
  assert.deepEqual(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('phongmach.draft.'))), [], 'không còn bản nháp trong sessionStorage');
  ok('bản nháp lưu trong IndexedDB đã mã hóa: đọc thẳng kho không thấy triệu chứng, chẩn đoán, tên; sessionStorage không còn bản nháp');

  // Mô phỏng tải lại trang giữa chừng: bản nháp phải còn.
  await page.reload();
  await page.getByTestId('tab-queue').click();
  await page.getByTestId('queue-row').filter({ hasText: 'Nguyễn Văn An' }).getByTestId('continue').click();
  await page.getByTestId('visit').waitFor();
  assert.equal(await page.getByTestId('exam-symptoms').inputValue(), 'Đau họng, sốt nhẹ, không ho');
  assert.match(await page.getByTestId('dx-selected').innerText(), /J02\.9/);
  await page.waitForTimeout(1300);
  assert.doesNotMatch(await page.getByTestId('visit-timer').innerText(), /\n0:00$/, 'đồng hồ phiên khám phải chạy tiếp từ lúc mở hồ sơ, không về 0 sau khi tải lại');
  ok('tải lại trang giữa chừng: "Tiếp tục khám" khôi phục bản nháp (triệu chứng, chẩn đoán)');

  // Đơn mẫu có amoxicillin: cảnh báo dị ứng; thêm paracetamol hai dạng: cảnh báo trùng hoạt chất
  await page.getByTestId('template').selectOption('viem-hong-cap');
  await page.getByTestId('line').first().waitFor();
  await page.getByTestId('drug-search').fill('paracetamol 250');
  await page.getByTestId('drug-search-item').first().waitFor();
  await page.getByTestId('drug-search').press('Enter');
  // Chọn dòng theo mã thuốc: lời cảnh báo trùng hoạt chất nhắc tên thuốc kia nên không thể lọc theo chữ.
  const sachet = page.locator('[data-testid=line][data-drug="PARACETAMOL-250-MG-GOI"]');
  await sachet.getByTestId('line-perDose').fill('1');
  await sachet.getByTestId('line-timesPerDay').fill('3');
  await sachet.getByTestId('line-days').fill('3');
  // Thuốc dùng khi cần: số lượng phải do bác sĩ nhập; chưa nhập thì là lỗi chặn ký (không phải cảnh báo xác nhận được).
  assert.ok((await page.getByTestId('rule').evaluateAll((els) => els.map((e) => e.getAttribute('data-rule')))).includes('incomplete-line'), 'thiếu số lượng thuốc dùng khi cần phải bị chặn');
  await sachet.getByTestId('line-quantity').fill('9');
  const rules = await page.getByTestId('rule').evaluateAll((els) => els.map((e) => e.getAttribute('data-rule')));
  assert.ok(rules.includes('allergy'), `cảnh báo dị ứng, có: ${rules}`);
  assert.ok(rules.includes('duplicate-ingredient'), `cảnh báo trùng hoạt chất, có: ${rules}`);
  assert.equal(await page.getByTestId('sign').isDisabled(), true, 'chưa xác nhận thì không ký được');
  assert.match(await page.getByTestId('sign-blocked').innerText(), /cảnh báo chưa xác nhận/);
  await shot('12-visit-warnings');
  ok('đơn mẫu viêm họng: cảnh báo dị ứng penicillin và trùng paracetamol; nút "Ký & In" bị khóa cho đến khi xác nhận');

  const reasons = page.getByTestId('ack-reason');
  assert.ok((await reasons.count()) >= 2);
  await reasons.nth(0).fill('ok'); // quá ngắn
  assert.equal(await page.getByTestId('sign').isDisabled(), true, 'lý do quá ngắn không đủ');
  for (let i = 0; i < (await reasons.count()); i++) await reasons.nth(i).fill('Đã dùng nhiều lần, dung nạp tốt');
  assert.equal(await page.getByTestId('sign').isDisabled(), false);
  ok('nhập lý do vẫn kê (lý do 2 ký tự không đủ) thì mở khóa "Ký & In"');

  // Ký bằng bấm đúp: chỉ một đơn
  // Đếm lượt khám mới theo id, không theo độ dài danh sách: BFF trả tối đa 50 lượt (mới nhất trước), mà bệnh nhân demo
  // có thêm lượt khám sau mỗi lần chạy e2e, nên tới lần chạy thứ ~50 độ dài dừng ở 50 và phép đếm cũ luôn ra 0.
  const visitIds = async () => (await api('GET', `/api/patients/${await patientIdOf()}/visits?limit=50`)).json.visits.map((v) => v.encounterId);
  const before = new Set(await visitIds());
  const completed = page.waitForResponse((r) => /\/api\/visits\/.+\/complete/.test(r.url()) && r.request().method() === 'POST');
  await page.getByTestId('sign').dblclick();
  const res = await completed;
  assert.equal(res.status(), 201);
  const signed = await res.json();
  await page.getByTestId('sign-result').waitFor();
  assert.match(await page.getByTestId('rx-code').innerText(), /^PM-\d{6}-[0-9A-Z]{6}$/);
  assert.equal(signed.prescription.acknowledgements.length >= 2, true, 'lý do xác nhận được lưu cùng đơn');
  const added = (await visitIds()).filter((id) => !before.has(id));
  assert.equal(added.length, 1, `bấm đúp không tạo hai lượt khám, thực tế ${added.length} lượt mới`);
  const seconds = Number(/\((\d+) giây/.exec(await page.getByTestId('visit-seconds').innerText())[1]);
  assert.ok(seconds >= 1, 'đồng hồ phiên khám do server đo');
  await shot('13-sign-result');
  ok(`ký & in (bấm đúp): đúng 1 lượt khám mới, mã đơn ${signed.prescription.code}, phiên khám ${seconds} giây, lý do xác nhận được lưu`);

  // In A5: iframe in có mã QR, vừa một trang A5
  const frame = page.frameLocator('iframe[data-testid="print-frame"]');
  await frame.locator('svg').first().waitFor({ state: 'attached' });
  const printed = await frame.locator('body').innerText();
  assert.ok(printed.includes(signed.prescription.code) && printed.includes('BẢN MÔ PHỎNG') && printed.includes('Nguyễn Văn An'));
  const html = (await api('GET', `/api/prescriptions/${signed.prescription.id}/print`)).text;
  await assertOneA5Page(html, '14-print-a5');
  ok('in A5: có mã QR (SVG), mã đơn, nhãn mô phỏng; xuất PDF đúng 1 trang khổ A5');

  // "Gửi đơn qua Zalo" là MÔ PHỎNG: chỉ hiện bản xem trước, không gửi gì. Ghi mọi yêu cầu của trang (mọi địa chỉ, mọi phương thức)
  // từ lúc bấm tới lúc đóng. Chỉ bỏ qua các việc nền màn hình này vốn làm: hỏi trạng thái liên thông của chính đơn này (mỗi 2 giây),
  // tải lại hàng chờ và nạp trước hồ sơ (mỗi 30 giây). Điểm mù: một lời gọi giống hệt các yêu cầu nền đó thì không bắt được.
  const origin = new URL(BASE).origin;
  const background = (r) => {
    const u = new URL(r.url());
    return r.method() === 'GET' && u.origin === origin && [`/api/prescriptions/${signed.prescription.id}`, '/api/queue', '/api/queue/prefetch'].includes(u.pathname);
  };
  const duringZalo = [];
  const recordZalo = (r) => duringZalo.push(r);
  page.on('request', recordZalo);
  assert.match(await page.getByTestId('zalo-open').innerText(), /Gửi đơn qua Zalo\s*MÔ PHỎNG/);
  await page.getByTestId('zalo-open').click();
  const zalo = page.getByTestId('zalo-preview');
  await zalo.waitFor();
  assert.equal(await page.getByTestId('zalo-simulated').innerText(), 'MÔ PHỎNG: không có tin nhắn nào được gửi');
  const zaloText = await zalo.innerText();
  const signedDay = new Date(Date.parse(signed.prescription.signedAt) + 7 * 3_600_000).toISOString().slice(0, 10).split('-').reverse().join('/');
  for (const part of ['Kính gửi Quý khách Nguyễn Văn An', signed.prescription.code, signedDay, '091****678', 'Xem đơn tại: (đường dẫn sẽ có ở M1)', 'không có tên thuốc hay chẩn đoán', 'T-ZALO, T-CONSENT']) {
    assert.ok(zaloText.includes(part), `bản xem trước thiếu "${part}"`);
  }
  for (const secret of ['0912345678', 'Amoxicillin', 'amoxicillin', 'J02', 'Viêm họng', 'Đau họng', 'Penicillin']) assert.ok(!zaloText.includes(secret), `bản xem trước không được có "${secret}"`);
  assert.ok(!(await page.getByTestId('zalo-recipient').innerText()).includes('2345'), 'người nhận không được lộ đoạn giữa của số điện thoại');
  assert.deepEqual(await zalo.getByRole('button').allInnerTexts(), ['Đóng'], 'hộp thoại chỉ có nút "Đóng", không có nút gửi');
  await shot('14c-zalo-preview');
  await page.getByTestId('zalo-close').click();
  await zalo.waitFor({ state: 'detached' });
  page.off('request', recordZalo);
  const zaloExtra = duringZalo.filter((r) => !background(r)).map((r) => `${r.method()} ${r.url()}`);
  assert.deepEqual(zaloExtra, [], `bấm "Gửi đơn qua Zalo" không được phát sinh yêu cầu mạng nào: ${zaloExtra.join(', ')}`);
  ok(`"Gửi đơn qua Zalo" (mô phỏng): nhãn "không có tin nhắn nào được gửi", số 091****678, không thuốc hay chẩn đoán; không phát sinh yêu cầu mạng nào (${duringZalo.length} yêu cầu trong lúc mở, đều là việc nền)`);

  // Mất mạng ngay sau khi ký: "In lại đơn" dựng trang in ngay trong trình duyệt từ dữ liệu trên máy, cùng mẫu với BFF.
  const framesBefore = await page.locator('iframe[data-testid="print-frame"]').count();
  offline = true;
  await context.setOffline(true);
  await page.getByTestId('reprint').click();
  await page.getByTestId('printed-locally').waitFor();
  const localHtml = await page.locator('iframe[data-testid="print-frame"]').nth(framesBefore).getAttribute('srcdoc');
  await context.setOffline(false);
  offline = false;
  // Dòng cuối (trạng thái liên thông) được phép khác: lúc này đơn có thể đã "Đã gửi"; bản in từ máy ghi rõ có thể chưa cập nhật.
  const gatewayLine = /<div class="row" style="font:8pt sans-serif;margin-top:2mm">.*?<\/div>/s;
  assert.match(localHtml, gatewayLine);
  assert.match(localHtml.match(gatewayLine)[0], /In khi mất mạng từ dữ liệu trên máy/);
  const compared = html.replace(gatewayLine, '');
  for (const part of ['<svg', signed.prescription.code, 'Nguyễn Văn An', 'Amoxicillin', '<b>Tuổi:</b>']) assert.ok(compared.includes(part), `phần đem so phải có "${part}"`);
  assert.equal(localHtml.replace(gatewayLine, ''), compared, 'trang in dựng ở trình duyệt phải giống từng ký tự trang do BFF dựng (trừ dòng liên thông)');
  await assertOneA5Page(localHtml, '14b-print-a5-local');
  ok('mất mạng, "In lại đơn": in từ dữ liệu trên máy, giống từng ký tự bản BFF (trừ dòng liên thông), PDF đúng 1 trang A5');

  // Liên thông: cổng đang chạy nên đơn sang "Đã gửi"
  await page.getByTestId('gateway-status').filter({ hasText: 'Đã gửi' }).waitFor({ timeout: 20_000 });
  assert.match(await page.getByTestId('gateway-status').innerText(), /SIM-[0-9A-F]{10}/);
  ok('liên thông: đơn tự chuyển "Đã ký" → "Đã gửi" kèm mã quốc gia (cổng mô phỏng)');

  // ================================================================== Kê lại một nút + lỗi cổng + tự thử lại
  await page.getByTestId('back-to-queue').click();
  await page.getByTestId('queue-row').filter({ hasText: 'Nguyễn Văn An' }).filter({ hasText: 'Đã xong' }).first().waitFor();
  await page.getByTestId('tab-gateway').click();
  await page.getByTestId('sim-panel').waitFor();
  assert.match(await page.getByTestId('sim-panel').innerText(), /MÔ PHỎNG/);
  await page.getByTestId('sim-down').click();
  await page.getByTestId('sim-state').filter({ hasText: 'mất kết nối' }).waitFor();
  ok('mở "Liên thông": bảng điều khiển có nhãn MÔ PHỎNG; chèn lỗi "Mất kết nối cổng"');

  await page.getByTestId('tab-queue').click();
  await callPatient('Trần Thị Bình');
  assert.match(await page.getByTestId('allergies').innerText(), /kháng viêm/, 'Bình dị ứng NSAID');
  await page.getByTestId('repeat').first().click(); // kê lại: MỘT nút
  await page.getByTestId('line').first().waitFor();
  assert.match(await page.getByTestId('dx-selected').innerText(), /J30\.4/);
  assert.match(await page.getByTestId('line').first().innerText(), /Cetirizin/);
  assert.equal(await page.getByTestId('line').first().getByTestId('line-days').inputValue(), '14');
  assert.equal(await page.getByTestId('rules-ok').count(), 1, 'đơn kê lại không có cảnh báo');
  await page.getByTestId('exam-symptoms').fill('Hắt hơi từng cơn, ngạt mũi');
  assert.equal(await page.getByTestId('sign').isDisabled(), false);
  ok('"Kê lại đơn này" một nút: điền thuốc (cetirizin 14 ngày), chẩn đoán J30.4; không cảnh báo; ký được ngay');

  await page.getByTestId('sign').click();
  await page.getByTestId('sign-result').waitFor();
  await page.getByTestId('gateway-status').filter({ hasText: 'Chờ gửi lại' }).waitFor({ timeout: 20_000 });
  const retryText = await page.getByTestId('gateway-status').innerText();
  assert.match(retryText, /không phản hồi/);
  await shot('15-gateway-retry');
  ok('cổng mất kết nối: đơn đã ký vẫn lưu, hiện "Chờ gửi lại" kèm lý do (không mất đơn)');

  await page.getByTestId('back-to-queue').click();
  await page.getByTestId('tab-gateway').click();
  await page.getByTestId('pending-row').first().waitFor();
  assert.ok(['retry', 'signed', 'sending'].includes(await page.getByTestId('pending-row').first().getAttribute('data-status')));
  await shot('16-pending');
  await page.getByTestId('sim-up').click();
  await page.getByTestId('pending-empty').waitFor({ timeout: 60_000 });
  ok('"Đơn chưa gửi được" liệt kê đơn; bật lại cổng thì đơn TỰ gửi được (không bấm gì), danh sách trống');

  // ================================================================== Số đo, nhật ký, cách ly
  await logout();
  assert.ok(!(await rawLocalDump()).names.includes('phongmach:noi-tong-quat:noi-doctor'), 'đăng xuất phải xóa kho trên máy của bác sĩ');
  ok('bác sĩ đăng xuất: kho trên máy (bản nháp và khóa) bị xóa');
  await login('noi-owner');
  await page.getByTestId('tab-metrics').click();
  await page.getByTestId('metrics-row').first().waitFor();
  const metrics = await page.getByTestId('metrics-table').innerText();
  assert.match(metrics, /Lê Thị Thu Hà|Lê Thu Hà|BS\./);
  assert.match(metrics, /giây/);
  // M0-6: nhãn trung thực — số p50/p90 là từ dữ liệu demo mô phỏng, không phải số đo M0-1 với bác sĩ thật.
  const metricsNote = await page.getByTestId('metrics-demo-note').innerText();
  assert.match(metricsNote, /mô phỏng/, 'màn "Thời gian khám" phải có nhãn nói số đang xem là dữ liệu demo mô phỏng');
  assert.match(metricsNote, /M0-1/, 'nhãn phải nhắc rõ mốc M0-1 (bác sĩ thật) chưa đo');
  await shot('17-metrics');
  ok('chủ phòng khám xem thời gian khám theo bác sĩ (p50/p90 so với mục tiêu 60/120 giây)');

  await page.getByTestId('tab-audit').click();
  await page.getByTestId('audit-table').waitFor();
  const audit = await page.getByTestId('audit-table').innerText();
  for (const label of ['Mở hồ sơ khám', 'Kết thúc khám / ký đơn', 'In đơn thuốc', 'Gửi đơn lên cổng', 'Chỉnh cổng mô phỏng']) assert.ok(audit.includes(label), `thiếu "${label}" trong nhật ký`);
  // Lượt "Cho vào hàng chờ" ở đầu bài: màn nhật ký chỉ hiện 50 dòng mới nhất, mà số lần hỏi lại trạng thái cổng / gửi lại đơn ở
  // giữa bài tùy tốc độ máy (T-EGR-2: thêm một chặng TCP trước Medplum là đủ đẩy dòng này ra ngoài). Kiểm qua API, cửa sổ 200 dòng.
  const recent = (await api('GET', '/api/audit?limit=200')).json.entries;
  assert.ok(recent.some((e) => e.action === 'check-in' && e.outcome === 'ok'), 'thiếu "Cho vào hàng chờ" (check-in) trong nhật ký');
  for (const secret of ['Nguyễn Văn An', 'Trần Thị Bình', 'Amoxicillin', 'Cetirizin', 'J02', 'Đau họng']) assert.ok(!audit.includes(secret), `nhật ký không được chứa "${secret}"`);
  await shot('18-audit');
  ok('nhật ký truy cập có đủ hành động mới (cấp số, mở hồ sơ, ký đơn, in, gửi cổng, chỉnh cổng) và không chứa tên bệnh nhân, thuốc, chẩn đoán');

  await logout();
  await login('nhi-owner');
  await page.getByTestId('tab-queue').click();
  await page.getByTestId('tab-queue').click();
  await page.waitForTimeout(500);
  const nhiQueue = await page.locator('main').innerText();
  assert.ok(!nhiQueue.includes('Nguyễn Văn An') && !nhiQueue.includes('Trần Thị Bình'), 'phòng khám Nhi không thấy hàng chờ của phòng khám Nội');
  await page.getByTestId('tab-gateway').click();
  await page.getByTestId('pending-empty').waitFor();
  assert.match(await page.getByTestId('sim-state').innerText(), /đang chạy/, 'cổng của Nhi không bị ảnh hưởng khi Nội chèn lỗi');
  ok('cách ly: Nhi không thấy hàng chờ của Nội; cổng mô phỏng của Nhi độc lập với Nội');

  await logout();
  await login('noi-doctor');
  await page.getByTestId('tab-scope').click();
  const scope = await page.getByTestId('scope').innerText();
  for (const label of ['Đã làm thật', 'Mô phỏng', 'Chưa làm ở M0', 'Chữ ký số', 'Cổng đơn thuốc quốc gia', 'Ngoại tuyến']) assert.ok(scope.includes(label), `trang phạm vi thiếu "${label}"`);
  // M0-5 theo cả hai chiều: mục nào nằm ở khối nào mới là điều phải đúng, không chỉ là có chữ đó ở đâu trên trang.
  const scopeBlock = async (name) => (await page.getByTestId('scope').locator(`section[aria-label="${name}"] li`).allInnerTexts()).map((t) => t.trim());
  const real = await scopeBlock('Đã làm thật');
  const simulated = await scopeBlock('Mô phỏng (có nhãn trên màn hình)');
  const missing = await scopeBlock('Chưa làm ở M0');
  // M0-6: trang "Phạm vi" phải nêu rõ M0-1 (3 bác sĩ thật) chưa đo — khớp với nhãn ở màn "Thời gian khám".
  const m01Missing = missing.filter((t) => /M0-1/.test(t) && /chưa đo/.test(t));
  assert.equal(m01Missing.length, 1, `khối "Chưa làm ở M0" phải có đúng một dòng M0-1 chưa đo, thực tế ${m01Missing.length}`);
  const offlineReal = real.filter((t) => /ngoại tuyến/i.test(t));
  assert.equal(offlineReal.length, 1, `khối "Đã làm thật" phải có đúng một dòng ngoại tuyến, thực tế ${offlineReal.length}`);
  for (const part of [/mất mạng vẫn/, /cấp số tạm/, /khám/, /in đơn/, /đồng bộ/, /không mất, không trùng/]) assert.match(offlineReal[0], part, 'dòng ngoại tuyến ở "Đã làm thật" phải nói đúng cái đã làm');
  assert.ok(real.some((t) => /trên máy/.test(t) && /mã hóa/.test(t)), 'khối "Đã làm thật" phải nói dữ liệu trên máy được mã hóa');
  // T-IDP: đăng nhập nhân viên bằng mật khẩu + TOTP là THẬT; không còn ở nhóm "mô phỏng".
  const loginReal = real.filter((t) => /đăng nhập/i.test(t) && /mật khẩu/i.test(t));
  assert.equal(loginReal.length, 1, `khối "Đã làm thật" phải có đúng một dòng đăng nhập, thực tế ${loginReal.length}`);
  for (const part of [/mật khẩu/, /TOTP|hai bước/, /thu hồi/, /tenant lấy từ phiên|phiên đã ký/]) assert.match(loginReal[0], part, 'dòng đăng nhập ở "Đã làm thật" phải nói đúng cái đã làm');
  assert.ok(!simulated.some((t) => /đăng nhập/i.test(t) && /chưa có mật khẩu/i.test(t)), 'không còn dòng "đăng nhập chưa có mật khẩu" ở nhóm mô phỏng');
  // OTP qua SMS / thiết bị tin cậy vẫn mô phỏng ở M0 (TOTP thật): phải có nhãn riêng.
  assert.ok(simulated.some((t) => /OTP/i.test(t) && /SMS|tin nhắn/i.test(t)), 'OTP qua SMS còn mô phỏng phải có dòng nhãn riêng ở "Mô phỏng"');
  assert.ok(!simulated.some((t) => /ngoại tuyến/i.test(t)), 'ngoại tuyến không phải phần mô phỏng');
  // Khối "Chưa làm" chỉ được nhắc tới ngoại tuyến để nêu phần còn thiếu, và phải nêu đủ các phần đó.
  const offlineMissing = missing.filter((t) => /ngoại tuyến/i.test(t));
  for (const t of offlineMissing) assert.match(t, /phần chưa có/, `khối "Chưa làm ở M0" không được ghi ngoại tuyến là chưa làm: "${t}"`);
  for (const gap of [/hai máy/, /xung đột/, /ký số và gửi cổng/, /toàn bộ danh sách bệnh nhân/, /mã PIN/]) assert.ok(offlineMissing.some((t) => gap.test(t)), `khối "Chưa làm ở M0" thiếu giới hạn của ngoại tuyến: ${gap}`);
  // Dải nhãn ở đầu mọi màn hình phải nói cùng một điều với trang này.
  const banner = (await page.locator('.demo-banner').innerText()).split('·').map((t) => t.trim());
  const bannerSimulated = banner.find((t) => t.startsWith('Mô phỏng')) ?? '';
  const bannerMissing = banner.find((t) => t.startsWith('Chưa có:')) ?? '';
  assert.ok(bannerSimulated && bannerMissing, `dải nhãn thiếu phần "Mô phỏng" hoặc "Chưa có:": ${banner.join(' | ')}`);
  assert.ok(!/ngoại tuyến/i.test(bannerMissing), 'dải nhãn không được ghi ngoại tuyến là chưa có');
  // "Chưa có" của dải nhãn là bản rút gọn của khối "Chưa làm ở M0", theo cả hai chiều: (a) mỗi mục trên dải nhãn có trong
  // khối đó; (b) các khoảng trống sản phẩm phải nêu ở dải nhãn (thu tiền, đặt lịch theo khung giờ) có ở CẢ hai nơi.
  // Không đòi MỌI dòng của khối xuất hiện trên dải nhãn: dải nhãn cố ý không ghi các "phần chưa có" của ngoại tuyến (khẳng định ở trên).
  // Chỉ đọc phần chữ của dải nhãn (`.demo-banner` còn chứa nút đổi giao diện, chữ của nút dính vào mục cuối).
  const bannerTextMissing = (await page.locator('.demo-banner-text').innerText()).split('·').map((t) => t.trim()).find((t) => t.startsWith('Chưa có:')) ?? '';
  const bannerGaps = bannerTextMissing.replace(/^Chưa có:\s*/, '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  assert.ok(bannerGaps.length > 0, 'dải nhãn phải có ít nhất một mục "Chưa có"');
  for (const gap of bannerGaps) assert.ok(missing.some((t) => t.toLowerCase().includes(gap)), `dải nhãn ghi "chưa có: ${gap}" nhưng khối "Chưa làm ở M0" không có`);
  for (const gap of [/thu tiền/i, /khung giờ hẹn/i]) {
    assert.ok(missing.some((t) => gap.test(t)), `khối "Chưa làm ở M0" phải nêu ${gap}`);
    assert.match(bannerTextMissing, gap, `dải nhãn "Chưa có" phải nêu ${gap} như khối "Chưa làm ở M0"`);
  }
  assert.equal(/zalo/i.test(bannerSimulated), simulated.some((t) => /zalo/i.test(t)), 'dải nhãn và trang "Phạm vi" phải xếp Zalo vào cùng một nhóm (mô phỏng hay không)');
  assert.equal(/zalo/i.test(bannerMissing), !simulated.some((t) => /zalo/i.test(t)), 'Zalo chưa có phần mô phỏng thì dải nhãn phải ghi là chưa có');
  // Zalo gửi ĐƠN (M0-ZALO): bản xem trước nằm ở "Mô phỏng"; "Chưa làm" chỉ nêu phần còn thiếu (gửi thật).
  const zaloRxSimulated = simulated.filter((t) => /đơn qua zalo/i.test(t));
  assert.equal(zaloRxSimulated.length, 1, `khối "Mô phỏng" phải có đúng một dòng Zalo gửi đơn, thực tế ${zaloRxSimulated.length}`);
  for (const part of [/xem trước/, /không gửi/, /không có thuốc hay chẩn đoán/]) assert.match(zaloRxSimulated[0], part, 'dòng Zalo gửi đơn ở "Mô phỏng" phải nói đúng cái đã làm');
  assert.ok(!real.some((t) => /zalo/i.test(t)), 'Zalo không phải phần đã làm thật');
  for (const t of missing.filter((x) => /zalo/i.test(x))) assert.match(t, /phần chưa có/, `khối "Chưa làm ở M0" không được ghi Zalo là chưa làm: "${t}"`);
  // Đặt lịch / nhắc giờ (tính năng này): nhắc giờ nay là MÔ PHỎNG, đăng ký khám từ xa là ĐÃ LÀM THẬT.
  assert.ok(simulated.some((t) => /nhắc giờ/i.test(t)), '"nhắc giờ" (SMS/Zalo) phải nằm ở "Mô phỏng"');
  assert.ok(real.some((t) => /đăng ký khám từ xa/i.test(t)), '"đăng ký khám từ xa" phải nằm ở "Đã làm thật"');
  assert.ok(!missing.some((t) => /nhắc lịch/.test(t)), '"nhắc lịch" không còn ở "Chưa làm ở M0" (đã có bản mô phỏng)');
  assert.match(bannerSimulated, /Zalo \(chỉ xem trước\)/, 'dải nhãn phải ghi Zalo là mô phỏng, chỉ xem trước');
  assert.match(bannerSimulated, /nhắc giờ chờ/i, 'dải nhãn phải ghi nhắc giờ chờ là mô phỏng');
  await shot('20-scope');
  // M0-6: ở phòng khám thử M0-1 (`thu-m0-1`, bác sĩ thật) số đo là thật, nên KHÔNG có nhãn "dữ liệu demo mô phỏng" ở "Thời gian khám"
  // và không có dòng M0-1 ở "Chưa làm". Giao diện chọn nhãn theo chế độ BFF và slug phòng khám của phiên (src/metricsSource.ts); bài này
  // không nạp phòng khám thử, nên mở một context riêng với chính phiên này mang slug `thu-m0-1` (máy chủ vẫn trả số của phòng Nội).
  const trialAuth = await page.evaluate(() => ({ ...JSON.parse(sessionStorage.getItem('phongmach.auth')), tenant: { slug: 'thu-m0-1', name: 'Phòng khám thử M0-1' } }));
  const trialContext = await browser.newContext({ viewport: { width: 1280, height: 900 }, locale: 'vi-VN' });
  try {
    await trialContext.addInitScript((auth) => sessionStorage.setItem('phongmach.auth', JSON.stringify(auth)), trialAuth);
    const trial = await trialContext.newPage();
    await trial.goto(BASE);
    await trial.locator('.demo-banner').waitFor(); // dải nhãn chỉ hiện khi đã biết chế độ BFF
    await trial.getByTestId('tab-metrics').click();
    await trial.getByTestId('metrics-table').waitFor();
    assert.equal(await trial.getByTestId('metrics-demo-note').count(), 0, 'phòng khám thử M0-1 không được có nhãn "dữ liệu demo mô phỏng"');
    await trial.getByTestId('tab-scope').click();
    const trialMissing = await trial.getByTestId('scope').locator('section[aria-label="Chưa làm ở M0"] li').allInnerTexts();
    assert.ok(trialMissing.length > 0, 'trang "Phạm vi" của phòng khám thử phải có khối "Chưa làm ở M0"');
    assert.equal(trialMissing.filter((t) => /M0-1/.test(t)).length, 0, 'phòng khám thử M0-1 không được có dòng "M0-1 chưa đo, số từ dữ liệu demo"');
  } finally {
    await trialContext.close();
  }
  ok('trang "Phạm vi": ngoại tuyến + đăng ký khám từ xa ở "Đã làm thật", Zalo/nhắc giờ (chỉ xem trước) ở "Mô phỏng", phần còn thiếu ở "Chưa làm ở M0"; dải nhãn khớp với trang (tiêu chí M0-5); phòng khám thử M0-1 không có nhãn "dữ liệu demo"');

  // ============================================= Đăng ký khám từ xa + giữ chỗ nhẹ + nhắc giờ (mô phỏng)
  await resetQueue();
  await logout();
  await login('noi-doctor'); // bác sĩ: thấy nút "Gọi tiếp (chưa có mặt)"
  // (1) Lễ tân/bác sĩ đăng ký từ xa cho một bệnh nhân -> thấy số + ETA; mở "Xem trước tin nhắc" -> MÔ PHỎNG, không thuốc/chẩn đoán.
  await openPatient('nguyen van an', 'Nguyễn Văn An');
  await page.getByTestId('remote-register').getByTestId('remote-register-submit').click();
  await page.getByTestId('remote-registered').waitFor();
  assert.match(await page.getByTestId('remote-registered').innerText(), /Đã cấp số\s+\d+/, 'đăng ký từ xa phải hiện số thứ tự');
  assert.match(await page.getByTestId('remote-registered').innerText(), /ước tính/, 'đăng ký từ xa phải hiện giờ khám ước tính');
  await page.getByTestId('remote-reminder-open').click();
  await page.getByTestId('reminder-preview').waitFor();
  assert.match(await page.getByTestId('reminder-simulated').innerText(), /MÔ PHỎNG/, 'bản xem trước tin nhắc phải có nhãn MÔ PHỎNG');
  const reminderText = await page.getByTestId('reminder-message').innerText();
  for (const forbidden of [/J0\d/, /Amoxicillin/i, /Paracetamol/i, /chẩn đoán/i, /triệu chứng/i]) assert.ok(!forbidden.test(reminderText), `tin nhắc không được chứa dữ liệu sức khỏe: ${forbidden}`);
  await page.getByTestId('reminder-close').click();
  ok('đăng ký khám từ xa: cấp số + ETA; bản xem trước tin nhắc có nhãn MÔ PHỎNG, không chứa dữ liệu sức khỏe');

  // (2) Khách tới quầy -> check-in -> lượt chuyển sang "Đang chờ".
  await page.getByTestId('tab-queue').click();
  await page.getByTestId('planned-remote').waitFor();
  await page.getByTestId('planned-remote').getByTestId('queue-row').filter({ hasText: 'Nguyễn Văn An' }).first().getByTestId('remote-checkin').click();
  await page.getByTestId('waiting').getByTestId('queue-row').filter({ hasText: 'Nguyễn Văn An' }).first().waitFor();
  ok('check-in lượt đăng ký từ xa: chuyển từ "Đã đăng ký · chưa tới" sang "Đang chờ"');

  // (3) Giữ chỗ nhẹ: no-show số N (chưa có mặt), khám số kế; N check-in -> N chen NGAY SAU ca đang khám (trước người chờ số lớn hơn).
  await resetQueue();
  const newPt = async (fullName, extra = {}) => (await api('POST', '/api/patients', { clientUuid: crypto.randomUUID(), fullName, phone: `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, birthDate: '1990-01-01', ...extra })).json.patient.id;
  const regRemote = async (patientId) => (await api('POST', '/api/queue', { clientUuid: crypto.randomUUID(), patientId, specialty: 'noi', remote: true })).json.item;
  const nName = `Lê Giữ Chỗ ${Date.now() % 100000}`;
  const laterName = `Trần Đến Sau ${Date.now() % 100000}`;
  const n = await regRemote(await newPt(nName));
  const later = await regRemote(await newPt(laterName));
  // Số N nhỏ hơn số "đến sau". N chưa có mặt -> bác sĩ gọi tiếp; "đến sau" check-in và vào khám.
  assert.ok(n.number < later.number, 'số N phải nhỏ hơn số đến sau');
  await api('POST', `/api/queue/${n.id}/no-show`); // đánh dấu N chưa có mặt (giữ planned)
  await api('POST', `/api/queue/${later.id}/checkin`); // người đến sau tới quầy
  await api('POST', `/api/visits/${later.id}/open`); // bác sĩ khám người đến sau (in-progress)
  await api('POST', `/api/queue/${n.id}/checkin`); // N tới quầy, check-in sau no-show
  const order = (await api('GET', '/api/queue')).json.items.filter((i) => i.status === 'waiting').map((i) => i.id);
  // N (quay lại sau khi lỡ lượt, có returnedAt) đứng NGAY sau ca đang khám, trước mọi người chờ số lớn hơn cùng chuyên khoa.
  assert.equal(order[0], n.id, 'người quay lại sau no-show phải đứng đầu hàng chờ (ngay sau ca đang khám cùng chuyên khoa)');
  await page.getByTestId('tab-queue').click();
  await page.getByTestId('waiting').getByTestId('queue-row').filter({ hasText: nName }).first().waitFor();
  ok('giữ chỗ nhẹ: no-show số N rồi khám số kế; N check-in -> chen ngay sau ca đang khám (kiểm thứ tự hàng chờ)');

  // (4) Ca âm S1: phụ tá gửi remote:true kèm priority:'urgent' để chen hàng -> BFF bỏ qua, lượt vẫn là 'appointment'.
  // ĐỎ-KHI-GỠ: nếu route /api/queue tin priority do client gửi cho lượt từ xa thì 'urgent' lọt qua và khẳng định này đỏ.
  const s1Session = await (await fetch(`${BASE}/api/session`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenant: 'noi-tong-quat', userId: 'noi-assistant' }) })).json();
  const s1Name = `Phạm Chen Hàng ${Date.now() % 100000}`;
  const s1Res = await fetch(`${BASE}/api/queue`, { method: 'POST', headers: { authorization: `Bearer ${s1Session.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ clientUuid: crypto.randomUUID(), patientId: await newPt(s1Name), specialty: 'noi', remote: true, priority: 'urgent' }) });
  assert.equal(s1Res.status, 201, 'đăng ký từ xa kèm priority do client gửi vẫn phải được nhận (priority bị bỏ qua, không lỗi)');
  const s1Item = (await s1Res.json()).item;
  assert.equal(s1Item.status, 'planned-remote', 'lượt đăng ký từ xa phải ở trạng thái planned-remote');
  assert.equal(s1Item.priority, 'appointment', 'priority do client gửi khi đăng ký từ xa phải bị bỏ qua (server giữ appointment)');
  const s1Listed = (await api('GET', '/api/queue')).json.items.find((i) => i.id === s1Item.id);
  assert.equal(s1Listed?.priority, 'appointment', 'hàng chờ đọc lại từ server phải giữ priority appointment');
  ok('ca âm S1: phụ tá đăng ký từ xa kèm priority:urgent -> server bỏ qua, lượt vẫn là appointment (chống chen hàng)');

  // ================================================================== Lịch hẹn tái khám (T-APPT)
  await resetQueue();
  await logout();
  await login('noi-doctor');
  const apptName = `Đỗ Tái Khám ${Date.now() % 100000}`;
  const apptPhone = `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
  const apptPatient = await newPt(apptName, { phone: apptPhone, cccd: `000${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}` }); // thiếu CCCD thì không ký đơn được
  const { today } = await appointmentsOn('2026-01-01');
  const plus = (n) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
  const first = (await api('POST', '/api/queue', { clientUuid: crypto.randomUUID(), patientId: apptPatient, specialty: 'noi' })).json.item;
  assert.equal(first.priority, 'normal', 'chưa có lịch hẹn thì lượt là thường');
  await callPatient(apptName);
  await pickDiagnosis('viem hong');
  await page.getByTestId('template').selectOption('viem-hong-cap');
  await page.getByTestId('line').first().waitFor();
  await page.getByTestId('follow-up').fill('7');
  await page.getByTestId('sign').click();
  await page.getByTestId('sign-result').waitFor();
  // Ngày gợi ý điền sẵn = hôm nay + 7 (giờ Việt Nam).
  const signCard = page.getByTestId('sign-result').getByTestId('patient-appointments');
  await signCard.getByTestId('appt-suggested').waitFor();
  assert.equal(await signCard.getByTestId('appt-day').inputValue(), plus(7), 'ngày hẹn gợi ý phải là hôm nay + 7');
  await signCard.getByTestId('appt-time').fill('08:30');
  await signCard.getByTestId('appt-submit').click();
  await signCard.getByTestId('appt-notice').waitFor();
  await signCard.getByTestId('appt-row').first().waitFor();
  assert.equal(await signCard.getByTestId('appt-row').count(), 1, 'đặt xong thấy đúng một lịch');
  await shot('20-appointment-from-prescription');
  ok('kê đơn tái khám 7 ngày: màn kết quả ký gợi ý đúng ngày, đặt lịch 08:30 tại chỗ');

  // Người thứ hai cùng giờ: vẫn đặt được, cả hai dòng hiện số người cùng giờ.
  const twin = await api('POST', '/api/appointments', { clientUuid: crypto.randomUUID(), patientId: await newPt(`Đỗ Cùng Giờ ${Date.now() % 100000}`), day: plus(7), time: '08:30' });
  assert.equal(twin.status, 201, 'trùng giờ vẫn đặt được');
  await page.getByTestId('tab-appointments').click();
  await page.getByTestId('appt-pick-day').fill(plus(7));
  const apptRow = page.getByTestId('appt-row').filter({ hasText: apptName });
  await apptRow.waitFor();
  assert.match(await apptRow.getByTestId('appt-same').innerText(), /^([2-9]|\d{2,}) người cùng giờ$/, 'hiện số người cùng giờ');
  await apptRow.getByTestId('appt-remind').click();
  await apptRow.getByTestId('appt-reminded').waitFor();
  await shot('21-appointments-day');
  ok('tới ngày hẹn (hôm nay + 7): tên hiện trong danh sách, có số người cùng giờ; đánh dấu "đã nhắc" được');

  // BFF của e2e không tua được đồng hồ: đổi lịch về hôm nay bằng giao diện để đi tiếp. Tua đủ 7 ngày: test/integration/appointment.test.ts.
  await apptRow.getByTestId('appt-move').click();
  await apptRow.getByTestId('appt-day').fill(today);
  await apptRow.getByTestId('appt-time').fill('23:45');
  await apptRow.getByTestId('appt-submit').click();
  await apptRow.waitFor({ state: 'detached' });
  await page.getByTestId('appt-today').click();
  await apptRow.waitFor();
  assert.equal(await apptRow.getByTestId('appt-reminded').count(), 0, 'đổi giờ thì mất dấu đã nhắc');
  // Một người thường đến trước; người có hẹn đến sau vẫn đứng trước, không ai chọn ưu tiên.
  const walkIn = `Vũ Đến Trước ${Date.now() % 100000}`;
  await api('POST', '/api/queue', { clientUuid: crypto.randomUUID(), patientId: await newPt(walkIn), specialty: 'noi' });
  await openPatient(apptPhone, apptName); // tên có số ở cuối thì ô tìm hiểu là "tên + đuôi SĐT"
  await checkIn('Tái khám');
  assert.match(await page.getByTestId('notice').innerText(), /đã hẹn, được ưu tiên/);
  const lined = (await api('GET', '/api/queue')).json.items.filter((i) => i.status === 'waiting');
  assert.equal(lined[0].patientName, apptName, 'người có hẹn được gọi trước người đến trước');
  assert.equal(lined[0].priority, 'appointment');
  await page.getByTestId('tab-appointments').click();
  await apptRow.getByTestId('appt-visit').waitFor();
  assert.match(await apptRow.getByTestId('appt-visit').innerText(), /Đã tới/);
  assert.equal(await apptRow.getByTestId('appt-cancel').count(), 0, 'đã tới thì không còn nút hủy lịch');
  await shot('22-appointment-arrived');
  ok('bệnh nhân có hẹn hôm nay: cấp số tự gắn ưu tiên "đã hẹn", đứng trước người đến trước; danh sách hẹn ghi "Đã tới"');

  // Hủy lịch: phải qua hộp xác nhận.
  await page.getByTestId('appt-pick-day').fill(plus(7));
  const twinRow = page.locator('[data-testid="appt-row"]').filter({ hasText: twin.json.appointment.patientName });
  await twinRow.getByTestId('appt-cancel').click();
  await page.getByTestId('cancel-appt-dialog').waitFor();
  assert.ok((await appointmentsOn(plus(7))).items.some((a) => a.id === twin.json.appointment.id), 'bấm "Hủy" chưa hủy khi chưa xác nhận');
  await page.getByTestId('cancel-appt-confirm').click();
  await twinRow.waitFor({ state: 'detached' });
  ok('hủy lịch hẹn: có hộp xác nhận, xác nhận rồi lịch mới rời danh sách');
  await resetQueue();

  // ================================================================== Máy tính bảng ngang
  await logout();
  await login('noi-doctor');
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.getByTestId('tab-reception').click();
  await openPatient('nguyen van an', 'Nguyễn Văn An');
  await checkIn('Tái khám');
  await callPatient('Nguyễn Văn An');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  assert.equal(overflow, false, 'không cuộn ngang ở 1024×768');
  await shot('19-visit-tablet-landscape');
  await page.getByTestId('leave-visit').click(); // lượt này được dọn ở cuối (resetQueue)
  ok('máy tính bảng ngang 1024×768: màn hình khám không cuộn ngang');

  assert.deepEqual(problems, [], `lỗi trong console:\n${problems.join('\n')}`);
  ok('không có lỗi nào trong console của trình duyệt');
  console.log(`\nĐạt ${step}/${step}. Ảnh chụp: ${shots}`);
} catch (err) {
  await shot('FAILED-visit').catch(() => {});
  console.error('\n✗ Hỏng ở bước', step + 1, '\n', err);
  if (problems.length) console.error('Console:', problems.join('\n'));
  process.exitCode = 1;
} finally {
  // Trả cổng mô phỏng về trạng thái chạy và dọn hàng chờ, kể cả khi kịch bản hỏng giữa chừng.
  try {
    await context.setOffline(false);
    await resetQueue();
    await logout().catch(() => {});
    await login('noi-doctor');
    await api('POST', '/api/sim/gateway', { mode: 'up', failNext: 0 });
  } catch {
    // bỏ qua
  }
  await browser.close();
}

async function patientIdOf() {
  // Bệnh nhân của lượt khám đang mở: lấy từ ngữ cảnh đã tải trong lần gọi mở hồ sơ gần nhất.
  const queue = (await api('GET', '/api/queue')).json.items;
  const mine = queue.find((i) => i.status === 'in-exam' && i.patientName === 'Nguyễn Văn An') ?? queue.find((i) => i.patientName === 'Nguyễn Văn An');
  return mine.patientId;
}
