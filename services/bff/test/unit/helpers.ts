import { Writable } from 'node:stream';
import type { Appointment } from '@medplum/fhirtypes';
import type { Icd10Entry } from '@phongmach/catalogs';
import {
  appointmentPatientId,
  buildAppointment,
  buildCheckIn,
  changeAppointment,
  nextNumber,
  toAppointmentView,
  toQueueItem,
  type AllergyView,
  type AppointmentChange,
  type AppointmentSlot,
  type AppointmentView,
  type CheckInInput,
  type HistoryItem,
  type NewAppointmentInput,
  type PendingPrescription,
  type PrescriptionDetail,
  type PrescriptionSummary,
  type QueueItem,
  type QueuePatient,
  type ReminderState,
  type VisitContext,
  type VisitSummary,
} from '@phongmach/clinical';
import { vnDay } from '@phongmach/clinical';
import { buildPatient, type NewPatientInput, type PatientSummary, type SearchIntent, toPatientSummary } from '@phongmach/fhir-vn-model';
import { MemoryAuditSink, type AuditSink } from '../../src/audit.js';
import { buildApp, type AppDeps } from '../../src/app.js';
import { SessionService } from '../../src/session.js';
import type { CheckInOptions, ClinicStore, CompleteCommand, CompleteResult, Doctor, FinishedVisit, OpenResult, OutboxJob, PatientSearchResult, ReconcileResult, ReminderContext, StoreFactory } from '../../src/store.js';
import { parseTenantsFile } from '../../src/tenants.js';

export const tenantsFile = parseTenantsFile({
  tenants: [
    { slug: 'a', name: 'Phòng khám A', projectId: 'pa', clientId: 'ca', secret: 'sa' },
    { slug: 'b', name: 'Phòng khám B', projectId: 'pb', clientId: 'cb', secret: 'sb' },
  ],
  users: [
    { id: 'a-owner', name: 'Chủ A', role: 'owner', tenant: 'a', practitionerId: 'pr-a-owner' },
    { id: 'a-doctor', name: 'BS. Hà', role: 'doctor', tenant: 'a', practitionerId: 'pr-a-doctor' },
    { id: 'a-doctor2', name: 'BS. Lan', role: 'doctor', tenant: 'a', practitionerId: 'pr-a-doctor2' },
    { id: 'a-assistant', name: 'Phụ tá A', role: 'assistant', tenant: 'a' },
    { id: 'b-owner', name: 'Chủ B', role: 'owner', tenant: 'b' },
    { id: 'b-doctor', name: 'BS. B', role: 'doctor', tenant: 'b', practitionerId: 'pr-b-doctor' },
  ],
});

interface FakeVisit {
  item: QueueItem;
  clientUuid: string;
  completedBy?: string;
  result?: VisitSummary;
}

/** Kho giả trong bộ nhớ, tách riêng từng phòng khám, ghi lại những lần được gọi. */
export class FakeStore implements ClinicStore {
  patients = new Map<string, PatientSummary & { clientUuid: string }>();
  visits = new Map<string, FakeVisit>();
  allergies = new Map<string, AllergyView & { patientId: string }>();
  history = new Map<string, HistoryItem & { patientId: string }>();
  completions: CompleteCommand[] = [];
  checkIns: Array<{ input: CheckInInput; options: CheckInOptions }> = [];
  opens: Array<{ id: string; openedAt?: Date | undefined }> = [];
  prefetches: Array<{ day: string; patientIds?: string[] | undefined }> = [];
  retried: string[] = [];
  searches: SearchIntent[] = [];
  /** Kết quả ép sẵn cho lần hoàn tất kế tiếp (để thử nhánh lỗi). */
  forceComplete?: CompleteResult;
  finished: FinishedVisit[] = [];
  jobs: OutboxJob[] = [];
  claimResult = true;
  outbox: Array<{ op: 'complete' | 'fail'; taskId: string; detail: string; retryable?: boolean }> = [];
  dueError?: Error;
  /** p50 theo bác sĩ (userId → giây) mà doctorP50 trả về, và các lần doctorP50 được gọi (kiểm bộ nhớ đệm). */
  p50 = new Map<string, number>();
  p50Calls: Array<{ fromDay: string; limit: number }> = [];
  /** Trạng thái nhắc đã lưu theo id lượt (mặc định chưa gửi tin nào). */
  reminderStates = new Map<string, ReminderState>();

  constructor(readonly tenant: string) {}

  async searchPatients(intent: SearchIntent): Promise<PatientSearchResult> {
    this.searches.push(intent);
    const results = intent.kind === 'phone' ? [...this.patients.values()].filter((p) => p.phone === intent.phone) : [...this.patients.values()];
    return { results, hasMore: false };
  }
  async createPatient(input: NewPatientInput) {
    const existing = [...this.patients.values()].find((p) => p.clientUuid === input.clientUuid);
    if (existing) return { patient: existing, created: false };
    const built = buildPatient(input);
    const patient = { ...toPatientSummary({ ...built, id: crypto.randomUUID() }), clientUuid: input.clientUuid };
    this.patients.set(patient.id, patient);
    return { patient, created: true };
  }
  async readPatient(id: string) {
    return this.patients.get(id);
  }
  async updatePatient(id: string, patch: { cccd?: string | undefined; birthDate?: string | undefined }) {
    const p = this.patients.get(id);
    if (!p) return undefined;
    if (patch.cccd) p.cccdMasked = `${patch.cccd.slice(0, 3)}******${patch.cccd.slice(-3)}`;
    if (patch.birthDate) p.birthDate = patch.birthDate;
    return p;
  }

  async checkIn(input: CheckInInput, now: Date, options: CheckInOptions = {}) {
    this.checkIns.push({ input, options });
    const patient = this.patients.get(input.patientId);
    if (!patient) return undefined;
    const existing = [...this.visits.values()].find((v) => v.clientUuid === input.clientUuid);
    if (existing) return { item: existing.item, created: false };
    const arrived = options.arrivedAt ?? now;
    const encs = [...this.visits.values()].map((v) => ({ ...buildCheckIn({ ...input, patientId: v.item.patientId }, { day: vnDay(arrived), number: v.item.number, now: arrived }) }));
    const next = nextNumber(encs);
    const taken = new Set([...this.visits.values()].map((v) => v.item.number));
    const number = options.proposedNumber && options.proposedNumber <= next && !taken.has(options.proposedNumber) ? options.proposedNumber : next;
    const enc = { ...buildCheckIn(input, { day: vnDay(arrived), number, now: arrived }), id: crypto.randomUUID() };
    const item = toQueueItem(enc, { ...buildPatient({ clientUuid: input.clientUuid, fullName: patient.fullName }), id: patient.id, ...(patient.birthDate ? { birthDate: patient.birthDate } : {}) })!;
    this.visits.set(item.id, { item, clientUuid: input.clientUuid });
    return { item, created: true };
  }
  async listQueue() {
    return [...this.visits.values()].map((v) => v.item);
  }
  appointments = new Map<string, Appointment>();
  private view = (a: Appointment): AppointmentView => {
    const p = this.patients.get(appointmentPatientId(a)!)!;
    return { ...toAppointmentView(a, undefined, [])!, patientName: p.fullName, ...(p.phone ? { phone: p.phone } : {}) };
  };
  async createAppointment(input: NewAppointmentInput) {
    if (!this.patients.has(input.patientId)) return undefined;
    const built = buildAppointment(input);
    const existing = [...this.appointments.values()].find((a) => a.identifier![0]!.value === built.identifier![0]!.value);
    const saved = existing ?? { ...built, id: crypto.randomUUID() };
    this.appointments.set(saved.id!, saved);
    return { appointment: this.view(saved), created: !existing };
  }
  async listAppointments(day: string) {
    return [...this.appointments.values()].filter((a) => a.status === 'booked').map(this.view).filter((v) => v.day === day);
  }
  async patientAppointments(patientId: string, today: string) {
    return { upcoming: [...this.appointments.values()].filter((a) => a.status === 'booked').map(this.view).filter((v) => v.patientId === patientId && v.day >= today) };
  }
  async countAppointmentsAt(slot: AppointmentSlot, exceptId?: string) {
    return (await this.listAppointments(slot.day)).filter((v) => v.time === slot.time && v.id !== exceptId).length;
  }
  async changeAppointment(id: string, change: AppointmentChange) {
    const a = this.appointments.get(id);
    if (!a) return 'not-found' as const;
    if (a.status === 'cancelled') return change.kind === 'cancel' ? ('ok' as const) : ('closed' as const);
    this.appointments.set(id, changeAppointment(a, change));
    return 'ok' as const;
  }
  async prefetchQueue(day: string, patientIds?: string[]): Promise<QueuePatient[]> {
    this.prefetches.push({ day, patientIds });
    const ids = new Set(
      [...this.visits.values()].filter((v) => v.item.status === 'waiting' || v.item.status === 'in-exam').map((v) => v.item.patientId).filter((id) => !patientIds || patientIds.includes(id))
    );
    return [...ids].map((id) => ({ patient: this.patients.get(id)!, allergies: [...this.allergies.values()].filter((a) => a.patientId === id) }));
  }
  async cancelVisit(id: string) {
    const v = this.visits.get(id);
    if (!v) return 'not-found' as const;
    if (v.item.status !== 'waiting' && v.item.status !== 'planned-remote') return 'not-waiting' as const;
    v.item = { ...v.item, status: 'cancelled' };
    return 'ok' as const;
  }
  async arriveRemote(id: string, now: Date) {
    const v = this.visits.get(id);
    if (!v) return 'not-found' as const;
    if (v.item.status !== 'planned-remote') return 'not-planned' as const;
    const { noShow, ...rest } = v.item;
    // Như MedplumClinicStore: chỉ lượt đang no-show (đã lỡ lượt) nhận returnedAt.
    v.item = { ...rest, status: 'waiting', checkedInAt: now.toISOString(), ...(noShow && !rest.returnedAt ? { returnedAt: now.toISOString() } : {}) };
    return 'ok' as const;
  }
  async markNoShow(id: string, now: Date) {
    const v = this.visits.get(id);
    if (!v) return 'not-found' as const;
    if (v.item.status !== 'planned-remote') return 'not-waiting' as const;
    void now;
    v.item = { ...v.item, noShow: true };
    return 'ok' as const;
  }
  async doctorP50(fromDay: string, limit: number): Promise<Map<string, number>> {
    this.p50Calls.push({ fromDay, limit });
    return new Map(this.p50);
  }
  async openVisit(id: string, doctor: Doctor, now: Date, openedAt?: Date): Promise<OpenResult> {
    this.opens.push({ id, openedAt });
    const v = this.visits.get(id);
    if (!v) return { kind: 'not-found' };
    if (v.item.status === 'done' || v.item.status === 'cancelled') return { kind: 'closed' };
    if (v.item.status === 'in-exam' && v.item.doctorUserId !== doctor.userId) return { kind: 'taken', doctorName: v.item.doctorName };
    if (v.item.status === 'waiting') v.item = { ...v.item, status: 'in-exam', doctorName: doctor.name, doctorUserId: doctor.userId, calledAt: (openedAt ?? now).toISOString() };
    return { kind: 'ok', context: (await this.readVisit(id))! };
  }
  async readVisit(id: string): Promise<VisitContext | undefined> {
    const v = this.visits.get(id);
    const patient = v && this.patients.get(v.item.patientId);
    if (!v || !patient) return undefined;
    return {
      visit: v.item,
      patient,
      allergies: [...this.allergies.values()].filter((a) => a.patientId === patient.id),
      history: [...this.history.values()].filter((h) => h.patientId === patient.id),
      previous: [],
    };
  }
  async reminderContext(id: string): Promise<ReminderContext | undefined> {
    const v = this.visits.get(id);
    const patient = v && this.patients.get(v.item.patientId);
    if (!v || !patient) return undefined;
    return { visit: v.item, patient: { id: patient.id, fullName: patient.fullName, ...(patient.phone ? { phone: patient.phone } : {}) }, reminder: this.reminderStates.get(id) ?? { sentCount: 0 } };
  }
  async completeVisit(cmd: CompleteCommand): Promise<CompleteResult> {
    if (this.forceComplete) return this.forceComplete;
    const v = this.visits.get(cmd.encounterId);
    if (!v) return { kind: 'not-found' };
    if (v.completedBy === cmd.clientUuid && v.result) return { kind: 'ok', visit: v.result, replayed: true };
    if (v.item.status === 'done' || v.item.status === 'cancelled') return { kind: 'already-closed' };
    if (v.item.status !== 'in-exam' || v.item.doctorUserId !== cmd.doctor.userId) return { kind: 'not-open' };
    this.completions.push(cmd);
    const rx = cmd.prescription;
    const signedAt = cmd.clientTimes?.signedAt ?? cmd.now.toISOString();
    const prescription: PrescriptionSummary | undefined = rx && {
      id: crypto.randomUUID(),
      code: rx.code,
      signedAt,
      signerName: cmd.doctor.name,
      patientId: v.item.patientId,
      lines: rx.lines.map((l) => ({ drug: l.drug.code, name: l.drug.name, unit: l.drug.unit, instruction: l.resolved.instruction, ...(l.resolved.quantity ? { quantity: l.resolved.quantity } : {}) })),
      ...(rx.advice ? { advice: rx.advice } : {}),
      acknowledgements: rx.acks,
      gateway: { taskId: crypto.randomUUID(), status: 'signed', attempts: 0 },
    };
    const visit: VisitSummary = {
      encounterId: v.item.id,
      date: signedAt,
      specialty: v.item.specialty,
      vitals: cmd.exam.vitals,
      diagnoses: cmd.diagnoses.map((d: Icd10Entry) => ({ code: d.code, name: d.name })),
      ...(prescription ? { prescription } : {}),
    };
    v.item = { ...v.item, status: 'done' };
    v.completedBy = cmd.clientUuid;
    v.result = visit;
    return { kind: 'ok', visit, replayed: false };
  }

  async listAllergies(patientId: string) {
    return [...this.allergies.values()].filter((a) => a.patientId === patientId);
  }
  async addAllergy(patientId: string, input: { clientUuid: string; kind: 'class' | 'ingredient'; value: string; label?: string | undefined }) {
    if (!this.patients.has(patientId)) return undefined;
    const a = { id: crypto.randomUUID(), kind: input.kind, value: input.value, label: input.label ?? input.value, patientId };
    this.allergies.set(a.id, a);
    return a;
  }
  async removeAllergy(patientId: string, id: string) {
    return this.allergies.get(id)?.patientId === patientId && this.allergies.delete(id);
  }
  async listHistory(patientId: string) {
    return [...this.history.values()].filter((h) => h.patientId === patientId);
  }
  async addHistory(patientId: string, input: { clientUuid: string; text: string }) {
    if (!this.patients.has(patientId)) return undefined;
    const h = { id: crypto.randomUUID(), text: input.text, patientId };
    this.history.set(h.id, h);
    return h;
  }
  async removeHistory(patientId: string, id: string) {
    return this.history.get(id)?.patientId === patientId && this.history.delete(id);
  }
  async patientVisits(patientId: string) {
    return [...this.visits.values()].filter((v) => v.item.patientId === patientId && v.result).map((v) => v.result!);
  }

  async readPrescription(id: string): Promise<PrescriptionDetail | undefined> {
    for (const v of this.visits.values()) {
      if (v.result?.prescription?.id === id) {
        return { prescription: v.result.prescription, patient: this.patients.get(v.item.patientId)!, diagnoses: v.result.diagnoses, encounterId: v.item.id };
      }
    }
    return undefined;
  }
  async pendingPrescriptions(): Promise<PendingPrescription[]> {
    return [...this.visits.values()].flatMap((v) => {
      const rx = v.result?.prescription;
      return rx?.gateway && rx.gateway.status !== 'sent' ? [{ prescriptionId: rx.id, code: rx.code, signedAt: rx.signedAt, gateway: rx.gateway }] : [];
    });
  }
  async retryPrescription(id: string) {
    const rx = (await this.readPrescription(id))?.prescription;
    if (!rx) return 'not-found' as const;
    if (rx.gateway?.status === 'sent') return 'not-retryable' as const;
    this.retried.push(id);
    return 'ok' as const;
  }

  async finishedVisits() {
    return { visits: this.finished, truncated: false };
  }

  async scanClosedVisits() {
    return { scanned: 0, gaps: [] };
  }

  async dueSends() {
    if (this.dueError) throw this.dueError;
    return this.jobs;
  }
  async claim() {
    return this.claimResult;
  }
  async complete(job: OutboxJob, nationalCode: string) {
    this.outbox.push({ op: 'complete', taskId: job.taskId, detail: nationalCode });
  }
  async fail(job: OutboxJob, error: string, _now: Date, retryable: boolean) {
    this.outbox.push({ op: 'fail', taskId: job.taskId, detail: error, retryable });
  }

  /**
   * Đối soát (A2): một đơn đã ký mà `prescription.gateway` thiếu đại diện cho "có List nhưng mất Task gửi" — nó không hiện ở
   * `pendingPrescriptions`. Quét tạo lại gateway (như tạo lại Task) rồi đưa mã vào `requeued`; gọi lần hai không thêm trùng vì
   * gateway đã có (idempotent theo mã đơn).
   */
  async reconcilePrescriptions(_now: Date, limit: number): Promise<ReconcileResult> {
    const signed = [...this.visits.values()].filter((v) => v.item.status === 'done' && v.result?.prescription).slice(0, limit);
    const requeued: string[] = [];
    for (const v of signed) {
      const rx = v.result!.prescription!;
      if (rx.gateway) continue;
      rx.gateway = { taskId: crypto.randomUUID(), status: 'signed', attempts: 0 };
      requeued.push(rx.code);
    }
    return { scanned: signed.length, requeued };
  }
}

export function makeApp(options: { audit?: AuditSink; logStream?: Writable; simulator?: AppDeps['simulator']; now?: () => Date; rules?: AppDeps['rules']; tenants?: AppDeps['tenants']; rehearsalId?: string } = {}) {
  const stores = new Map<string, FakeStore>();
  const requested: string[] = [];
  const factory: StoreFactory = async (slug) => {
    requested.push(slug);
    if (!stores.has(slug)) stores.set(slug, new FakeStore(slug));
    return stores.get(slug)!;
  };
  const audit = options.audit ?? new MemoryAuditSink();
  const sessions = new SessionService('x'.repeat(40), 60);
  const app = buildApp({
    mode: 'demo',
    tenants: options.tenants ?? tenantsFile,
    stores: factory,
    audit,
    sessions,
    logLevel: options.logStream ? 'info' : 'silent',
    ...(options.logStream ? { logStream: options.logStream } : {}),
    ...(options.simulator ? { simulator: options.simulator } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.rules ? { rules: options.rules } : {}),
    ...(options.rehearsalId ? { rehearsalId: options.rehearsalId } : {}),
  });
  return { app, stores, requested, audit, sessions, factory };
}

export async function login(app: ReturnType<typeof makeApp>['app'], tenant: string, userId: string): Promise<string> {
  const res = await app.inject({ method: 'POST', url: '/api/session', payload: { tenant, userId } });
  if (res.statusCode !== 200) throw new Error(`đăng nhập thử thất bại: ${res.statusCode} ${res.body}`);
  return res.json().token as string;
}

export function captureLogs() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _enc, cb) {
      lines.push(String(chunk));
      cb();
    },
  });
  return { stream, text: () => lines.join('') };
}

/** Các dòng nhật ký đã ghi (chỉ dùng với kho nhật ký trong bộ nhớ của makeApp). */
export const auditEntries = (c: { audit: AuditSink }) => (c.audit as MemoryAuditSink).entries;
