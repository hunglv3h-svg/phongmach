// T-QUOTA-2, phát hiện F5: BFF phục vụ N phòng khám lấy token Medplum (`POST /oauth2/token`, client credentials) bao nhiêu lần mỗi
// phút, có chạm trần theo IP của Medplum không. Dùng đúng mã của BFF (MedplumTenants + runOutboxOnce, hộp thư đi hỏi mọi phòng khám
// mỗi 2 giây như server.ts), chỉ bọc `fetch` để đếm và dời `Date.now` để không phải chờ token hết hạn một giờ.
//
//   MEDPLUM_URL=http://localhost:8703 pnpm --filter @phongmach/bff exec tsx scripts/measure-token-rate.ts [số phòng khám = 300]
//
// Chỉ chạy trên stack riêng: tạo N Project và để lại đó.
//   Pha 1 (máy chủ thật)  BFF vừa khởi động, chưa có token nào.
//   Pha 2 (máy chủ thật)  56 phút sau: token cấp ở pha 1 đều tới hạn lấy lại (trước khi hết hạn 5 phút).
//   Pha 3 (mô phỏng)      8 giờ chạy đều, phòng khám mở rải đều trong giờ đầu: máy chủ giả trả token hạn 1 giờ như Medplum.
import { MemoryAuditSink } from '../src/audit.js';
import { SimulatedGateway } from '../src/gateway.js';
import { MedplumTenants } from '../src/medplum.js';
import { runOutboxOnce } from '../src/outbox.js';
import type { Tenant } from '../src/tenants.js';
import { MEDPLUM_URL, adminClient, createTenantProject } from './medplum-admin.js';

const N = Number(process.argv[2] ?? 300);
const POLL_MS = 2000;
const realNow = Date.now.bind(Date);
const realFetch = globalThis.fetch;
let offset = 0;
Date.now = () => realNow() + offset;

const tokenCalls: Array<{ at: number; status: number }> = [];
let limitHeader = '';
const counting =
  (inner: typeof fetch): typeof fetch =>
  async (input, init) => {
    const at = Date.now();
    const res = await inner(input, init);
    if (String(input).endsWith('/oauth2/token')) {
      tokenCalls.push({ at, status: res.status });
      if (limitHeader === '') limitHeader = res.headers.get('ratelimit') ?? '';
    }
    return res;
  };

/** Số lần nhiều nhất trong một cửa sổ 60 giây bất kỳ. */
function peakPerMinute(times: number[]): number {
  let peak = 0;
  for (let i = 0, j = 0; j < times.length; j++) {
    while (times[j]! - times[i]! >= 60_000) i++;
    peak = Math.max(peak, j - i + 1);
  }
  return peak;
}

async function livePhase(label: string, stores: MedplumTenants['store'], tenants: Tenant[]) {
  tokenCalls.length = 0;
  const started = realNow();
  const errors: string[] = [];
  let first = { failed: 0, ms: 0 };
  for (let round = 1; ; round++) {
    const failed = new Set<string>();
    await runOutboxOnce({ tenants: tenants.map((t) => t.slug), stores, gateway: new SimulatedGateway(), audit: new MemoryAuditSink(), onError: (t, e) => (failed.add(t), errors.push(e.message.replace(/ \(\{.*/, ''))) });
    if (round === 1) first = { failed: failed.size, ms: realNow() - started };
    if (failed.size === 0 || realNow() - started > 300_000) {
      console.log(`${label}: ${tokenCalls.length} lời lấy token, ${tokenCalls.filter((c) => c.status === 200).length} được, ${tokenCalls.filter((c) => c.status === 429).length} bị 429.`);
      console.log(`  Vòng đầu ${(first.ms / 1000).toFixed(1)} giây, ${first.failed}/${tenants.length} phòng khám lỗi. Mọi phòng khám có token sau ${((realNow() - started) / 1000).toFixed(1)} giây (${round} vòng, còn lỗi ${failed.size}).`);
      console.log(`  Lỗi khác nhau: ${[...new Set(errors)].join(' | ') || 'không'}`);
      return;
    }
    await new Promise((r) => setTimeout(r, POLL_MS));
  }
}

const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** Medplum giả: token hạn 1 giờ (như `exp` đo được ở pha 1), mọi lần tìm trả rỗng. */
const fakeMedplum: typeof fetch = async (input, init) => {
  const json = (body: object) => new Response(JSON.stringify(body), { headers: { 'content-type': 'application/fhir+json' } });
  if (String(input).endsWith('/auth/me')) return json({ profile: { resourceType: 'ClientApplication', id: 'c' } });
  if (!String(input).endsWith('/oauth2/token')) return json({ resourceType: 'Bundle', type: 'searchset', entry: [] });
  const exp = Math.floor(Date.now() / 1000) + 3600;
  const client_id = new URLSearchParams(String(init?.body)).get('client_id');
  return json({ access_token: `${b64({ alg: 'none' })}.${b64({ client_id, login_id: 'x', exp })}.x`, expires_in: 3600, project: { reference: 'Project/x' }, profile: { reference: `ClientApplication/${client_id}` } });
};

async function simulatedDay() {
  tokenCalls.length = 0;
  globalThis.fetch = counting(fakeMedplum);
  const tenants = Array.from({ length: N }, (_, i): Tenant => ({ slug: `s-${i}`, name: 's', projectId: 'p', clientId: `c-${i}`, secret: 's', status: 'active' }));
  const { store } = new MedplumTenants(MEDPLUM_URL, tenants);
  const start = Date.now();
  // Bước 30 giây (không phải 2 giây) cho nhanh: chỉ dời mốc lấy lại token tối đa 30 giây.
  for (let s = 0; s <= 8 * 3600; s += 30) {
    offset = start + s * 1000 - realNow();
    const open = tenants.slice(0, Math.ceil((N * Math.min(s + 30, 3600)) / 3600));
    await runOutboxOnce({ tenants: open.map((t) => t.slug), stores: store, gateway: new SimulatedGateway(), audit: new MemoryAuditSink(), onError: (t, e) => { throw new Error(`${t}: ${e.message}`); } });
  }
  console.log(`Pha 3, 8 giờ mô phỏng, ${N} phòng khám mở rải đều trong giờ đầu: ${tokenCalls.length} lời lấy token, trung bình ${(tokenCalls.length / 480).toFixed(1)} lần/phút, cao nhất ${peakPerMinute(tokenCalls.map((c) => c.at))} lần trong 60 giây.`);
}

if (!process.argv.includes('--chi-mo-phong')) {
  const admin = await adminClient();
  const tenants: Tenant[] = [];
  for (let i = 0; i < N; i++) tenants.push(await createTenantProject(admin, `do-token-${i}`, `Đo token ${i}`));
  console.log(`Đã tạo ${N} phòng khám trên ${MEDPLUM_URL}.`);
  globalThis.fetch = counting(realFetch);
  const { store } = new MedplumTenants(MEDPLUM_URL, tenants);
  await livePhase('Pha 1, BFF vừa khởi động', store, tenants);
  console.log(`  Header RateLimit của lời lấy token đầu: ${limitHeader}`);
  // Đồng hồ BFF sắp dời 56 phút còn máy chủ thì không: token mới phải dài hơn, nếu không BFF thấy nó sắp hết hạn ngay khi vừa lấy.
  for (const t of tenants) await admin.patchResource('ClientApplication', t.clientId, [{ op: 'add', path: '/accessTokenLifetime', value: '2h' }]);
  await new Promise((r) => setTimeout(r, 61_000)); // cửa sổ hạn mức của pha 1 phải hết
  offset += 56 * 60_000;
  await livePhase('Pha 2, 56 phút sau', store, tenants);
}
await simulatedDay();
