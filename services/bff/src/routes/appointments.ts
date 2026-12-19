import { addDays, vnDay, type AppointmentChange } from '@phongmach/clinical';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AuditAction } from '../audit.js';
import { ALL_ROLES, type RouteContext } from './context.js';

/** Xa hơn nữa gần như chắc là gõ nhầm năm. Đơn cho tái khám tối đa 365 ngày. */
const MAX_DAYS_AHEAD = 730;

const idParams = z.object({ id: z.guid() });
const slotShape = { day: z.iso.date(), time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/) };
const slotBody = z.object(slotShape);
const createBody = z.object({ ...slotShape, clientUuid: z.uuid(), patientId: z.guid() });
const dayQuery = z.object({ day: z.iso.date() });
const sameTimeQuery = z.object({ ...slotShape, except: z.guid().optional() });
const remindedBody = z.object({ reminded: z.boolean() });

/** Lịch hẹn tái khám (T-APPT). Nhắc là nhắc TAY: không route nào ở đây gửi tin (ZNS thuộc T-ZALO). */
export function registerAppointmentRoutes(api: FastifyInstance, ctx: RouteContext): void {
  const badDay = (day: string, reply: FastifyReply): FastifyReply | undefined => {
    const today = vnDay(ctx.now());
    if (day < today) return reply.code(422).send({ error: 'invalid-day', message: 'Ngày hẹn đã qua' });
    if (day > addDays(today, MAX_DAYS_AHEAD)) return reply.code(422).send({ error: 'invalid-day', message: 'Ngày hẹn quá xa (tối đa 2 năm)' });
    return undefined;
  };

  const change = async (req: FastifyRequest, reply: FastifyReply, action: AuditAction, what: AppointmentChange) => {
    const { id } = idParams.parse(req.params);
    const outcome = await (await ctx.store(req)).changeAppointment(id, what);
    if (outcome === 'not-found') return reply.code(404).send({ error: 'not-found' });
    if (outcome === 'closed') return reply.code(409).send({ error: 'closed', message: 'Lịch hẹn đã hủy hoặc đã được cấp số' });
    if (outcome === 'conflict') return reply.code(409).send({ error: 'conflict', message: 'Người khác vừa sửa lịch hẹn này, hãy tải lại' });
    await ctx.record(req, action, { resourceIds: [id] });
    return { ok: true };
  };

  api.post('/api/appointments', { preHandler: ctx.guard('appointment-create', ...ALL_ROLES) }, async (req, reply) => {
    const body = createBody.parse(req.body);
    const bad = badDay(body.day, reply);
    if (bad) return bad;
    const result = await (await ctx.store(req)).createAppointment(body);
    if (!result) return reply.code(404).send({ error: 'not-found' });
    await ctx.record(req, 'appointment-create', { resourceIds: [result.appointment.patientId, result.appointment.id], resultCount: result.created ? 1 : 0 });
    return reply.code(result.created ? 201 : 200).send(result);
  });

  api.get('/api/appointments', { preHandler: ctx.guard('appointment-read', ...ALL_ROLES) }, async (req) => {
    const { day } = dayQuery.parse(req.query);
    const items = await (await ctx.store(req)).listAppointments(day);
    await ctx.record(req, 'appointment-read', { queryKind: 'day', resultCount: items.length, resourceIds: items.map((i) => i.patientId) });
    return { day, today: vnDay(ctx.now()), items };
  });

  // Chỉ trả một số đếm, không có dữ liệu bệnh nhân: không ghi nhật ký (biểu mẫu hỏi lại mỗi lần đổi giờ).
  api.get('/api/appointments/same-time', { preHandler: ctx.guard('appointment-read', ...ALL_ROLES) }, async (req) => {
    const { except, ...slot } = sameTimeQuery.parse(req.query);
    return { count: await (await ctx.store(req)).countAppointmentsAt(slot, except) };
  });

  api.patch('/api/appointments/:id', { preHandler: ctx.guard('appointment-move', ...ALL_ROLES) }, async (req, reply) => {
    const to = slotBody.parse(req.body);
    return badDay(to.day, reply) ?? change(req, reply, 'appointment-move', { kind: 'move', to });
  });

  api.post('/api/appointments/:id/cancel', { preHandler: ctx.guard('appointment-cancel', ...ALL_ROLES) }, (req, reply) => change(req, reply, 'appointment-cancel', { kind: 'cancel' }));

  api.post('/api/appointments/:id/reminded', { preHandler: ctx.guard('appointment-remind', ...ALL_ROLES) }, (req, reply) => {
    const { reminded } = remindedBody.parse(req.body);
    return change(req, reply, 'appointment-remind', { kind: 'reminded', at: reminded ? ctx.now() : undefined });
  });

  api.get('/api/patients/:id/appointments', { preHandler: ctx.guard('appointment-read', ...ALL_ROLES) }, async (req) => {
    const { id } = idParams.parse(req.params);
    const result = await (await ctx.store(req)).patientAppointments(id, vnDay(ctx.now()));
    await ctx.record(req, 'appointment-read', { queryKind: 'patient', resultCount: result.upcoming.length, resourceIds: [id] });
    return { today: vnDay(ctx.now()), ...result };
  });
}
