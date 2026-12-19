import { MedplumClient, OperationOutcomeError, getRateLimitReset, isNotFound, normalizeOperationOutcome } from '@medplum/core';
import type { AllergyIntolerance, Appointment, Bundle, BundleEntry, ClinicalImpression, Condition, Encounter, List, MedicationRequest, Observation, Patient, Resource, Task } from '@medplum/fhirtypes';
import {
  DEFAULT_RETRY,
  appointmentPatientId,
  appointmentVisit,
  buildAllergy,
  buildAppointment,
  buildCheckIn,
  buildHistoryItem,
  buildSendTask,
  changeAppointment,
  claim,
  diagnosisViews,
  failedEntries,
  isDue,
  markCalled,
  markFailed,
  markSent,
  measureVisit,
  nextNumber,
  percentile,
  planCompletion,
  queueNumberOf,
  readReminderState,
  requeue,
  suggestFollowUpDay,
  toAllergyView,
  toAppointmentView,
  toGatewayView,
  toHistoryItem,
  toPrescriptionSummary,
  toQueueItem,
  toVisitSummary,
  vnDay,
  vnDayRange,
  vnTime,
  withdrawAllergy,
  withdrawHistoryItem,
  wasCompletedBy,
  type AllergyView,
  type AppointmentChange,
  type AppointmentSlot,
  type AppointmentView,
  type CheckInInput,
  type HistoryItem,
  type NewAppointmentInput,
  type PatientAppointments,
  type PendingPrescription,
  type PrescriptionDetail,
  type QueueItem,
  type QueuePatient,
  type RetryPolicy,
  type VisitSecondsSource,
  type VisitContext,
  type VisitSummary,
} from '@phongmach/clinical';
import { EXTENSIONS, SYSTEMS, buildPatient, clientUuidQuery, digitsOnly, nameWordTag, patchPatient, phoneSuffixTagQuery, rankByNameWords, rankByPhoneSuffix, stableById, toPatientSummary, type NewPatientInput, type PatientSummary, type SearchIntent } from '@phongmach/fhir-vn-model';
import { DEFAULT_CONFLICT_RETRY, backoff, isConflictEntry, retryOnConflict, type ConflictRetry } from './conflict.js';
import { egressFetch, hostOf } from './egress.js';
import { MAX_COUNTED_SECONDS } from './metrics.js';
import type { GatewayPayload } from './gateway.js';
import { BusyError, type CheckInOptions, type ClinicStore, type ClosedVisitPart, type ClosedVisitScan, type CompleteCommand, type CompleteResult, type Doctor, type FinishedVisit, type OpenResult, type OutboxJob, type PatientSearchResult, type ReconcileResult, type ReminderContext, type StoreFactory } from './store.js';
import type { Tenant } from './tenants.js';

/** Số kết quả "chứa đoạn số" lấy về để lấp chỗ sau những người có số KẾT THÚC bằng đoạn đó (tìm riêng, theo khóa). */
const FRAGMENT_FETCH = 50;
/**
 * Số người cùng 4 số cuối lấy về theo khóa tìm, trước khi lọc theo cả đoạn đã gõ. Ở 20.000 bệnh nhân, nhiều nhất 12 người chung
 * 4 số cuối [Đã đo]; đoạn 3 số thì trung bình 20 người [Phân tích].
 */
const SUFFIX_FETCH = 100;
const QUEUE_MAX = 200;
const CHECK_IN_ATTEMPTS = 5;
/** Số bệnh nhân mỗi lần hỏi dị ứng khi nạp trước (giữ URL ngắn). */
const PREFETCH_CHUNK = 50;
const PREVIOUS_VISITS = 10;
/** Số lịch hẹn đọc mỗi lần. ponytail: phòng mạch vài chục lịch một ngày; quá 1.000 thì phải phân trang. */
const APPOINTMENT_MAX = 1000;
const PROBLEM_LIST = 'http://terminology.hl7.org/CodeSystem/condition-category|problem-list-item';
const SEND_TASK = `${SYSTEMS.task}|send-prescription`;
const PRESCRIPTION_LIST = `${SYSTEMS.task}|prescription`;

const REVINCLUDES = ['Condition:encounter', 'Observation:encounter', 'ClinicalImpression:encounter', 'MedicationRequest:encounter', 'List:encounter'] as const;

const isForbidden = (err: unknown): boolean => err instanceof OperationOutcomeError && err.outcome.id === 'forbidden';
const isPreconditionFailed = (err: unknown): boolean => err instanceof OperationOutcomeError && err.outcome.id === 'precondition-failed';
const refId = (ref: string | undefined, type: string): string | undefined => (ref?.startsWith(`${type}/`) ? ref.slice(type.length + 1) : undefined);
/** id trong `location` của một mục phản hồi (`Loại/id`, có thể kèm `/_history/...`). */
const locationId = (location: string | undefined, type: string): string | undefined => refId(location, type)?.split('/')[0] || undefined;
const ifMatch = (r: Resource): { headers: Record<string, string> } | undefined => (r.meta?.versionId ? { headers: { 'If-Match': `W/"${r.meta.versionId}"` } } : undefined);

/**
 * Medplum báo hết hạn mức FHIR (429 `too-many-requests`; `@medplum/core` đã tự thử lại nếu chỉ phải chờ ngắn) thì ném
 * `BusyError` mang số giây tới lúc Medplum mở lại hạn mức: BFF trả 503 `busy` kèm Retry-After như khi hết lượt thử lại xung đột,
 * không phải 500 (kế hoạch 5.9, giới hạn (m)(2)). Bọc cả client nên mọi lời gọi của kho đi qua một chỗ. Lời ghi của kho gửi
 * lại được (`clientUuid` + `ifNoneExist`, F11); lời đọc thì đọc lại.
 */
export function quotaAsBusy(medplum: MedplumClient): MedplumClient {
  const busy = (err: unknown): unknown =>
    // ponytail: 429 có thân không phải OperationOutcome (ví dụ proxy trả HTML) không nhận ra được vì `@medplum/core` bỏ mã HTTP khi
    // ném lỗi; khi đặt proxy trước Medplum thì bắt mã 429 qua tùy chọn `fetch` của MedplumClient.
    err instanceof OperationOutcomeError && (err.outcome.id === 'too-many-requests' || err.outcome.issue?.[0]?.code === 'throttled') ? new BusyError('fhir-quota', Math.max(1, Math.ceil((getRateLimitReset(err.outcome) ?? 0) / 1000))) : err;
  return new Proxy(medplum, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        const out: unknown = value.apply(target, args);
        // `search`, `readResource`… trả ReadablePromise (không phải Promise) nên nhận mọi thứ có `then`.
        return typeof (out as PromiseLike<unknown> | undefined)?.then === 'function' ? Promise.resolve(out).catch((err: unknown) => Promise.reject(busy(err))) : out;
      };
    },
  });
}

/** Bỏ bản trùng theo id, giữ lần xuất hiện đầu (thứ tự xếp hạng). */
function uniqueById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}

/**
 * Lượt khám vừa hoàn tất, dựng từ các bản ghi Medplum trả về khi ghi (cùng `toVisitSummary` như khi đọc lại).
 * Thiếu bản ghi trong một mục phản hồi thì trả undefined: người gọi đọc lại từ Medplum.
 */
export function completedVisit(encounter: Encounter, written: BundleEntry[], list: List | undefined, patient: Patient | undefined): VisitSummary | undefined {
  if (written.some((e) => !e.resource)) return undefined;
  const all = written.map((e) => e.resource!);
  const of = <T extends Resource>(type: T['resourceType']) => all.filter((r): r is T => r.resourceType === type);
  return toVisitSummary({
    encounter,
    conditions: of<Condition>('Condition'),
    impression: of<ClinicalImpression>('ClinicalImpression')[0],
    observations: of<Observation>('Observation'),
    list,
    requests: of<MedicationRequest>('MedicationRequest'),
    task: of<Task>('Task')[0],
    patientName: patient ? toPatientSummary(patient).fullName : undefined,
  });
}

function entries<T extends Resource>(bundle: Bundle, type: T['resourceType']): T[] {
  return (bundle.entry ?? []).map((e) => e.resource).filter((r): r is T => r?.resourceType === type);
}

export class MedplumClinicStore implements ClinicStore {
  private readonly medplum: MedplumClient;

  constructor(
    medplum: MedplumClient,
    private readonly policy: RetryPolicy = DEFAULT_RETRY,
    private readonly conflict: ConflictRetry = DEFAULT_CONFLICT_RETRY
  ) {
    this.medplum = quotaAsBusy(medplum);
  }

  // ---------------------------------------------------------------------------------------------------- bệnh nhân

  async searchPatients(intent: SearchIntent, limit: number): Promise<PatientSearchResult> {
    switch (intent.kind) {
      case 'empty':
        return { results: [], hasMore: false };
      case 'cccd': {
        const results = (await this.search({ identifier: `${SYSTEMS.cccd}|${intent.cccd}`, _count: String(limit + 1) })).slice(0, limit);
        return { results, hasMore: (await this.count({ identifier: `${SYSTEMS.cccd}|${intent.cccd}` })) > limit };
      }
      case 'phone': {
        const results = (await this.search({ phone: intent.phone, _count: String(limit + 1) })).slice(0, limit);
        return { results, hasMore: (await this.count({ phone: intent.phone })) > limit };
      }
      case 'phone-fragment': {
        // Hai truy vấn song song. `phone:contains` của Medplum không sắp xếp và bị cắt ở _count: khi hơn FRAGMENT_FETCH số chứa đoạn đã gõ
        // (ví dụ "0975", trùng một đầu số), người có số KẾT THÚC bằng đoạn đó có thể nằm ngoài phần trả về [Đã đo, M0-3].
        // Vì vậy những người đó được tìm riêng, chính xác, theo khóa 4 số cuối; kết quả "chứa" chỉ lấp chỗ còn lại,
        // và vẫn đưa ra được hồ sơ tạo trước khi có khóa tìm. `hasMore` đếm trên `phone:contains` (truy vấn bao hẹp nhất Medplum đếm được).
        const [bySuffix, containing, total] = await Promise.all([
          this.search({ _tag: phoneSuffixTagQuery(intent.digits), _count: String(SUFFIX_FETCH) }),
          this.search({ 'phone:contains': intent.digits, _count: String(FRAGMENT_FETCH) }),
          this.count({ 'phone:contains': intent.digits }),
        ]);
        const ending = stableById(bySuffix.filter((p) => p.phone?.endsWith(intent.digits)));
        const results = uniqueById([...ending, ...rankByPhoneSuffix(containing, intent.digits)]).slice(0, limit);
        return { results, hasMore: total > limit };
      }
      case 'name': {
        // Hai truy vấn song song, mỗi từ là một điều kiện AND. Tham số `name` của Medplum khớp theo ĐẦU TỪ ("an" ra cả "Anh"),
        // không sắp xếp: người khớp đúng cả từ có thể bị đẩy ra ngoài _count [Đã đo, M0-3]. Người khớp đúng từng từ được tìm riêng
        // theo khóa; kết quả theo đầu từ (tên không dấu khớp nhờ HumanName không dấu thêm lúc tạo, T-NAME) lấp chỗ còn lại.
        const exact = new URLSearchParams();
        const prefix = new URLSearchParams();
        for (const token of intent.tokens) {
          exact.append('_tag', nameWordTag(token));
          prefix.append('name', token);
        }
        exact.set('_count', String(limit + 1));
        prefix.set('_count', String(limit + 1));
        const [byWords, byPrefix, totalExact] = await Promise.all([this.search(exact), this.search(prefix), this.count(exact)]);
        const results = uniqueById([...stableById(byWords), ...rankByNameWords(byPrefix, intent.tokens)]).slice(0, limit);
        // `hasMore` đếm trên tập khớp-đúng (_tag AND), đúng ngữ nghĩa câu nhắc "còn người trùng tên". Nhưng hồ sơ cũ chưa có khóa
        // chỉ ra qua nhánh prefix (không vào `_tag` AND), nên nếu riêng nhánh prefix đã tràn limit thì cũng còn người: OR hai điều kiện.
        return { results, hasMore: totalExact > limit || byPrefix.length > limit };
      }
      case 'name+number': {
        // AND tên (khóa từng từ) VÀ đuôi số (khóa 4 số cuối) trong một truy vấn _tag; cộng nhánh prefix lấp hồ sơ cũ chưa có khóa.
        const digits = intent.digits;
        const exact = new URLSearchParams();
        const prefix = new URLSearchParams();
        for (const token of intent.tokens) {
          exact.append('_tag', nameWordTag(token));
          prefix.append('name', token);
        }
        exact.append('_tag', phoneSuffixTagQuery(digits)); // 4+ số: 1 giá trị; 3 số: OR 10 (dấu phẩy)
        exact.set('_count', String(limit + 1));
        prefix.set('_count', String(limit + 1));
        const [byKeys, byPrefix, totalExact] = await Promise.all([this.search(exact), this.search(prefix), this.count(exact)]);
        const endsWithDigits = (p: PatientSummary) => digitsOnly(p.phone ?? '').endsWith(digits); // đoạn >4: lọc lại đuôi thật
        const keysEnding = stableById(byKeys.filter(endsWithDigits));
        const prefixEnding = stableById(byPrefix.filter(endsWithDigits));
        const results = uniqueById([...keysEnding, ...prefixEnding]).slice(0, limit);
        // `hasMore` lấy từ truy vấn đếm tập khớp-đúng (tên + đuôi). UI không hiện câu nhắc cho `name+number` (đã có số); tính để nhất quán kiểu.
        return { results, hasMore: totalExact > limit };
      }
      default: {
        const _never: never = intent;
        return _never;
      }
    }
  }

  /** Đếm chính xác dân số khớp một truy vấn (không kéo tài nguyên). Trả 0 nếu Medplum không điền total. */
  private async count(query: URLSearchParams | Record<string, string>): Promise<number> {
    const params = new URLSearchParams(query as Record<string, string>);
    params.set('_summary', 'count');
    const bundle = await this.medplum.search('Patient', params);
    return bundle.total ?? 0;
  }

  async createPatient(input: NewPatientInput): Promise<{ patient: PatientSummary; created: boolean }> {
    const patient = buildPatient(input);
    const query = clientUuidQuery(input.clientUuid.toLowerCase());
    const existing = await this.medplum.searchOne('Patient', query);
    if (existing) return { patient: toPatientSummary(existing), created: false };
    // Create có điều kiện để hai yêu cầu đồng thời cùng một clientUuid vẫn chỉ tạo một bản ghi.
    const saved = await this.retry('patient', () => this.medplum.createResourceIfNoneExist(patient, query));
    return { patient: toPatientSummary(saved), created: true };
  }

  async readPatient(id: string): Promise<PatientSummary | undefined> {
    const p = await this.readOrUndefined('Patient', id);
    return p ? toPatientSummary(p) : undefined;
  }

  async updatePatient(id: string, patch: { cccd?: string | undefined; birthDate?: string | undefined }): Promise<PatientSummary | undefined> {
    const current = await this.readOrUndefined('Patient', id);
    if (!current) return undefined;
    const saved = await this.medplum.updateResource(patchPatient(current, patch), ifMatch(current));
    return toPatientSummary(saved);
  }

  // ------------------------------------------------------------------------------------------------- lịch hẹn

  async createAppointment(input: NewAppointmentInput): Promise<{ appointment: AppointmentView; created: boolean } | undefined> {
    const patient = await this.readOrUndefined('Patient', input.patientId);
    if (!patient) return undefined;
    const query = clientUuidQuery(input.clientUuid.toLowerCase());
    const existing = await this.medplum.searchOne('Appointment', query);
    const saved = existing ?? (await this.retry('appointment', () => this.medplum.createResourceIfNoneExist(buildAppointment(input), query)));
    const [appointment] = await this.appointmentViews([saved], [patient]);
    if (!appointment) throw new Error('Lịch hẹn thiếu trường bắt buộc');
    return { appointment, created: !existing };
  }

  async listAppointments(day: string): Promise<AppointmentView[]> {
    const bundle = await this.medplum.search('Appointment', this.dayQuery(day, 'date', { status: 'booked', _include: 'Appointment:patient', _count: String(APPOINTMENT_MAX) }));
    return this.appointmentViews(entries<Appointment>(bundle, 'Appointment'), entries<Patient>(bundle, 'Patient'));
  }

  async patientAppointments(patientId: string, today: string): Promise<PatientAppointments> {
    const [bundle, lists] = await Promise.all([
      this.medplum.search('Appointment', { patient: `Patient/${patientId}`, status: 'booked', date: `ge${vnDayRange(today).start}`, _include: 'Appointment:patient', _count: String(APPOINTMENT_MAX) }),
      this.medplum.searchResources('List', { patient: `Patient/${patientId}`, code: PRESCRIPTION_LIST, _sort: '-date', _count: '1' }),
    ]);
    const upcoming = await this.appointmentViews(entries<Appointment>(bundle, 'Appointment'), entries<Patient>(bundle, 'Patient'));
    const latest = lists[0];
    const days = latest?.extension?.find((x) => x.url === EXTENSIONS.followUpDays)?.valueInteger;
    const suggestedDay = latest?.date && upcoming.every((a) => a.visit) ? suggestFollowUpDay(latest.date, days, today) : undefined;
    return { upcoming, ...(suggestedDay ? { suggestedDay } : {}) };
  }

  async countAppointmentsAt(slot: AppointmentSlot, exceptId?: string): Promise<number> {
    const found = await this.medplum.searchResources('Appointment', this.dayQuery(slot.day, 'date', { status: 'booked', _count: String(APPOINTMENT_MAX) }));
    return found.filter((a) => a.id !== exceptId && vnTime(new Date(a.start!)) === slot.time).length;
  }

  async changeAppointment(id: string, change: AppointmentChange): Promise<'ok' | 'not-found' | 'closed' | 'conflict'> {
    const current = await this.readOrUndefined('Appointment', id);
    if (!current) return 'not-found';
    // Bấm Hủy hai lần, hay gửi lại vì mất phản hồi: kết quả đã đúng.
    if (current.status === 'cancelled') return change.kind === 'cancel' ? 'ok' : 'closed';
    if (appointmentVisit(id, await this.visitsUsing([id]))) return 'closed';
    try {
      await this.medplum.updateResource(changeAppointment(current, change), ifMatch(current));
      return 'ok';
    } catch (err) {
      if (isPreconditionFailed(err)) return 'conflict';
      throw err;
    }
  }

  /** Lịch hẹn của bệnh nhân trong ngày mà chưa lượt khám nào dùng, sớm nhất trước. */
  private async unusedAppointment(patientId: string, day: string): Promise<string | undefined> {
    let found: Appointment[];
    try {
      found = await this.medplum.searchResources('Appointment', this.dayQuery(day, 'date', { patient: `Patient/${patientId}`, status: 'booked', _sort: 'date' }));
    } catch (err) {
      // Phòng khám cấp trước T-APPT mà chưa chạy lại `pnpm tenant create`: chính sách chưa có Appointment nên cũng chưa đặt được lịch nào.
      // Không có lịch để mất, và không được chặn việc cấp số.
      if (isForbidden(err)) return undefined;
      throw err;
    }
    if (!found.length) return undefined;
    const visits = await this.visitsUsing(found.map((a) => a.id!));
    return found.find((a) => !appointmentVisit(a.id!, visits))?.id;
  }

  private async visitsUsing(appointmentIds: string[]): Promise<Encounter[]> {
    const out: Encounter[] = [];
    for (let i = 0; i < appointmentIds.length; i += PREFETCH_CHUNK) {
      const chunk = appointmentIds.slice(i, i + PREFETCH_CHUNK);
      out.push(...(await this.medplum.searchResources('Encounter', { appointment: chunk.map((id) => `Appointment/${id}`).join(','), _count: '1000' })));
    }
    return out;
  }

  private async appointmentViews(found: Appointment[], patients: Patient[]): Promise<AppointmentView[]> {
    const byId = new Map(patients.map((p) => [p.id!, p]));
    const visits = await this.visitsUsing(found.map((a) => a.id!));
    return found
      .map((a) => toAppointmentView(a, byId.get(appointmentPatientId(a) ?? ''), visits))
      .filter((v): v is AppointmentView => v !== undefined)
      .sort((a, b) => `${a.day}${a.time}${a.id}`.localeCompare(`${b.day}${b.time}${b.id}`));
  }

  // --------------------------------------------------------------------------------------------------- hàng chờ

  async checkIn(input: CheckInInput, now: Date, options: CheckInOptions = {}): Promise<{ item: QueueItem; created: boolean } | undefined> {
    const patient = await this.readOrUndefined('Patient', input.patientId);
    if (!patient) return undefined;
    const uuid = input.clientUuid.toLowerCase();
    const mine = clientUuidQuery(uuid);
    const arrived = options.arrivedAt ?? now;
    const day = vnDay(arrived);
    const [existing, appointmentId] = await Promise.all([this.medplum.searchOne('Encounter', mine), this.unusedAppointment(input.patientId, day)]);
    if (existing) return { item: this.item(existing, patient), created: false };
    // Có lịch hẹn hôm đó mà chưa dùng: lượt thường thành "đã hẹn" (T-APPT); cấp cứu/ưu tiên giữ nguyên mức.
    const booked: CheckInInput = appointmentId ? { ...input, appointmentId, priority: input.priority === 'normal' ? 'appointment' : input.priority } : input;

    // Cấp số lúc mất mạng (OFF-2): ngày theo giờ đến của máy khách; thử giữ số tạm một lần nếu nó chưa vượt số kế tiếp
    // (số nhỏ hơn đã có người lấy thì tạo có điều kiện sẽ trả về lượt của người đó và vòng sau cấp số kế tiếp; số lớn hơn sẽ tạo lỗ hổng nên bỏ).
    let proposal = options.proposedNumber;
    for (let attempt = 0; attempt < CHECK_IN_ATTEMPTS; attempt++) {
      const todays = await this.medplum.searchResources('Encounter', this.dayQuery(day, 'date'));
      const next = nextNumber(todays);
      const number = proposal !== undefined && proposal <= next ? proposal : next;
      proposal = undefined;
      const enc = buildCheckIn(booked, { day, number, now: arrived });
      const code = enc.identifier!.find((i) => i.system === SYSTEMS.visitCode)!.value!;
      // Tạo có điều kiện theo mã lượt khám: hai lễ tân cùng lấy số một lúc thì chỉ một người được số đó, người kia thử số kế tiếp.
      // Xung đột giao dịch thì gửi lại đúng lời này (cùng số): không tính vào số vòng, không bỏ số.
      const saved = await this.retry('check-in', () => this.medplum.createResourceIfNoneExist(enc, `identifier=${SYSTEMS.visitCode}|${code}`));
      if (saved.identifier?.some((i) => i.system === SYSTEMS.clientUuid && i.value === uuid)) return { item: this.item(saved, patient), created: true };
    }
    // Quá nhiều lễ tân giành số cùng lúc: chưa cấp gì, máy khách gửi lại cùng clientUuid (503 `busy`, không phải 500).
    throw new BusyError('check-in-number');
  }

  async listQueue(day: string): Promise<QueueItem[]> {
    const bundle = await this.medplum.search('Encounter', this.dayQuery(day, 'date', { _include: 'Encounter:patient' }));
    const patients = new Map(entries<Patient>(bundle, 'Patient').map((p) => [p.id!, p]));
    return entries<Encounter>(bundle, 'Encounter')
      .map((e) => toQueueItem(e, patients.get(refId(e.subject?.reference, 'Patient') ?? '')))
      .filter((i): i is QueueItem => i !== undefined);
  }

  async prefetchQueue(day: string, patientIds?: string[]): Promise<QueuePatient[]> {
    const bundle = await this.medplum.search('Encounter', this.dayQuery(day, 'date', { _include: 'Encounter:patient' }));
    const active = new Set(
      entries<Encounter>(bundle, 'Encounter')
        .filter((e) => e.status === 'arrived' || e.status === 'planned' || e.status === 'in-progress')
        .map((e) => refId(e.subject?.reference, 'Patient'))
        .filter((id): id is string => !!id && (!patientIds || patientIds.includes(id)))
    );
    const patients = entries<Patient>(bundle, 'Patient').filter((p) => p.id && active.has(p.id));
    const allergies = new Map<string, AllergyView[]>(patients.map((p) => [p.id!, []]));
    const ids = [...allergies.keys()];
    for (let i = 0; i < ids.length; i += PREFETCH_CHUNK) {
      const chunk = ids.slice(i, i + PREFETCH_CHUNK);
      const found = await this.medplum.searchResources('AllergyIntolerance', { patient: chunk.map((id) => `Patient/${id}`).join(','), _count: '1000' });
      for (const a of found) {
        const view = toAllergyView(a);
        const pid = refId(a.patient?.reference, 'Patient');
        if (view && pid) allergies.get(pid)?.push(view);
      }
    }
    return patients.map((p) => ({ patient: toPatientSummary(p), allergies: allergies.get(p.id!) ?? [] }));
  }

  async cancelVisit(encounterId: string): Promise<'ok' | 'not-found' | 'not-waiting'> {
    const enc = await this.readOrUndefined('Encounter', encounterId);
    if (!enc) return 'not-found';
    // Hủy được lượt đang chờ tại quầy ('arrived') HOẶC lượt đăng ký từ xa chưa tới ('planned'). Lượt đang/đã khám không hủy được.
    if (enc.status !== 'arrived' && enc.status !== 'planned') return 'not-waiting';
    try {
      await this.medplum.updateResource({ ...enc, status: 'cancelled' }, ifMatch(enc));
      return 'ok';
    } catch (err) {
      if (isPreconditionFailed(err)) return 'not-waiting';
      throw err;
    }
  }

  async arriveRemote(encounterId: string, now: Date): Promise<'ok' | 'not-found' | 'not-planned'> {
    const enc = await this.readOrUndefined('Encounter', encounterId);
    if (!enc) return 'not-found';
    if (enc.status !== 'planned') return 'not-planned';
    // Chuyển planned → arrived: bỏ dấu no-show, đặt mốc check-in vật lý. KHÔNG đụng reminder*/period.start/origin.
    // Đang no-show (đã lỡ lượt) thì ghi `returnedAt`: dấu hiệu bền duy nhất để sortQueue cho chen ngay sau ca đang khám.
    // Khách tới đúng lượt thì không có dấu hiệu này và giữ thứ tự theo số. Không xóa `returnedAt` đã có.
    const missedTurn = enc.extension?.some((x) => x.url === EXTENSIONS.noShowAt) ?? false;
    const extension = [
      ...(enc.extension ?? []).filter((x) => x.url !== EXTENSIONS.noShowAt && x.url !== EXTENSIONS.checkedInAt),
      { url: EXTENSIONS.checkedInAt, valueDateTime: now.toISOString() },
      ...(missedTurn && !enc.extension?.some((x) => x.url === EXTENSIONS.returnedAt) ? [{ url: EXTENSIONS.returnedAt, valueDateTime: now.toISOString() }] : []),
    ];
    try {
      await this.medplum.updateResource({ ...enc, status: 'arrived', extension }, ifMatch(enc));
      return 'ok';
    } catch (err) {
      if (isPreconditionFailed(err)) return 'not-planned'; // ai đó vừa đổi
      throw err;
    }
  }

  async markNoShow(encounterId: string, now: Date): Promise<'ok' | 'not-found' | 'not-waiting'> {
    const enc = await this.readOrUndefined('Encounter', encounterId);
    if (!enc) return 'not-found';
    // Chỉ đánh dấu được lượt chưa check-in (planned). Đã arrived/in-progress/... → not-waiting (AC-3.4).
    if (enc.status !== 'planned') return 'not-waiting';
    const extension = [
      ...(enc.extension ?? []).filter((x) => x.url !== EXTENSIONS.noShowAt),
      { url: EXTENSIONS.noShowAt, valueDateTime: now.toISOString() },
    ];
    try {
      await this.medplum.updateResource({ ...enc, status: 'planned', extension }, ifMatch(enc));
      return 'ok';
    } catch (err) {
      if (isPreconditionFailed(err)) return 'not-waiting';
      throw err;
    }
  }

  /**
   * Map {doctorUserId → p50Seconds} từ số đo lượt đã khám xong (Lớp 1 ETA). Chỉ bác sĩ CÓ userId và đủ số liệu.
   * Tính trực tiếp theo userId (không mơ hồ theo tên), áp cùng quy tắc loại phiên quá dài của `computeMetrics`.
   * KHÔNG BAO GIỜ trả all.p50 (trộn mọi chuyên khoa). Một truy vấn (tái dùng finishedVisits).
   */
  async doctorP50(fromDay: string, limit: number): Promise<Map<string, number>> {
    const { visits } = await this.finishedVisits(fromDay, limit);
    const byDoctor = new Map<string, number[]>();
    for (const v of visits) {
      if (!v.doctorUserId || v.seconds === undefined || v.source === 'client-invalid' || v.seconds > MAX_COUNTED_SECONDS) continue;
      const arr = byDoctor.get(v.doctorUserId) ?? [];
      arr.push(v.seconds);
      byDoctor.set(v.doctorUserId, arr);
    }
    const map = new Map<string, number>();
    for (const [userId, seconds] of byDoctor) {
      const p50 = percentile([...seconds].sort((a, b) => a - b), 50);
      if (p50 !== undefined) map.set(userId, p50);
    }
    return map;
  }

  async openVisit(encounterId: string, doctor: Doctor, now: Date, openedAt?: Date): Promise<OpenResult> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const enc = await this.readOrUndefined('Encounter', encounterId);
      if (!enc) return { kind: 'not-found' };
      if (enc.status === 'finished' || enc.status === 'cancelled') return { kind: 'closed' };
      if (enc.status === 'in-progress') {
        const holder = enc.participant?.[0]?.individual;
        if (holder?.identifier?.value !== doctor.userId) return { kind: 'taken', doctorName: holder?.display };
        const context = await this.readVisit(encounterId);
        return context ? { kind: 'ok', context } : { kind: 'not-found' };
      }
      try {
        await this.medplum.updateResource(markCalled(enc, { id: doctor.practitionerId, name: doctor.name, userId: doctor.userId }, now, openedAt), ifMatch(enc));
      } catch (err) {
        if (isPreconditionFailed(err)) continue; // người khác vừa đổi: đọc lại rồi quyết định
        throw err;
      }
      const context = await this.readVisit(encounterId);
      return context ? { kind: 'ok', context } : { kind: 'not-found' };
    }
    return { kind: 'taken' };
  }

  async readVisit(encounterId: string): Promise<VisitContext | undefined> {
    const enc = await this.readOrUndefined('Encounter', encounterId);
    const patientId = refId(enc?.subject?.reference, 'Patient');
    if (!enc || !patientId) return undefined;
    const [patient, allergies, history, previous] = await Promise.all([
      this.readOrUndefined('Patient', patientId),
      this.listAllergies(patientId),
      this.listHistory(patientId),
      this.patientVisits(patientId, PREVIOUS_VISITS + 1),
    ]);
    const visit = patient ? toQueueItem(enc, patient) : undefined;
    if (!patient || !visit) return undefined;
    return { visit, patient: toPatientSummary(patient), allergies, history, previous: previous.filter((v) => v.encounterId !== encounterId).slice(0, PREVIOUS_VISITS) };
  }

  async reminderContext(encounterId: string): Promise<ReminderContext | undefined> {
    // Chỉ đọc Encounter + Patient (tên/SĐT) — KHÔNG dị ứng/tiền sử/lượt trước (tối thiểu hóa dữ liệu cho tin nhắc).
    const enc = await this.readOrUndefined('Encounter', encounterId);
    const patientId = refId(enc?.subject?.reference, 'Patient');
    if (!enc || !patientId) return undefined;
    const patient = await this.readOrUndefined('Patient', patientId);
    const visit = patient ? toQueueItem(enc, patient) : undefined;
    if (!patient || !visit) return undefined;
    const summary = toPatientSummary(patient);
    return { visit, patient: { id: summary.id, fullName: summary.fullName, ...(summary.phone ? { phone: summary.phone } : {}) }, reminder: readReminderState(enc) };
  }

  async completeVisit(cmd: CompleteCommand): Promise<CompleteResult> {
    const enc = await this.readOrUndefined('Encounter', cmd.encounterId);
    if (!enc) return { kind: 'not-found' };
    if (wasCompletedBy(enc, cmd.clientUuid)) {
      // Gửi lại sau khi đã thành công (mất mạng giữa chừng, bấm hai lần): trả về kết quả cũ, không ghi gì thêm.
      return { kind: 'ok', visit: (await this.loadVisits({ _id: enc.id! }))[0]!, replayed: true };
    }
    if (enc.status === 'finished' || enc.status === 'cancelled') return { kind: 'already-closed' };
    if (enc.status !== 'in-progress' || enc.participant?.[0]?.individual?.identifier?.value !== cmd.doctor.userId) return { kind: 'not-open' };

    const patientId = refId(enc.subject?.reference, 'Patient')!;
    const opened = enc.extension?.find((e) => e.url === EXTENSIONS.examOpened)?.valueDateTime;
    const openedSource = enc.extension?.find((e) => e.url === EXTENSIONS.examOpenedSource)?.valueCode === 'client' ? 'client' : 'server';
    // Ký lúc mất mạng: mốc thời gian của bản ghi là giờ ký của máy khách (đúng với tờ đã in), số đo chỉ tính khi hợp lý (OFF-3).
    const measure = measureVisit({ now: cmd.now, opened: opened ? { at: opened, source: openedSource } : undefined, client: cmd.clientTimes });
    const plan = planCompletion({
      clientUuid: cmd.clientUuid,
      patientId,
      encounter: enc,
      doctor: { id: cmd.doctor.practitionerId, name: cmd.doctor.name },
      now: measure.signedAt,
      exam: cmd.exam,
      diagnoses: cmd.diagnoses,
      prescription: cmd.prescription,
      visitSeconds: measure.seconds,
      visitSecondsSource: measure.source,
    });
    // Ghi theo từng bước, bước sau chỉ chạy khi MỌI mục của bước trước đã được ghi (xem planCompletion; F11, F13).
    // Dừng giữa chừng thì lượt khám CHƯA đóng: gửi lại cùng clientUuid chạy lại từ đầu, mục đã có trả 200, không sinh bản trùng.
    // Bản ghi đã gắn lượt khám từ một lần ký trước (ghi dở rồi bác sĩ sửa và ký lại, hay ký lại từ máy khác với clientUuid khác)
    // không có trong phản hồi của lần ghi này. Tìm song song với lời ghi đầu (không thêm thời gian chờ); lỗi thì coi như không biết.
    const linkedQuery = new URLSearchParams({ _id: enc.id! });
    for (const r of REVINCLUDES) linkedQuery.append('_revinclude', r);
    const linked = this.medplum.search('Encounter', linkedQuery).then(
      (b) => (b.entry ?? []).filter((e) => e.search?.mode === 'include').map((e) => `${e.resource?.resourceType}/${e.resource?.id}`),
      () => undefined
    );
    const records = await this.writeAll(plan.records);
    if (records.failed.length) return { kind: 'incomplete', failed: records.failed };
    let written = plan.records.entry?.length ?? 0;
    let savedList: List | undefined;
    let signedResponse: Bundle | undefined;
    if (plan.prescription) {
      const ids = plan.prescription.requestIndexes.map((i) => locationId(records.response.entry?.[i]?.response?.location, 'MedicationRequest'));
      if (ids.some((id) => !id)) throw new Error('Medplum không trả id của thuốc đã ghi');
      const list = plan.prescription.list(ids as string[]);
      savedList = await this.retry('complete', () => this.medplum.createResourceIfNoneExist(list.resource, list.ifNoneExist));
      written += 1;
      const signed = await this.writeAll(plan.prescription.signed(savedList.id!));
      signedResponse = signed.response;
      if (signed.failed.length) return { kind: 'incomplete', failed: signed.failed.map((f) => ({ ...f, index: f.index + written })) };
      written += signed.response.entry?.length ?? 0;
    }
    // Điểm chốt: chỉ tới đây mới đóng lượt khám. Có người sửa chen ngang (412) thì báo ghi dở như trước, chạy lại sẽ hội tụ.
    // Đọc tên bệnh nhân song song với lời đóng (chỉ để dựng phản hồi, không ảnh hưởng điểm chốt).
    // Gắn xử lý lỗi ngay (không để lời hứa bị từ chối mà chưa ai bắt trong lúc chờ lời đóng): lỗi thì `undefined`, 404 thì `{ p: undefined }`.
    const patientRead = this.readOrUndefined('Patient', patientId).then((p) => ({ p }), () => undefined);
    let closed: Encounter;
    try {
      closed = await this.medplum.updateResource(plan.closed, ifMatch(enc));
    } catch (err) {
      if (isPreconditionFailed(err)) return { kind: 'incomplete', failed: [{ index: written, status: '412' }] };
      throw err;
    }
    // SYNC-PAR: dựng phản hồi từ chính các bản ghi vừa ghi (Medplum trả chúng trong phản hồi của từng lời ghi), không tìm lại
    // lượt khám kèm 6 `_revinclude` và tìm Task (khoảng 9% thời gian của `complete`). Thiếu bản ghi nào thì đọc lại như trước.
    // Đọc bệnh nhân lỗi (khác 404) thì không dựng từ phản hồi (đơn sẽ thiếu tên): đọc lại như trước, lỗi thì máy khách gửi lại.
    // Có bản ghi gắn lượt khám ngoài các bản vừa ghi (hoặc không tìm được): đọc lại như trước, để phản hồi khớp tờ in lại.
    const patient = await patientRead;
    const writtenEntries = [...(records.response.entry ?? []), ...(signedResponse?.entry ?? [])];
    const ours = new Set([...writtenEntries.map((e) => e.resource), savedList].map((r) => `${r?.resourceType}/${r?.id}`));
    const earlier = await linked;
    const onlyOurs = earlier !== undefined && earlier.every((ref) => ours.has(ref));
    const visit = onlyOurs && patient ? completedVisit(closed, writtenEntries, savedList, patient.p) : undefined;
    return { kind: 'ok', visit: visit ?? (await this.loadVisits({ _id: enc.id! }))[0]!, replayed: false };
  }

  // ------------------------------------------------------------------------------------- dị ứng và tiền sử

  async listAllergies(patientId: string): Promise<AllergyView[]> {
    const found = await this.medplum.searchResources('AllergyIntolerance', { patient: `Patient/${patientId}`, _count: '100' });
    return found.map(toAllergyView).filter((a): a is AllergyView => a !== undefined);
  }

  async addAllergy(patientId: string, input: { clientUuid: string; kind: 'class' | 'ingredient'; value: string; label?: string | undefined }, now: Date): Promise<AllergyView | undefined> {
    if (!(await this.readOrUndefined('Patient', patientId))) return undefined;
    const resource = buildAllergy(patientId, input, now);
    const saved = await this.retry('allergy', () => this.medplum.createResourceIfNoneExist(resource, clientUuidQuery(input.clientUuid.toLowerCase())));
    return toAllergyView(saved);
  }

  async removeAllergy(patientId: string, allergyId: string): Promise<boolean> {
    const a = await this.readOrUndefined('AllergyIntolerance', allergyId);
    if (!a || a.patient?.reference !== `Patient/${patientId}`) return false;
    await this.medplum.updateResource(withdrawAllergy(a), ifMatch(a));
    return true;
  }

  async listHistory(patientId: string): Promise<HistoryItem[]> {
    const found = await this.medplum.searchResources('Condition', { patient: `Patient/${patientId}`, category: PROBLEM_LIST, _count: '100' });
    return found.map(toHistoryItem).filter((h): h is HistoryItem => h !== undefined);
  }

  async addHistory(patientId: string, input: { clientUuid: string; text: string }, now: Date): Promise<HistoryItem | undefined> {
    if (!(await this.readOrUndefined('Patient', patientId))) return undefined;
    const saved = await this.retry('history', () => this.medplum.createResourceIfNoneExist(buildHistoryItem(patientId, input, now), clientUuidQuery(input.clientUuid.toLowerCase())));
    return toHistoryItem(saved);
  }

  async removeHistory(patientId: string, itemId: string): Promise<boolean> {
    const c = await this.readOrUndefined('Condition', itemId);
    if (!c || c.subject?.reference !== `Patient/${patientId}`) return false;
    await this.medplum.updateResource(withdrawHistoryItem(c), ifMatch(c));
    return true;
  }

  async patientVisits(patientId: string, limit: number): Promise<VisitSummary[]> {
    return this.loadVisits({ patient: `Patient/${patientId}`, status: 'finished', _sort: '-date', _count: String(limit) });
  }

  // ------------------------------------------------------------------------------------------------ đơn thuốc

  async readPrescription(id: string): Promise<PrescriptionDetail | undefined> {
    const list = await this.readOrUndefined('List', id);
    const patientId = refId(list?.subject?.reference, 'Patient');
    const encounterId = refId(list?.encounter?.reference, 'Encounter');
    const code = list?.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value;
    if (!list || !patientId || !encounterId || !code) return undefined;
    const [patient, requests, task, conditions] = await Promise.all([
      this.readOrUndefined('Patient', patientId),
      this.requestsOf(list),
      this.medplum.searchOne('Task', { identifier: `${SYSTEMS.prescriptionLocal}|${code}`, code: SEND_TASK }),
      this.medplum.searchResources('Condition', { encounter: `Encounter/${encounterId}`, _count: '50' }),
    ]);
    if (!patient) return undefined;
    const summary = toPrescriptionSummary(list, requests, task, toPatientSummary(patient).fullName);
    if (!summary) return undefined;
    const diagnoses = diagnosisViews(conditions, requests);
    return { prescription: summary, patient: toPatientSummary(patient), diagnoses, encounterId };
  }

  async pendingPrescriptions(limit: number): Promise<PendingPrescription[]> {
    const bundle = await this.medplum.search(
      'Task',
      new URLSearchParams([
        ['code', SEND_TASK],
        ['status', 'requested,on-hold,in-progress,failed'],
        ['_include', 'Task:focus'],
        ['_include', 'Task:patient'],
        ['_sort', '-_lastUpdated'],
        ['_count', String(limit)],
      ])
    );
    const lists = new Map(entries<List>(bundle, 'List').map((l) => [l.id!, l]));
    const patients = new Map(entries<Patient>(bundle, 'Patient').map((p) => [p.id!, p]));
    return entries<Task>(bundle, 'Task').flatMap((task) => {
      const list = lists.get(refId(task.focus?.reference, 'List') ?? '');
      const gateway = toGatewayView(task);
      const code = list?.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value;
      if (!list?.id || !gateway || !code || !list.date) return [];
      const patient = patients.get(refId(list.subject?.reference, 'Patient') ?? '');
      return [{ prescriptionId: list.id, code, signedAt: list.date, ...(patient ? { patientName: toPatientSummary(patient).fullName } : {}), ...(list.source?.display ? { doctorName: list.source.display } : {}), gateway }];
    });
  }

  async retryPrescription(id: string, now: Date): Promise<'ok' | 'not-found' | 'not-retryable'> {
    const list = await this.readOrUndefined('List', id);
    const code = list?.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value;
    if (!list || !code) return 'not-found';
    const task = await this.medplum.searchOne('Task', { identifier: `${SYSTEMS.prescriptionLocal}|${code}`, code: SEND_TASK });
    if (!task) return 'not-found';
    if (task.status === 'completed') return 'not-retryable';
    await this.medplum.updateResource(requeue(task, now), ifMatch(task));
    return 'ok';
  }

  // ------------------------------------------------------------------------------------------ hộp thư đi (outbox)

  async dueSends(now: Date, limit: number): Promise<OutboxJob[]> {
    const tasks = await this.medplum.searchResources('Task', { code: SEND_TASK, status: 'requested,on-hold,in-progress', _sort: '_lastUpdated', _count: String(limit * 3) });
    const jobs: OutboxJob[] = [];
    for (const task of tasks.filter((t) => isDue(t, now, this.policy))) {
      if (jobs.length >= limit) break;
      const job = await this.toJob(task);
      if (job) jobs.push(job);
    }
    return jobs;
  }

  async claim(job: OutboxJob, now: Date): Promise<boolean> {
    const task = await this.readOrUndefined('Task', job.taskId);
    if (!task || task.meta?.versionId !== job.version || !isDue(task, now, this.policy)) return false;
    try {
      await this.medplum.updateResource(claim(task, now), ifMatch(task));
      return true;
    } catch (err) {
      if (isPreconditionFailed(err)) return false;
      throw err;
    }
  }

  async complete(job: OutboxJob, nationalCode: string, now: Date): Promise<void> {
    const task = await this.medplum.readResource('Task', job.taskId);
    await this.medplum.updateResource(markSent(task, nationalCode, now), ifMatch(task));
  }

  async fail(job: OutboxJob, error: string, now: Date, retryable: boolean): Promise<void> {
    const task = await this.medplum.readResource('Task', job.taskId);
    await this.medplum.updateResource(markFailed(task, error, now, this.policy, !retryable), ifMatch(task));
  }

  async reconcilePrescriptions(now: Date, limit: number): Promise<ReconcileResult> {
    // Quét `limit` đơn mới nhất (cửa sổ thời gian đơn giản cho M0): các List đã ký trong khoảng gần đây.
    const lists = await this.medplum.searchResources('List', { code: PRESCRIPTION_LIST, _sort: '-date', _count: String(limit) });
    const byCode = new Map<string, List>();
    for (const list of lists) {
      const code = list.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value;
      if (code && list.id && !byCode.has(code)) byCode.set(code, list);
    }
    const codes = [...byCode.keys()];
    if (codes.length === 0) return { scanned: 0, requeued: [] };

    // Một truy vấn: mã nào đã có Task gửi (dù trạng thái nào) thì không cần tạo lại.
    const tasks = await this.medplum.searchResources('Task', {
      identifier: codes.map((c) => `${SYSTEMS.prescriptionLocal}|${c}`).join(','),
      code: SEND_TASK,
      _count: String(codes.length),
    });
    const hasTask = new Set(tasks.map((t) => t.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value).filter((c): c is string => !!c));

    const requeued: string[] = [];
    for (const [code, list] of byCode) {
      if (hasTask.has(code)) continue;
      const patientId = refId(list.subject?.reference, 'Patient');
      const encounterId = refId(list.encounter?.reference, 'Encounter');
      if (!patientId || !encounterId) continue;
      // Điểm chốt như `toJob`: chỉ xếp hàng gửi đơn của lượt khám đã đóng (hoàn tất ghi dở thì chưa gửi).
      const enc = await this.readOrUndefined('Encounter', encounterId);
      if (enc?.status !== 'finished') continue;
      // Tạo lại Task theo mã đơn: idempotent, gọi lặp (hoặc hai lần quét song song) không sinh Task trùng.
      await this.retry('reconcile', () =>
        this.medplum.createResourceIfNoneExist(buildSendTask({ listRef: `List/${list.id}`, patientId, localCode: code, now }), `identifier=${SYSTEMS.prescriptionLocal}|${code}`)
      );
      requeued.push(code);
    }
    return { scanned: byCode.size, requeued };
  }

  // ------------------------------------------------------------------------------------------------ số đo

  async finishedVisits(fromDay: string, limit: number): Promise<{ visits: FinishedVisit[]; truncated: boolean }> {
    const found = await this.medplum.searchResources(
      'Encounter',
      new URLSearchParams([['status', 'finished'], ['date', `ge${vnDayRange(fromDay).start}`], ['_sort', '-date'], ['_count', String(limit + 1)]])
    );
    const visits = found.slice(0, limit).map((e): FinishedVisit => {
      const individual = e.participant?.[0]?.individual;
      const seconds = e.extension?.find((x) => x.url === EXTENSIONS.visitSeconds)?.valueInteger;
      const source = e.extension?.find((x) => x.url === EXTENSIONS.visitSecondsSource)?.valueCode as VisitSecondsSource | undefined;
      return {
        doctorName: individual?.display,
        doctorUserId: individual?.identifier?.value,
        seconds,
        source,
        encounterId: e.id,
        patientId: refId(e.subject?.reference, 'Patient'),
        code: e.identifier?.find((i) => i.system === SYSTEMS.visitCode)?.value,
        openedAt: e.extension?.find((x) => x.url === EXTENSIONS.examOpened)?.valueDateTime,
        finishedAt: e.period?.end,
      };
    });
    return { visits, truncated: found.length > limit };
  }

  async scanClosedVisits(limit: number): Promise<ClosedVisitScan> {
    const encounters = await this.medplum.searchResources('Encounter', { status: 'finished', _sort: '-date', _count: String(limit), _elements: 'id' });
    const gaps: ClosedVisitScan['gaps'] = [];
    // Lô 25 lượt khám: tối đa 10 chẩn đoán và 20 thuốc mỗi lượt (giới hạn của route hoàn tất), nên `_count` 1000 không bị cắt trang.
    for (let i = 0; i < encounters.length; i += 25) {
      const ids = encounters.slice(i, i + 25).map((e) => e.id!);
      const encounter = ids.map((id) => `Encounter/${id}`).join(',');
      const of = { encounter, _count: '1000' };
      const [conditions, requests, lists] = await Promise.all([
        this.medplum.searchResources('Condition', { ...of, _elements: 'encounter' }),
        this.medplum.searchResources('MedicationRequest', { ...of, _elements: 'encounter' }),
        this.medplum.searchResources('List', { ...of, code: PRESCRIPTION_LIST, _elements: 'encounter,entry' }),
      ]);
      const listRefs = lists.map((l) => `List/${l.id}`).join(',');
      const [provenances, tasks] = listRefs
        ? await Promise.all([
            this.medplum.searchResources('Provenance', { target: listRefs, _count: '1000', _elements: 'target' }),
            this.medplum.searchResources('Task', { focus: listRefs, code: SEND_TASK, _count: '1000', _elements: 'focus' }),
          ])
        : [[], []];
      const byEncounter = <T extends { encounter?: { reference?: string } }>(rs: T[], id: string) => rs.filter((r) => refId(r.encounter?.reference, 'Encounter') === id);
      const signed = new Set(provenances.flatMap((p) => p.target.map((t) => t.reference)));
      const queued = new Set(tasks.map((t) => t.focus?.reference));
      const requestIds = new Set(requests.map((r) => r.id));
      for (const id of ids) {
        const missing: ClosedVisitPart[] = [];
        if (!byEncounter(conditions, id).length) missing.push('diagnosis');
        const mine = byEncounter(lists, id);
        if (byEncounter(requests, id).length && !mine.length) missing.push('prescription-list');
        if (mine.some((l) => (l.entry ?? []).some((e) => !requestIds.has(refId(e.item.reference, 'MedicationRequest') ?? '')))) missing.push('prescription-lines');
        if (mine.some((l) => !signed.has(`List/${l.id}`))) missing.push('signature');
        if (mine.some((l) => !queued.has(`List/${l.id}`))) missing.push('send-task');
        if (missing.length) gaps.push({ encounterId: id, missing });
      }
    }
    return { scanned: encounters.length, gaps };
  }

  // ----------------------------------------------------------------------------------------------- nội bộ

  /**
   * Gửi một gói gồm toàn mục tạo có điều kiện rồi kiểm từng mục. Mục 409 do xung đột giao dịch (F13) không được ghi: chờ ngẫu nhiên
   * rồi gửi lại cả gói (mục đã ghi trả 200), có giới hạn. Còn mục lỗi loại khác, hoặc hết lượt: trả các mục lỗi để người gọi dừng lại.
   */
  private async writeAll(bundle: Bundle): Promise<{ response: Bundle; failed: ReturnType<typeof failedEntries> }> {
    for (let attempt = 0; ; attempt++) {
      const response = await this.retry('complete', () => this.medplum.executeBatch(bundle));
      const failed = failedEntries(response);
      if (!failed.length || !failed.every(isConflictEntry) || attempt >= this.conflict.retries) return { response, failed };
      await backoff('complete', attempt, this.conflict);
    }
  }

  /** Lời tạo có điều kiện (định danh xác định + `ifNoneExist`): gặp xung đột giao dịch thì thử lại có giới hạn (F13). */
  private retry<T>(what: string, fn: () => Promise<T>): Promise<T> {
    return retryOnConflict(what, fn, this.conflict);
  }

  private item(e: Encounter, patient: Patient): QueueItem {
    const item = toQueueItem(e, patient);
    if (!item) throw new Error('Lượt khám thiếu trường bắt buộc');
    return item;
  }

  private dayQuery(day: string, param: string, extra: Record<string, string> = {}): URLSearchParams {
    const { start, end } = vnDayRange(day);
    return new URLSearchParams([[param, `ge${start}`], [param, `lt${end}`], ...Object.entries({ _count: String(QUEUE_MAX), ...extra })]);
  }

  private async readOrUndefined<RT extends 'Patient' | 'Appointment' | 'Encounter' | 'AllergyIntolerance' | 'Condition' | 'List' | 'Task'>(type: RT, id: string) {
    try {
      return await this.medplum.readResource(type, id);
    } catch (err) {
      if (isNotFound(normalizeOperationOutcome(err))) return undefined;
      throw err;
    }
  }

  private async search(query: URLSearchParams | Record<string, string>): Promise<PatientSummary[]> {
    const patients: Patient[] = await this.medplum.searchResources('Patient', query);
    return patients.map(toPatientSummary);
  }

  private async requestsOf(list: List): Promise<MedicationRequest[]> {
    const ids = (list.entry ?? []).map((e) => refId(e.item?.reference, 'MedicationRequest')).filter((x): x is string => !!x);
    return ids.length ? this.medplum.searchResources('MedicationRequest', { _id: ids.join(','), _count: String(ids.length) }) : [];
  }

  /** Tìm lượt khám kèm mọi thứ liên quan trong MỘT truy vấn (`_revinclude`), rồi ghép lại theo lượt khám. */
  private async loadVisits(query: Record<string, string>): Promise<VisitSummary[]> {
    const params = new URLSearchParams(Object.entries(query));
    for (const r of REVINCLUDES) params.append('_revinclude', r);
    params.append('_include', 'Encounter:patient');
    const bundle = await this.medplum.search('Encounter', params);
    const encounters = entries<Encounter>(bundle, 'Encounter');
    const patients = entries<Patient>(bundle, 'Patient');
    const byEnc = <T extends Resource & { encounter?: { reference?: string } }>(type: T['resourceType']) => {
      const map = new Map<string, T[]>();
      for (const r of entries<T>(bundle, type)) {
        const id = refId(r.encounter?.reference, 'Encounter');
        if (id) map.set(id, [...(map.get(id) ?? []), r]);
      }
      return map;
    };
    const conditions = byEnc<Condition>('Condition');
    const observations = byEnc<Observation>('Observation');
    const impressions = byEnc<ClinicalImpression>('ClinicalImpression');
    const requests = byEnc<MedicationRequest>('MedicationRequest');
    const lists = byEnc<List>('List');

    const prescriptionLists = [...lists.values()].flat().filter((l) => l.code?.coding?.some((c) => c.code === 'prescription'));
    const codes = prescriptionLists.map((l) => l.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value).filter((c): c is string => !!c);
    const tasks = codes.length ? await this.medplum.searchResources('Task', { identifier: codes.map((c) => `${SYSTEMS.prescriptionLocal}|${c}`).join(','), code: SEND_TASK, _count: String(codes.length) }) : [];
    const taskByCode = new Map(tasks.map((t) => [t.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value ?? '', t]));

    return encounters.flatMap((enc) => {
      const list = (lists.get(enc.id!) ?? []).find((l) => l.code?.coding?.some((c) => c.code === 'prescription'));
      const code = list?.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value;
      const patient = patients.find((p) => `Patient/${p.id}` === enc.subject?.reference);
      const visit = toVisitSummary({
        encounter: enc,
        conditions: conditions.get(enc.id!) ?? [],
        impression: impressions.get(enc.id!)?.[0],
        observations: observations.get(enc.id!) ?? [],
        list,
        requests: requests.get(enc.id!) ?? [],
        task: code ? taskByCode.get(code) : undefined,
        patientName: patient ? toPatientSummary(patient).fullName : undefined,
      });
      return visit ? [visit] : [];
    });
  }

  private async toJob(task: Task): Promise<OutboxJob | undefined> {
    const listId = refId(task.focus?.reference, 'List');
    const patientId = refId(task.for?.reference, 'Patient');
    const localCode = task.identifier?.find((i) => i.system === SYSTEMS.prescriptionLocal)?.value;
    if (!task.id || !task.meta?.versionId || !listId || !patientId || !localCode) return undefined;
    const list = await this.readOrUndefined('List', listId);
    const encounterId = refId(list?.encounter?.reference, 'Encounter');
    if (!list || !encounterId) return undefined;
    // Điểm chốt: chỉ gửi đơn của lượt khám đã đóng. Nếu việc hoàn tất ghi dở thì đơn chưa được gửi đi.
    const enc = await this.readOrUndefined('Encounter', encounterId);
    if (enc?.status !== 'finished') return undefined;
    const [patient, requests, conditions] = await Promise.all([
      this.readOrUndefined('Patient', patientId),
      this.requestsOf(list),
      this.medplum.searchResources('Condition', { encounter: `Encounter/${encounterId}`, _count: '50' }),
    ]);
    const summary = toPrescriptionSummary(list, requests, task);
    if (!patient || !summary) return undefined;
    const p = toPatientSummary(patient);
    const cccd = patient.identifier?.find((i) => i.system === SYSTEMS.cccd)?.value;
    const payload: GatewayPayload = {
      localCode,
      issuedAt: summary.signedAt,
      doctorName: summary.signerName ?? '',
      patient: { name: p.fullName, ...(p.birthDate ? { birthDate: p.birthDate } : {}), ...(cccd ? { cccd } : {}), ...(p.gender ? { gender: p.gender } : {}) },
      diagnoses: diagnosisViews(conditions, requests),
      lines: summary.lines,
      ...(summary.advice ? { advice: summary.advice } : {}),
    };
    return { taskId: task.id, localCode, attempts: toGatewayView(task)?.attempts ?? 0, payload, version: task.meta.versionId };
  }
}

/** Mỗi phòng khám một MedplumClient đăng nhập bằng tài khoản máy riêng (client credentials). */
export class MedplumTenants {
  private readonly clients = new Map<string, Promise<MedplumClient>>();

  constructor(
    private readonly baseUrl: string,
    /** Danh sách cố định, hoặc hàm đọc sổ phòng khám sống (`watchTenantsFile`) để phòng khám vừa tạo dùng được ngay. */
    private readonly tenants: readonly Tenant[] | (() => readonly Tenant[]),
    private readonly policy: RetryPolicy = DEFAULT_RETRY,
    private readonly conflict: ConflictRetry = DEFAULT_CONFLICT_RETRY,
    /** T-EGR: host được gọi ra (mặc định chỉ host của Medplum) và nơi ghi log khi chặn. */
    private readonly egress: { allow: ReadonlySet<string>; onBlocked?: (host: string) => void } = { allow: new Set([hostOf(baseUrl)]) }
  ) {}

  readonly store: StoreFactory = async (slug) => new MedplumClinicStore(await this.client(slug), this.policy, this.conflict);

  private client(slug: string): Promise<MedplumClient> {
    const tenant = (typeof this.tenants === 'function' ? this.tenants() : this.tenants).find((t) => t.slug === slug);
    if (!tenant) return Promise.reject(new Error(`Phòng khám không tồn tại: ${slug}`));
    // Khóa theo cả tài khoản máy: sổ đổi tài khoản máy / bí mật / Project của slug (sổ đọc lại khi tệp đổi) thì đăng nhập lại.
    const key = [slug, tenant.projectId, tenant.clientId, tenant.secret].join('|');
    let client = this.clients.get(key);
    if (!client) {
      client = this.login(tenant);
      this.clients.set(key, client);
      // Đăng nhập lỗi thì lần sau thử lại thay vì giữ kết quả lỗi mãi.
      client.catch(() => this.clients.delete(key));
    }
    return client;
  }

  private async login(tenant: Tenant): Promise<MedplumClient> {
    // cacheTime 0: BFF phục vụ nhiều người dùng, không được trả bản đọc cũ từ bộ nhớ đệm của client.
    const medplum = new MedplumClient({ baseUrl: this.baseUrl, clientId: tenant.clientId, clientSecret: tenant.secret, cacheTime: 0, fetch: egressFetch(this.egress.allow, this.egress.onBlocked) });
    await medplum.startClientLogin(tenant.clientId, tenant.secret);
    return medplum;
  }
}
