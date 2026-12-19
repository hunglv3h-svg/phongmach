import type { Appointment, Encounter, Patient } from '@medplum/fhirtypes';
import { EXTENSIONS, SYSTEMS, toPatientSummary } from '@phongmach/fhir-vn-model';
import type { AppointmentView } from './dto.js';
import { addDays, vnDay, vnTime } from './time.js';

/**
 * FHIR buộc lịch đã đặt phải có `end` (app-2, app-3). Phòng mạch không chia khung giờ: số phút này không có nghĩa nghiệp vụ,
 * không hiện ra đâu và không dùng để chặn trùng giờ.
 */
const NOMINAL_MINUTES = 15;

const startOf = (day: string, time: string): string => `${day}T${time}:00+07:00`;
const span = (start: string): Pick<Appointment, 'start' | 'end'> => ({ start, end: new Date(Date.parse(start) + NOMINAL_MINUTES * 60_000).toISOString() });

/** Giờ hẹn luôn là giờ Việt Nam, bất kể múi giờ của máy chủ hay máy khách. `day` YYYY-MM-DD, `time` HH:MM. */
export interface AppointmentSlot {
  day: string;
  time: string;
}

export interface NewAppointmentInput extends AppointmentSlot {
  clientUuid: string;
  patientId: string;
}

export function buildAppointment(input: NewAppointmentInput): Appointment {
  return {
    resourceType: 'Appointment',
    status: 'booked',
    identifier: [{ system: SYSTEMS.clientUuid, value: input.clientUuid.toLowerCase() }],
    ...span(startOf(input.day, input.time)),
    participant: [{ actor: { reference: `Patient/${input.patientId}` }, status: 'accepted' }],
  };
}

export type AppointmentChange = { kind: 'move'; to: AppointmentSlot } | { kind: 'cancel' } | { kind: 'reminded'; at: Date | undefined };

/** Đổi sang giờ khác thì bỏ dấu "đã nhắc": lời nhắc cũ nói giờ cũ. */
export function changeAppointment(a: Appointment, change: AppointmentChange): Appointment {
  const { extension, ...rest } = a;
  const others = (extension ?? []).filter((x) => x.url !== EXTENSIONS.remindedAt);
  const withReminder = (at: string | undefined): Appointment => {
    const next = at ? [...others, { url: EXTENSIONS.remindedAt, valueDateTime: at }] : others;
    return { ...rest, ...(next.length ? { extension: next } : {}) };
  };
  switch (change.kind) {
    case 'cancel':
      return { ...a, status: 'cancelled' };
    case 'reminded':
      return withReminder(change.at?.toISOString());
    case 'move': {
      const start = startOf(change.to.day, change.to.time);
      return Date.parse(start) === Date.parse(a.start ?? '') ? a : { ...withReminder(undefined), ...span(start) };
    }
  }
}

export const appointmentPatientId = (a: Appointment): string | undefined =>
  a.participant?.map((p) => p.actor?.reference).find((r) => r?.startsWith('Patient/'))?.slice('Patient/'.length);

/**
 * Lượt khám đang dùng lịch hẹn này. Suy ra từ `Encounter.appointment`, không ghi thêm gì vào lịch hẹn nên không có hai nơi để lệch.
 * Mỗi lịch hẹn ưu tiên một lượt; lượt bị hủy thì lịch dùng lại được.
 */
export function appointmentVisit(appointmentId: string, visits: Encounter[]): AppointmentView['visit'] {
  const mine = visits.filter((e) => e.status !== 'cancelled' && e.appointment?.some((r) => r.reference === `Appointment/${appointmentId}`));
  return mine.length === 0 ? undefined : mine.every((e) => e.status === 'planned') ? 'registered' : 'arrived';
}

export function toAppointmentView(a: Appointment, patient: Patient | undefined, visits: Encounter[]): AppointmentView | undefined {
  const patientId = appointmentPatientId(a);
  if (!a.id || !a.start || !patientId) return undefined;
  const at = new Date(a.start);
  const summary = patient ? toPatientSummary(patient) : undefined;
  const visit = appointmentVisit(a.id, visits);
  const remindedAt = a.extension?.find((x) => x.url === EXTENSIONS.remindedAt)?.valueDateTime;
  return {
    id: a.id,
    patientId,
    patientName: summary?.fullName ?? '(không rõ)',
    ...(summary?.phone ? { phone: summary.phone } : {}),
    day: vnDay(at),
    time: vnTime(at),
    ...(remindedAt ? { remindedAt } : {}),
    ...(visit ? { visit } : {}),
  };
}

/** Ngày gợi ý = ngày ký đơn (giờ Việt Nam) + số ngày tái khám; đã qua thì không gợi ý. */
export function suggestFollowUpDay(signedAt: string, followUpDays: number | undefined, today: string): string | undefined {
  if (followUpDays === undefined) return undefined;
  const day = addDays(vnDay(new Date(signedAt)), followUpDays);
  return day >= today ? day : undefined;
}
