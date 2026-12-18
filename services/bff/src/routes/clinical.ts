import { createHash } from 'node:crypto';
import { getDrug, getIcd10, resolveLine, type Icd10Entry, type LineInput } from '@phongmach/catalogs';
import {
  DEFAULT_FALLBACK_SECONDS,
  DEFAULT_SPAM_POLICY,
  PRIORITIES,
  SPECIALTIES,
  addDays,
  decideReminder,
  estimateEta,
  makePrescriptionCode,
  peopleAhead,
  pickChannel,
  plannableVisits,
  plausibleClientTime,
  reminderMessage,
  selectMilestone,
  sortQueue,
  toDisplayBoard,
  toRuleAllergy,
  vnDay,
  type QueueItem,
  type PrescriptionToSign,
  type ReminderMessage,
  type SignedLine,
} from '@phongmach/clinical';
import { DomainError, normalizePhone } from '@phongmach/fhir-vn-model';
import { ageInYears, checkPrescription, judge } from '@phongmach/rules';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { computeMetrics } from '../metrics.js';
import { renderPrescriptionHtml } from '@phongmach/print';
import { DoctorP50Cache } from '../p50-cache.js';
import type { ClinicStore, Doctor } from '../store.js';
import { ALL_ROLES, CLINICAL_ROLES, type RouteContext } from './context.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = z.number().finite();
/** Giờ do máy khách gửi (thao tác làm lúc mất mạng): ISO 8601 có múi giờ. */
const clientTime = z.iso.datetime({ offset: true });

const idParams = z.object({ id: z.string().regex(UUID_RE) });
const patientParams = z.object({ id: z.string().regex(UUID_RE) });
const noteParams = z.object({ id: z.string().regex(UUID_RE), itemId: z.string().regex(UUID_RE) });

const checkInBody = z.object({
  clientUuid: z.uuid(),
  patientId: z.string().regex(UUID_RE),
  specialty: z.enum(SPECIALTIES as [string, ...string[]]),
  priority: z.enum(PRIORITIES as [string, ...string[]]).default('normal'),
  reason: z.string().max(200).optional(),
  // Cấp số lúc mất mạng (OFF-2): giờ đến theo máy khách và số tạm đã báo cho bệnh nhân.
  arrivedAt: clientTime.optional(),
  proposedNumber: z.number().int().min(1).max(999).optional(),
  // Đăng ký từ xa (planned, appointment): lễ tân cấp số trước khi khách tới quầy (M0).
  remote: z.boolean().optional(),
}).superRefine((b, issue) => {
  // Đăng ký từ xa luôn cần mạng, dùng giờ máy chủ và số kế tiếp của hôm nay: không nhận hai trường chỉ dành cho cấp số lúc
  // mất mạng (nếu nhận, người gọi có thể lùi ngày đăng ký hoặc chiếm một số trống nhỏ hơn, chen trước người đã xếp hàng).
  if (!b.remote) return;
  for (const path of ['arrivedAt', 'proposedNumber'] as const) {
    if (b[path] !== undefined) issue.addIssue({ code: 'custom', path: [path], message: 'Đăng ký từ xa không nhận trường cấp số lúc mất mạng' });
  }
});

/** Mở hồ sơ lúc mất mạng (OFF-3): mốc mở theo máy khách. Không có body là mở bình thường. */
const openBody = z.object({ openedAt: clientTime.optional() }).default({});

const completeBody = z.object({
  clientUuid: z.uuid(),
  exam: z.object({
    reason: z.string().max(300).optional(),
    symptoms: z.string().max(2000).optional(),
    findings: z.string().max(2000).optional(),
    vitals: z
      .object({ temperatureC: num.optional(), pulse: num.optional(), systolic: num.optional(), diastolic: num.optional(), respiratoryRate: num.optional(), spo2: num.optional(), weightKg: num.optional(), heightCm: num.optional() })
      .default({}),
  }),
  diagnoses: z.array(z.string().max(10)).max(10),
  prescription: z
    .object({
      lines: z
        .array(
          z.object({
            drug: z.string().max(100),
            perDose: num.positive().max(1000).optional(),
            timesPerDay: z.number().int().min(1).max(12).optional(),
            days: z.number().int().min(1).max(365).optional(),
            quantity: num.positive().max(10_000).optional(),
            instruction: z.string().max(300).optional(),
          })
        )
        .max(20),
      advice: z.string().max(1000).optional(),
      followUpDays: z.number().int().min(1).max(365).optional(),
      acknowledgements: z.array(z.object({ key: z.string().max(200), reason: z.string().max(300) })).max(30).default([]),
    })
    .optional(),
  // Mở hoặc ký lúc mất mạng (OFF-3): cả hai mốc theo đồng hồ máy khách.
  clientTimes: z.object({ openedAt: clientTime, signedAt: clientTime }).optional(),
  // Máy không có dữ liệu dị ứng lúc ký (OFF-4): máy chủ đòi xác nhận 'allergy-unknown' như máy khách đã đòi.
  allergiesUnknown: z.boolean().optional(),
});

const allergyBody = z.object({ clientUuid: z.uuid(), kind: z.enum(['class', 'ingredient']), value: z.string().min(1).max(100), label: z.string().max(100).optional() });
const historyBody = z.object({ clientUuid: z.uuid(), text: z.string().min(1).max(300) });
const patchBody = z.object({ cccd: z.string().max(20).optional(), birthDate: z.string().max(10).optional() });
const simBody = z.object({ mode: z.enum(['up', 'down']).optional(), failNext: z.number().int().min(0).max(20).optional() });
const metricsQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(14) });
const visitsQuery = z.object({ limit: z.coerce.number().int().min(1).max(50).default(10) });
const pendingQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });
const reconcileQuery = z.object({ limit: z.coerce.number().int().min(1).max(500).default(100) });
const prefetchQuery = z.object({ patients: z.string().max(4000).optional() });
const printedBody = z.object({ printedAt: clientTime.optional() }).default({});

const doctorOf = (ctx: RouteContext, req: { session?: { userId: string; userName: string } }): Doctor => {
  const s = req.session!;
  return { userId: s.userId, name: s.userName, practitionerId: ctx.tenants.users.find((u) => u.id === s.userId)?.practitionerId };
};

const sha256Base64 = (text: string) => createHash('sha256').update(text).digest('base64');

/** Cửa sổ số liệu p50 theo bác sĩ cho ETA (Lớp 1). Dùng chung bởi /api/queue và /reminder-preview. */
const ETA_METRICS_DAYS = 14;
const ETA_METRICS_LIMIT = 1000;
/** Lệch ETA > 15 phút so với giờ đã báo khách gần nhất → cờ cảnh báo lễ tân (AC-6.2). KHÔNG phải ngưỡng gửi tin. */
const ETA_WARN_MS = 15 * 60_000;

/**
 * Làm giàu một lượt với ETA theo ĐÚNG hai lớp (AC-2.3): Lớp 1 — p50 theo bác sĩ nếu lượt đã gán bác sĩ và có số liệu;
 * Lớp 2 — hằng số dự phòng theo chuyên khoa (rough=true). KHÔNG dùng all.p50. Chỉ tính cho lượt còn chờ.
 */
function enrichEta(item: QueueItem, sorted: QueueItem[], p50: Map<string, number>, now: Date): QueueItem {
  if (item.status !== 'waiting' && item.status !== 'planned-remote') return item;
  // Lượt đang no-show (chưa quay lại) không có ETA xác định — nhất quán với đường nhắc (decideReminder bỏ ETA của no-show).
  if (item.noShow) return item;
  const ahead = peopleAhead(sorted, item);
  const doctorP50 = item.doctorUserId ? p50.get(item.doctorUserId) : undefined;
  const eta = estimateEta({ now, ahead, ...(doctorP50 !== undefined ? { p50Seconds: doctorP50 } : {}), fallbackSeconds: DEFAULT_FALLBACK_SECONDS[item.specialty] });
  const etaWarn = item.lastNotifiedEtaAt ? Math.abs(new Date(eta.at).getTime() - new Date(item.lastNotifiedEtaAt).getTime()) > ETA_WARN_MS : false;
  return { ...item, etaAt: eta.at, etaRough: eta.rough, ...(etaWarn ? { etaWarn: true } : {}) };
}

export function registerClinicalRoutes(api: FastifyInstance, ctx: RouteContext): void {
  // p50 theo bác sĩ đổi theo ngày, không theo giây: giữ theo phòng khám trong TTL, xóa khi phòng khám đó vừa hoàn tất lượt khám.
  const p50Cache = new DoctorP50Cache();
  const doctorP50 = (tenant: string, store: ClinicStore, day: string) => {
    const fromDay = addDays(day, -(ETA_METRICS_DAYS - 1));
    return p50Cache.get(tenant, fromDay, () => store.doctorP50(fromDay, ETA_METRICS_LIMIT));
  };

  // ------------------------------------------------------------------------------------------------ hàng chờ

  api.get('/api/queue', { preHandler: ctx.guard('queue-read', ...ALL_ROLES) }, async (req) => {
    const day = vnDay(ctx.now());
    const store = await ctx.store(req);
    const items = await store.listQueue(day);
    await ctx.record(req, 'queue-read', { resultCount: items.length });
    const sorted = sortQueue(items);
    // Làm giàu ETA tại BFF (không ở web). p50 theo BÁC SĨ (bộ nhớ đệm theo phòng khám); KHÔNG dùng all.p50.
    const p50 = await doctorP50(req.session!.tenant, store, day);
    return { day, items: sorted.map((item) => enrichEta(item, sorted, p50, ctx.now())) };
  });

  api.post('/api/queue', { preHandler: ctx.guard('check-in', ...ALL_ROLES) }, async (req, reply) => {
    const { arrivedAt, proposedNumber, remote, ...body } = checkInBody.parse(req.body);
    const now = ctx.now();
    // Đăng ký từ xa LUÔN là 'appointment' — BFF cưỡng chế bất biến chống chen hàng (requirements §1, AC-1.2),
    // KHÔNG tin `priority` do client gửi: mọi vai trò trong ALL_ROLES (gồm phụ tá) đều gọi được route này, nên
    // nếu dựa vào body thì phụ tá có thể gửi remote:true, priority:'urgent' để chen hàng. Nâng ca khẩn đi qua
    // luồng doctor-only riêng (visit-open / markCalled), không qua đăng ký từ xa.
    const priority = remote ? 'appointment' : body.priority;
    // Giờ đến ở tương lai (đồng hồ máy khách chạy nhanh) thì dùng giờ máy chủ. Đăng ký từ xa: schema đã từ chối
    // `arrivedAt`/`proposedNumber`, và ở đây cũng không chuyển gì xuống kho (giờ máy chủ, số kế tiếp của hôm nay).
    const store = await ctx.store(req);
    const result = await store.checkIn(
      { ...body, specialty: body.specialty as 'noi' | 'nhi', priority: priority as 'normal' | 'appointment' | 'urgent', ...(remote ? { remote: true } : {}) },
      now,
      remote ? {} : { arrivedAt: plausibleClientTime(arrivedAt, now), proposedNumber }
    );
    if (!result) return reply.code(404).send({ error: 'not-found' });
    // Đăng ký từ xa ghi action riêng; không ghi SĐT/tên/nội dung (chỉ id + số).
    await ctx.record(req, remote ? 'remote-register' : 'check-in', {
      resourceIds: [result.item.patientId, result.item.id],
      resultCount: result.created ? 1 : 0,
      ...(arrivedAt ? { queryKind: 'offline', clientTs: arrivedAt } : {}),
    });
    // Đăng ký từ xa: màn hình xác nhận cần giờ ước tính NGAY (AC-5.2) — làm giàu item bằng cùng nguồn ETA ở BFF
    // như GET /api/queue (không để web tự tính). Tải lại hàng chờ một lần và lấy đúng item vừa tạo.
    if (remote) {
      const day = vnDay(now);
      const listed = await store.listQueue(day);
      // Đọc ngay sau khi ghi có thể chưa thấy lượt vừa tạo: dùng chính lượt kho vừa trả để vẫn tính được ETA.
      const mine = listed.find((i) => i.id === result.item.id) ?? result.item;
      const sorted = sortQueue([...listed.filter((i) => i.id !== mine.id), mine]);
      const enriched = enrichEta(mine, sorted, await doctorP50(req.session!.tenant, store, day), ctx.now());
      // Không tính được (ví dụ gửi lại cho một lượt đã hủy): nói rõ để màn xác nhận báo, không im lặng bỏ dòng giờ ước tính.
      const item: QueueItem = enriched.etaAt ? enriched : { ...enriched, etaUnavailable: true };
      return reply.code(result.created ? 201 : 200).send({ item, created: result.created });
    }
    return reply.code(result.created ? 201 : 200).send(result);
  });

  api.post('/api/queue/:id/cancel', { preHandler: ctx.guard('queue-cancel', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const outcome = await (await ctx.store(req)).cancelVisit(id);
    if (outcome === 'not-found') return reply.code(404).send({ error: 'not-found' });
    if (outcome === 'not-waiting') return reply.code(409).send({ error: 'not-waiting', message: 'Chỉ hủy được lượt đang chờ hoặc đã đăng ký chưa tới' });
    await ctx.record(req, 'queue-cancel', { resourceIds: [id] });
    return { ok: true };
  });

  // Lễ tân check-in một lượt đăng ký từ xa (planned → arrived) khi khách tới quầy.
  api.post('/api/queue/:id/checkin', { preHandler: ctx.guard('remote-arrive', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const outcome = await (await ctx.store(req)).arriveRemote(id, ctx.now());
    if (outcome === 'not-found') return reply.code(404).send({ error: 'not-found' });
    if (outcome === 'not-planned') return reply.code(409).send({ error: 'not-planned', message: 'Chỉ check-in được lượt đã đăng ký chưa tới' });
    await ctx.record(req, 'remote-arrive', { resourceIds: [id] });
    return { ok: true };
  });

  // Bác sĩ "gọi tiếp" khi tới lượt mà khách chưa có mặt: đánh dấu lượt N là "chưa có mặt", giữ planned. KHÔNG tự mở lượt kế.
  api.post('/api/queue/:id/no-show', { preHandler: ctx.guard('remote-no-show', ...CLINICAL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const outcome = await (await ctx.store(req)).markNoShow(id, ctx.now());
    if (outcome === 'not-found') return reply.code(404).send({ error: 'not-found' });
    if (outcome === 'not-waiting') return reply.code(409).send({ error: 'not-waiting', message: 'Chỉ đánh dấu được lượt đã đăng ký chưa tới' });
    await ctx.record(req, 'remote-no-show', { resourceIds: [id] });
    return { ok: true };
  });

  // Xem trước tin nhắc giờ chờ (M0: MÔ PHỎNG, không gửi). Không ghi nội dung tin vào nhật ký.
  // Chỉ đọc Encounter + tên/SĐT bệnh nhân (reminderContext), KHÔNG dị ứng/tiền sử. Chỉ chấp nhận lượt CÒN có thể nhắc.
  api.get('/api/queue/:id/reminder-preview', { preHandler: ctx.guard('reminder-preview', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const store = await ctx.store(req);
    const context = await store.reminderContext(id);
    if (!context) return reply.code(404).send({ error: 'not-found' });
    const day = vnDay(ctx.now());
    const items = sortQueue(await store.listQueue(day));
    // Chỉ cho xem trước lượt còn có thể nhắc (waiting / planned-remote). Lượt đang khám/đã xong/đã hủy → 409 (không dựa vào UI).
    const target = plannableVisits(items).find((i) => i.id === id);
    if (!target) return reply.code(409).send({ error: 'not-plannable', message: 'Chỉ xem trước tin nhắc cho lượt đang chờ hoặc đã đăng ký chưa tới' });
    const now = ctx.now();
    const enriched = enrichEta(target, items, await doctorP50(req.session!.tenant, store, day), now);
    const clinic = ctx.tenants.tenants.find((t) => t.slug === req.session!.tenant)!;
    // Cùng đường quyết định với bộ gửi (chạy thử, không ghi gì): mốc do `selectMilestone`, gửi-hay-chưa do `decideReminder`.
    const input = { now, ahead: peopleAhead(items, target), etaAt: enriched.etaAt, noShow: !!target.noShow, state: context.reminder, policy: DEFAULT_SPAM_POLICY };
    const { milestone } = selectMilestone(input);
    const decision = decideReminder(input);
    const dryRun = { wouldSend: decision.send, reason: decision.reason };
    // Kênh theo SĐT HỢP LỆ (normalizePhone), không theo việc trường có chữ: số cũ/nhập sai thì không có kênh gửi được.
    // M0 chưa có nguồn liên hệ Zalo riêng trên hồ sơ bệnh nhân → hasZalo=false (nhánh Zalo phụ nối nguồn thật ở M1).
    const phone = context.patient.phone ? normalizePhone(context.patient.phone) : undefined;
    const channel = pickChannel(phone !== undefined, false);
    await ctx.record(req, 'reminder-preview', { resourceIds: [context.patient.id, id] });
    if (!milestone) {
      return { simulated: true, channel: channel ?? null, recipient: null, lines: [], milestone: null, ...dryRun, note: 'Hiện không có tin nào cần gửi cho lượt này' };
    }
    const base = { clinic: clinic.name, patientName: context.patient.fullName, number: target.number, ...(enriched.etaAt ? { etaAt: enriched.etaAt } : {}), milestone, ...(phone ? { phone } : {}) };
    if (!channel) {
      // Không có kênh gửi được: dựng tin minh họa (kênh sms để hiện nội dung) nhưng báo rõ sẽ không gửi được.
      const msg = reminderMessage({ ...base, channel: 'sms' });
      return { simulated: true, channel: null, recipient: null, lines: msg.lines, milestone, ...dryRun, note: 'Chưa có số điện thoại hợp lệ: sẽ không gửi được' };
    }
    const msg: ReminderMessage = reminderMessage({ ...base, channel });
    return { simulated: true, channel, recipient: msg.recipient ?? null, lines: msg.lines, milestone, ...dryRun };
  });

  // Nạp trước cho lúc mất mạng (OFF-4): tóm tắt và dị ứng của người đang chờ hoặc đang khám hôm nay, không ai khác.
  api.get('/api/queue/prefetch', { preHandler: ctx.guard('queue-prefetch', ...ALL_ROLES) }, async (req) => {
    const { patients } = prefetchQuery.parse(req.query);
    const ids = patients?.split(',').filter((id) => UUID_RE.test(id));
    const day = vnDay(ctx.now());
    const result = await (await ctx.store(req)).prefetchQueue(day, ids);
    await ctx.record(req, 'queue-prefetch', { resultCount: result.length, resourceIds: result.map((r) => r.patient.id) });
    return { day, patients: result };
  });

  // Màn hình chờ: chỉ số thứ tự và chữ cái đầu. Không ghi nhật ký từng lần (tải lại mỗi vài giây) vì không có dữ liệu cá nhân đầy đủ.
  api.get('/api/display', async (req) => {
    const tenant = ctx.tenants.tenants.find((t) => t.slug === req.session!.tenant)!;
    const items = await (await ctx.store(req)).listQueue(vnDay(ctx.now()));
    return toDisplayBoard(tenant.name, items, ctx.now());
  });

  // ------------------------------------------------------------------------------------------------- khám

  api.post('/api/visits/:id/open', { preHandler: ctx.guard('visit-open', ...CLINICAL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const { openedAt } = openBody.parse(req.body ?? {});
    const now = ctx.now();
    const result = await (await ctx.store(req)).openVisit(id, doctorOf(ctx, req), now, plausibleClientTime(openedAt, now));
    if (result.kind === 'not-found') return reply.code(404).send({ error: 'not-found' });
    if (result.kind === 'closed') return reply.code(409).send({ error: 'closed', message: 'Lượt khám đã kết thúc hoặc đã hủy' });
    if (result.kind === 'taken') return reply.code(409).send({ error: 'taken', message: `Hồ sơ đang do ${result.doctorName ?? 'người khác'} khám` });
    await ctx.record(req, 'visit-open', { resourceIds: [result.context.patient.id, id], ...(openedAt ? { queryKind: 'offline', clientTs: openedAt } : {}) });
    return result.context;
  });

  // T-IDEM-2b: lượt khám đã đóng mà thiếu bản ghi (lỗi ghi dở trước PR #14). Chỉ chủ phòng khám; chỉ đọc và báo, không ghi bù dữ
  // liệu lâm sàng. Nhật ký truy cập ghi số lượt thiếu, không id bệnh nhân. Khai báo trước ':id' để "scan-closed" không bị hiểu là id.
  api.get('/api/visits/scan-closed', { preHandler: ctx.guard('visit-scan', 'owner') }, async (req) => {
    const { limit } = reconcileQuery.parse(req.query);
    const result = await (await ctx.store(req)).scanClosedVisits(limit);
    await ctx.record(req, 'visit-scan', { resultCount: result.gaps.length });
    return result;
  });

  api.get('/api/visits/:id', { preHandler: ctx.guard('visit-read', ...CLINICAL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const context = await (await ctx.store(req)).readVisit(id);
    if (!context) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'visit-read', { resourceIds: [context.patient.id, id] });
    return context;
  });

  api.post('/api/visits/:id/complete', { preHandler: ctx.guard('visit-complete', ...CLINICAL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const body = completeBody.parse(req.body);
    const store = await ctx.store(req);
    const now = ctx.now();
    // Ký lúc mất mạng: giờ ký của máy khách là giờ trên tờ đơn đã in, nên mã đơn và tuổi tính theo giờ đó (OFF-1, OFF-3).
    const signedAt = body.clientTimes ? new Date(body.clientTimes.signedAt) : now;
    const offline = body.clientTimes ? { queryKind: 'offline', clientTs: body.clientTimes.signedAt } : {};
    const context = await store.readVisit(id);
    if (!context) return reply.code(404).send({ error: 'not-found' });

    const diagnoses: Icd10Entry[] = [];
    for (const code of new Set(body.diagnoses)) {
      const entry = getIcd10(code);
      if (!entry) throw new DomainError('invalid-diagnosis', `Mã ICD-10 không có trong danh mục: ${code}`);
      diagnoses.push(entry);
    }
    if (diagnoses.length === 0) throw new DomainError('invalid-diagnosis', 'Cần ít nhất một chẩn đoán');

    let prescription: PrescriptionToSign | undefined;
    // Gửi lại sau khi đã hoàn tất (visit.status = done) bỏ qua kiểm tra quy tắc: store trả về kết quả cũ hoặc báo đã đóng.
    if (body.prescription && context.visit.status === 'in-exam') {
      const lines: LineInput[] = body.prescription.lines;
      // Kiểm tra lại ở server bằng cùng bộ quy tắc với giao diện: không tin client.
      const findings = checkPrescription(
        lines,
        {
          specialty: context.visit.specialty,
          patient: { ageYears: ageInYears(context.patient.birthDate, signedAt), hasCccd: !!context.patient.cccdMasked, weightKg: body.exam.vitals.weightKg },
          allergies: context.allergies.map(toRuleAllergy),
          allergiesKnown: !body.allergiesUnknown,
          diagnoses: diagnoses.map((d) => d.code),
        },
        ctx.rules
      );
      const verdict = judge(findings, body.prescription.acknowledgements);
      if (!verdict.canSign) {
        await ctx.record(req, 'visit-complete', { outcome: 'denied', resourceIds: [context.patient.id, id], ...offline });
        return reply.code(422).send({ error: 'rules-not-satisfied', blocking: verdict.blocking, unacknowledged: verdict.unacknowledged });
      }
      const signed: SignedLine[] = lines.map((input) => {
        const drug = getDrug(input.drug)!; // đã được quy tắc 'unknown-drug' chặn nếu không có
        return { drug, input, resolved: resolveLine(drug, input) };
      });
      // Mã đơn sinh xác định từ clientUuid: gửi lại sau lỗi giữa chừng cho đúng cùng một mã.
      const bytes = createHash('sha256').update(body.clientUuid.toLowerCase()).digest();
      prescription = {
        code: makePrescriptionCode(vnDay(signedAt), bytes),
        lines: signed,
        advice: body.prescription.advice,
        followUpDays: body.prescription.followUpDays,
        acks: verdict.acknowledged.map((a) => ({ key: a.key, message: a.message, reason: a.reason })),
        digestBase64: sha256Base64,
      };
    }

    const result = await store.completeVisit({ clientUuid: body.clientUuid, encounterId: id, doctor: doctorOf(ctx, req), now, clientTimes: body.clientTimes, exam: body.exam, diagnoses, prescription });
    if (result.kind === 'not-found') return reply.code(404).send({ error: 'not-found' });
    if (result.kind === 'not-open') return reply.code(409).send({ error: 'not-open', message: 'Chưa mở hồ sơ hoặc hồ sơ do người khác khám' });
    if (result.kind === 'already-closed') return reply.code(409).send({ error: 'already-closed', message: 'Lượt khám đã được kết thúc' });
    if (result.kind === 'incomplete') {
      // Ghi dở: một số mục lỗi. Báo lỗi tạm thời; gửi lại cùng clientUuid sẽ hoàn tất mà không tạo bản ghi trùng.
      req.log.warn({ failed: result.failed.map((f) => ({ i: f.index, s: f.status })) }, 'hoàn tất lượt khám ghi dở');
      await ctx.record(req, 'visit-complete', { outcome: 'error', resourceIds: [context.patient.id, id], ...offline });
      return reply.code(503).send({ error: 'incomplete', retry: true, message: 'Lưu chưa trọn vẹn, hãy bấm lại: dữ liệu sẽ không bị trùng.' });
    }
    // Số đo thời gian khám của phòng khám vừa đổi: lần đọc hàng chờ sau tính lại p50.
    if (!result.replayed) p50Cache.invalidate(req.session!.tenant);
    await ctx.record(req, 'visit-complete', { resourceIds: [context.patient.id, id], resultCount: result.visit.prescription?.lines.length ?? 0, ...offline });
    return reply.code(result.replayed ? 200 : 201).send({ visit: result.visit, prescription: result.visit.prescription, replayed: result.replayed });
  });

  // ---------------------------------------------------------------------------------- hồ sơ bệnh nhân: nền

  api.patch('/api/patients/:id', { preHandler: ctx.guard('update', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = patientParams.parse(req.params);
    const patient = await (await ctx.store(req)).updatePatient(id, patchBody.parse(req.body));
    if (!patient) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'update', { resourceIds: [id] });
    return { patient };
  });

  api.get('/api/patients/:id/allergies', { preHandler: ctx.guard('note-read', ...ALL_ROLES) }, async (req) => {
    const { id } = patientParams.parse(req.params);
    const allergies = await (await ctx.store(req)).listAllergies(id);
    await ctx.record(req, 'note-read', { resourceIds: [id], resultCount: allergies.length });
    return { allergies };
  });

  api.post('/api/patients/:id/allergies', { preHandler: ctx.guard('note-write', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = patientParams.parse(req.params);
    const allergy = await (await ctx.store(req)).addAllergy(id, allergyBody.parse(req.body), ctx.now());
    if (!allergy) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'note-write', { resourceIds: [id, allergy.id] });
    return reply.code(201).send({ allergy });
  });

  api.delete('/api/patients/:id/allergies/:itemId', { preHandler: ctx.guard('note-write', ...ALL_ROLES) }, async (req, reply) => {
    const { id, itemId } = noteParams.parse(req.params);
    if (!(await (await ctx.store(req)).removeAllergy(id, itemId))) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'note-write', { resourceIds: [id, itemId] });
    return { ok: true };
  });

  // Tiền sử là thông tin lâm sàng: chỉ bác sĩ và chủ phòng khám.
  api.get('/api/patients/:id/medical-history', { preHandler: ctx.guard('note-read', ...CLINICAL_ROLES) }, async (req) => {
    const { id } = patientParams.parse(req.params);
    const history = await (await ctx.store(req)).listHistory(id);
    await ctx.record(req, 'note-read', { resourceIds: [id], resultCount: history.length });
    return { history };
  });

  api.post('/api/patients/:id/medical-history', { preHandler: ctx.guard('note-write', ...CLINICAL_ROLES) }, async (req, reply) => {
    const { id } = patientParams.parse(req.params);
    const item = await (await ctx.store(req)).addHistory(id, historyBody.parse(req.body), ctx.now());
    if (!item) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'note-write', { resourceIds: [id, item.id] });
    return reply.code(201).send({ item });
  });

  api.delete('/api/patients/:id/medical-history/:itemId', { preHandler: ctx.guard('note-write', ...CLINICAL_ROLES) }, async (req, reply) => {
    const { id, itemId } = noteParams.parse(req.params);
    if (!(await (await ctx.store(req)).removeHistory(id, itemId))) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'note-write', { resourceIds: [id, itemId] });
    return { ok: true };
  });

  api.get('/api/patients/:id/visits', { preHandler: ctx.guard('history-read', ...CLINICAL_ROLES) }, async (req) => {
    const { id } = patientParams.parse(req.params);
    const { limit } = visitsQuery.parse(req.query);
    const visits = await (await ctx.store(req)).patientVisits(id, limit);
    await ctx.record(req, 'history-read', { resourceIds: [id], resultCount: visits.length });
    return { visits };
  });

  // ------------------------------------------------------------------------------------------- đơn thuốc

  // Khai báo trước ':id' để "pending" không bị hiểu là một id.
  api.get('/api/prescriptions/pending', { preHandler: ctx.guard('prescription-read', ...ALL_ROLES) }, async (req) => {
    const { limit } = pendingQuery.parse(req.query);
    const pending = await (await ctx.store(req)).pendingPrescriptions(limit);
    await ctx.record(req, 'prescription-read', { resultCount: pending.length });
    return { pending };
  });

  // Đối soát khoảng trống ghi kép (A2, F11): tìm đơn đã ký nhưng chưa có việc gửi và xếp lại hàng. Idempotent theo mã đơn.
  // Khai báo trước ':id' để "reconcile" không bị hiểu là một id.
  api.post('/api/prescriptions/reconcile', { preHandler: ctx.guard('prescription-reconcile', ...CLINICAL_ROLES) }, async (req) => {
    const { limit } = reconcileQuery.parse(req.query);
    const result = await (await ctx.store(req)).reconcilePrescriptions(ctx.now(), limit);
    await ctx.record(req, 'prescription-reconcile', { resultCount: result.requeued.length });
    return result;
  });

  api.get('/api/prescriptions/:id', { preHandler: ctx.guard('prescription-read', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const detail = await (await ctx.store(req)).readPrescription(id);
    if (!detail) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'prescription-read', { resourceIds: [detail.prescription.patientId, id] });
    return detail;
  });

  api.get('/api/prescriptions/:id/print', { preHandler: ctx.guard('prescription-print', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const detail = await (await ctx.store(req)).readPrescription(id);
    if (!detail) return reply.code(404).send({ error: 'not-found' });
    const clinic = ctx.tenants.tenants.find((t) => t.slug === req.session!.tenant)!;
    const html = await renderPrescriptionHtml(detail, clinic.name);
    await ctx.record(req, 'prescription-print', { resourceIds: [detail.prescription.patientId, id] });
    return reply.type('text/html; charset=utf-8').send(html);
  });

  // Ghi nhật ký một lần in làm lúc mất mạng (trình duyệt in từ dữ liệu trên máy, không qua /print).
  api.post('/api/prescriptions/:id/printed', { preHandler: ctx.guard('prescription-print', ...ALL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const { printedAt } = printedBody.parse(req.body ?? {});
    const detail = await (await ctx.store(req)).readPrescription(id);
    if (!detail) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'prescription-print', { resourceIds: [detail.prescription.patientId, id], queryKind: 'offline', ...(printedAt ? { clientTs: printedAt } : {}) });
    return { ok: true };
  });

  api.post('/api/prescriptions/:id/retry', { preHandler: ctx.guard('prescription-retry', ...CLINICAL_ROLES) }, async (req, reply) => {
    const { id } = idParams.parse(req.params);
    const outcome = await (await ctx.store(req)).retryPrescription(id, ctx.now());
    if (outcome === 'not-found') return reply.code(404).send({ error: 'not-found' });
    if (outcome === 'not-retryable') return reply.code(409).send({ error: 'not-retryable', message: 'Đơn đã gửi xong' });
    await ctx.record(req, 'prescription-retry', { resourceIds: [id] });
    return { ok: true };
  });

  // ---------------------------------------------------------------------------- cổng mô phỏng (chỉ demo)

  api.get('/api/sim/gateway', { preHandler: ctx.guard('gateway-sim', ...CLINICAL_ROLES) }, async (req, reply) => {
    if (!ctx.simulator) return reply.code(404).send({ error: 'not-found' });
    return { simulated: true, state: ctx.simulator.get(req.session!.tenant) };
  });

  api.post('/api/sim/gateway', { preHandler: ctx.guard('gateway-sim', ...CLINICAL_ROLES) }, async (req, reply) => {
    if (!ctx.simulator) return reply.code(404).send({ error: 'not-found' });
    const state = ctx.simulator.set(req.session!.tenant, simBody.parse(req.body));
    await ctx.record(req, 'gateway-sim', { queryKind: `${state.mode}:${state.failNext}` });
    return { simulated: true, state };
  });

  // --------------------------------------------------------------------------------------------- số đo

  api.get('/api/metrics/visits', { preHandler: ctx.guard('metrics-read', ...CLINICAL_ROLES) }, async (req) => {
    const { days } = metricsQuery.parse(req.query);
    const to = vnDay(ctx.now());
    const from = addDays(to, -(days - 1));
    const { visits, truncated } = await (await ctx.store(req)).finishedVisits(from, 1000);
    const s = req.session!;
    // Bác sĩ chỉ thấy số của chính mình; chủ phòng khám thấy tất cả.
    const visible = s.role === 'owner' ? visits : visits.filter((v) => v.doctorUserId === s.userId);
    await ctx.record(req, 'metrics-read', { resultCount: visible.length });
    return computeMetrics(visible, { from, to, truncated });
  });
}
