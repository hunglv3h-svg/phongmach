// T-EGR-2: chứng minh kiểm tra mật khẩu lộ (HIBP, F2) của chính Medplum vẫn chạy qua proxy egress.
// Mời một người dùng thử (không mật khẩu: lời mời không gọi HIBP) vào một project seed, rồi đặt mật khẩu bằng
// /admin/super/setpassword (gọi HIBP): (1) mật khẩu ngẫu nhiên → 200; (2) "password" (đã lộ) → 400 "Password found in breach
// database". Nếu HIBP bị chặn, cả hai lỗi (fetch failed → 500). Chỉ in mã trạng thái và thông điệp lỗi, không in mật khẩu.
//   bash .agents/tasks/t-egr-2-2026-12-18/run.sh pnpm --filter @phongmach/bff exec tsx ../../.agents/tasks/t-egr-2-2026-12-18/hibp-probe.ts
import { randomBytes } from 'node:crypto';
import type { Project } from '@medplum/fhirtypes';
import { adminClient } from '../../../services/bff/scripts/medplum-admin.ts';

const medplum = await adminClient();
const project = (await medplum.searchOne('Project', { _count: '1' })) as Project;
const email = `egr2-${randomBytes(4).toString('hex')}@example.test`;
const post = async (path: string, body: object) => {
  const res = await fetch(`${medplum.getBaseUrl()}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${medplum.getAccessToken()}` },
    body: JSON.stringify(body),
  });
  const json = (await res.json().catch(() => ({}))) as { issue?: { details?: { text?: string } }[] };
  return { status: res.status, msg: json.issue?.map((i) => i.details?.text).join('; ') ?? '' };
};
const invite = await post(`admin/projects/${project.id}/invite`, { resourceType: 'Practitioner', firstName: 'Egr', lastName: 'Probe', email, sendEmail: false });
console.log(`mời người dùng thử: HTTP ${invite.status}`);
let failed = invite.status === 200 ? 0 : 1;
for (const [name, password, expectOk] of [
  ['mật khẩu ngẫu nhiên', randomBytes(18).toString('base64url'), true],
  ['mật khẩu đã lộ "password"', 'password', false],
] as const) {
  const r = await post('admin/super/setpassword', { email, password });
  const ok = expectOk ? r.status === 200 : r.status === 400 && /breach/i.test(r.msg);
  console.log(`${ok ? 'PASS' : 'FAIL'}  setpassword, ${name}: HTTP ${r.status} ${r.msg}`);
  if (!ok) failed++;
}
process.exit(failed ? 1 : 0);
