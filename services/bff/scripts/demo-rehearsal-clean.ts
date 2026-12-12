// Dọn cặp phòng khám TẠM của `pnpm demo:rehearsal` (M0-6): xóa tài khoản máy (thu hồi clientId/secret ngay), xóa trọn hai Project
// trong Medplum (`$expunge`, cần siêu quản trị), rồi xóa tệp phòng khám tạm và nhật ký truy cập của lần chạy đó.
//
//   pnpm demo:rehearsal:clean     (ở gốc kho; infra/demo-rehearsal.mjs tự gọi sau lần chạy xanh, và trước khi nạp nếu lần trước còn để lại)
//
// Chỉ đọc ĐÚNG tệp services/bff/.data/demo-rehearsal/tenants.json, không nhận đường dẫn khác, nên không bao giờ đụng hai phòng khám
// demo dùng chung (services/bff/.demo-tenants.json). Không in bí mật. Dữ liệu demo không có Binary (giới hạn của `$expunge`, kế hoạch 3.2).
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { OperationOutcomeError } from '@medplum/core';
import { parseTenantsFile } from '../src/tenants.js';
import { MEDPLUM_URL, adminClient } from './medplum-admin.js';

const WORK = fileURLToPath(new URL('../.data/demo-rehearsal/', import.meta.url));
const TENANTS_FILE = `${WORK}tenants.json`;
const AUDIT_FILE = `${WORK}audit.ndjson`;
const EXPUNGE_WAIT_MS = 60_000;

const gone = (err: unknown): boolean => err instanceof OperationOutcomeError && ['not-found', 'deleted'].includes(err.outcome.issue?.[0]?.code ?? '');

async function main(): Promise<void> {
  if (!existsSync(TENANTS_FILE)) {
    console.log(`Không có ${TENANTS_FILE}: không có phòng khám tạm nào để dọn.`);
    rmSync(AUDIT_FILE, { force: true });
    return;
  }
  const file = parseTenantsFile(JSON.parse(readFileSync(TENANTS_FILE, 'utf8')));
  const admin = await adminClient();
  const auth = { authorization: `Bearer ${admin.getAccessToken()}` };
  for (const t of file.tenants) {
    // 1. Xóa tài khoản máy trước: từ lúc này clientId/secret trong tệp không lấy được token nữa, kể cả khi bước 2 lỗi.
    try {
      await admin.deleteResource('ClientApplication', t.clientId);
    } catch (err) {
      if (!gone(err)) throw err;
    }
    // 2. Xóa trọn Project và mọi tài nguyên trong nó. Medplum chạy việc này bất đồng bộ (202 + Content-Location của AsyncJob).
    const res = await fetch(`${MEDPLUM_URL}/fhir/R4/Project/${t.projectId}/$expunge?everything=true`, { method: 'POST', headers: auth });
    if (res.status === 202) {
      const job = res.headers.get('content-location');
      const deadline = Date.now() + EXPUNGE_WAIT_MS;
      for (;;) {
        if (!job) break;
        const status = ((await (await fetch(job, { headers: auth })).json()) as { status?: string }).status;
        if (status === 'completed') break;
        if (status && status !== 'accepted') throw new Error(`Xóa Project ${t.projectId} (${t.slug}) lỗi: AsyncJob ${status}`);
        if (Date.now() > deadline) throw new Error(`Xóa Project ${t.projectId} (${t.slug}) chưa xong sau ${EXPUNGE_WAIT_MS / 1000} giây`);
        await new Promise((r) => setTimeout(r, 500));
      }
    } else if (!res.ok && res.status !== 404 && res.status !== 410) {
      throw new Error(`Xóa Project ${t.projectId} (${t.slug}) lỗi HTTP ${res.status}`);
    }
    // 3. Kiểm lại: Project và tài khoản máy không còn.
    if (await admin.searchOne('Project', { _id: t.projectId })) throw new Error(`Project ${t.projectId} (${t.slug}) vẫn còn sau khi xóa`);
    if (await admin.searchOne('ClientApplication', { _id: t.clientId })) throw new Error(`Tài khoản máy của ${t.slug} vẫn còn sau khi xóa`);
    console.log(`Đã xóa phòng khám tạm ${t.slug} (Project ${t.projectId}) và thu hồi tài khoản máy của nó.`);
  }
  rmSync(TENANTS_FILE, { force: true });
  rmSync(AUDIT_FILE, { force: true });
  console.log(`Đã xóa ${TENANTS_FILE} và nhật ký truy cập của lần diễn tập đó.`);
}

main().catch((err: unknown) => {
  console.error(`Dọn phòng khám tạm của bài diễn tập lỗi: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
