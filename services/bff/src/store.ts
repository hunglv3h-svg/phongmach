import type { Icd10Entry } from '@phongmach/catalogs';
import type {
  AllergyView,
  AppointmentChange,
  AppointmentSlot,
  AppointmentView,
  CheckInInput,
  ExamInput,
  HistoryItem,
  NewAppointmentInput,
  PatientAppointments,
  PendingPrescription,
  PrescriptionDetail,
  PrescriptionToSign,
  QueueItem,
  QueuePatient,
  ReminderState,
  VisitSecondsSource,
  VisitContext,
  VisitSummary,
} from '@phongmach/clinical';
import type { NewPatientInput, PatientSummary, SearchIntent } from '@phongmach/fhir-vn-model';
import type { GatewayPayload } from './gateway.js';

/** Kết quả tìm bệnh nhân: danh sách đã xếp hạng/bỏ trùng/cắt ở limit, và cờ "còn người khớp-đúng ngoài limit". */
export interface PatientSearchResult {
  results: PatientSummary[];
  hasMore: boolean;
}

/**
 * Ngữ cảnh TỐI THIỂU để dựng tin nhắc giờ chờ: chỉ Encounter (QueueItem) + tên/SĐT/id bệnh nhân.
 * KHÔNG đọc dị ứng/tiền sử/lượt khám trước (tối thiểu hóa dữ liệu — tin nhắc không chứa dữ liệu sức khỏe).
 */
export interface ReminderContext {
  visit: QueueItem;
  patient: { id: string; fullName: string; phone?: string | undefined };
  /** Trạng thái nhắc đã lưu trên lượt (để xem trước chạy đúng đường quyết định gửi, ở chế độ chạy thử). */
  reminder: ReminderState;
}

export interface Doctor {
  /** id Practitioner (có với bác sĩ, không có với phụ tá). */
  practitionerId?: string | undefined;
  userId: string;
  name: string;
}

export type OpenResult =
  | { kind: 'ok'; context: VisitContext }
  | { kind: 'not-found' }
  | { kind: 'closed' }
  | { kind: 'taken'; doctorName?: string | undefined };

/** Cấp số cho thao tác làm lúc mất mạng (OFF-2). */
export interface CheckInOptions {
  /** Giờ đến theo máy khách (đã kiểm tra hợp lý): ngày của lượt khám tính theo giờ này. */
  arrivedAt?: Date | undefined;
  /** Số tạm máy khách đã báo cho bệnh nhân: giữ nếu còn trống, nếu không thì cấp số kế tiếp. */
  proposedNumber?: number | undefined;
}

export interface CompleteCommand {
  clientUuid: string;
  encounterId: string;
  doctor: Doctor;
  /** Giờ máy chủ nhận yêu cầu. */
  now: Date;
  /** Có khi mở hoặc ký lúc mất mạng: giờ theo đồng hồ máy khách (OFF-3). */
  clientTimes?: { openedAt: string; signedAt: string } | undefined;
  exam: ExamInput;
  diagnoses: Icd10Entry[];
  prescription?: PrescriptionToSign | undefined;
}

export type CompleteResult =
  | { kind: 'ok'; visit: VisitSummary; replayed: boolean }
  | { kind: 'not-found' }
  /** Lượt khám chưa được mở (chưa "gọi vào khám") hoặc do người khác giữ. */
  | { kind: 'not-open' }
  /** Lượt khám đã đóng bằng một lần hoàn tất khác (khác clientUuid). */
  | { kind: 'already-closed' }
  /** Ghi dở: một số mục lỗi. Chạy lại với cùng clientUuid sẽ hoàn tất. */
  | { kind: 'incomplete'; failed: Array<{ index: number; status: string; message?: string; code?: string }> };

export interface OutboxJob {
  taskId: string;
  localCode: string;
  attempts: number;
  payload: GatewayPayload;
  /** Phiên bản Task đã đọc, để nhận việc bằng If-Match: hai worker không cùng gửi một đơn. */
  version: string;
}

export interface FinishedVisit {
  doctorName?: string | undefined;
  doctorUserId?: string | undefined;
  seconds?: number | undefined;
  source?: VisitSecondsSource | undefined;
  // Định danh của lượt khám: để xuất số đo từng lượt (phiên thử M0-1). `computeMetrics` không đọc các trường này,
  // và đường `GET /api/metrics/visits` không trả chúng ra ngoài.
  encounterId?: string | undefined;
  patientId?: string | undefined;
  /** Mã lượt khám YYYYMMDD-NNN. */
  code?: string | undefined;
  /** Mốc mở hồ sơ đã ghi trên lượt khám. */
  openedAt?: string | undefined;
  /** Giờ kết thúc lượt khám (giờ ký). */
  finishedAt?: string | undefined;
}

/** Kết quả một lần đối soát hộp thư đi (A2). `requeued` = mã các đơn đã được xếp lại hàng gửi. */
export interface ReconcileResult {
  /** Số đơn đã ký (List `prescription`) đã quét trong cửa sổ. */
  scanned: number;
  /** Mã đơn (prescriptionLocal) của những đơn thiếu Task gửi và vừa được tạo lại Task. */
  requeued: string[];
}

/**
 * Thành phần lẽ ra phải có của một lượt khám đã đóng (T-IDEM-2b), theo các bước ghi của `planCompletion`:
 * `diagnosis` không có Condition nào (hoàn tất bắt buộc ít nhất một chẩn đoán); `prescription-list` có thuốc mà không có đơn
 * (List); `prescription-lines` đơn trỏ tới thuốc không còn; `signature` đơn không có Provenance (chữ ký mô phỏng);
 * `send-task` đơn không có việc gửi cổng (đối soát A2 tạo lại được).
 */
export type ClosedVisitPart = 'diagnosis' | 'prescription-list' | 'prescription-lines' | 'signature' | 'send-task';

/** Kết quả quét lượt khám đã đóng mà thiếu bản ghi. Chỉ id, không dữ liệu bệnh nhân. Chỉ báo, không ghi bù. */
export interface ClosedVisitScan {
  /** Số lượt khám `finished` đã quét (mới nhất trước). */
  scanned: number;
  gaps: Array<{ encounterId: string; missing: ClosedVisitPart[] }>;
}

/** Hộp thư đi của MỘT phòng khám. */
export interface OutboxStore {
  /** Việc đến hạn gửi, chỉ của các lượt khám đã đóng (điểm chốt của việc hoàn tất). */
  dueSends(now: Date, limit: number): Promise<OutboxJob[]>;
  /** false nếu worker khác đã nhận trước. */
  claim(job: OutboxJob, now: Date): Promise<boolean>;
  complete(job: OutboxJob, nationalCode: string, now: Date): Promise<void>;
  fail(job: OutboxJob, error: string, now: Date, retryable: boolean): Promise<void>;
  /**
   * Đối soát khoảng trống ghi kép (A2, F11): quét các đơn đã ký (List `prescription`) gần đây và tìm đơn KHÔNG có Task
   * `send-prescription` tương ứng — đơn bị kẹt, không bao giờ được xếp hàng gửi vì worker chỉ quét Task. Với mỗi đơn như vậy
   * (của lượt khám đã đóng), tạo lại Task bằng `createResourceIfNoneExist` theo mã đơn: idempotent, gọi lặp không sinh Task trùng.
   */
  reconcilePrescriptions(now: Date, limit: number): Promise<ReconcileResult>;
}

/**
 * Kho đang bận: xung đột giao dịch còn nguyên sau các lần thử lại (kế hoạch, F13), cấp số không giành được số trống sau nhiều
 * vòng, hoặc Medplum báo hết hạn mức FHIR (429). Lời gọi này chưa được nhận; gửi lại cùng `clientUuid` là an toàn. BFF trả
 * 503 `busy` kèm `retry: true` và tiêu đề Retry-After.
 */
export class BusyError extends Error {
  /**
   * `what`: loại lời gọi (không phải dữ liệu bệnh nhân), để ghi log. `retryAfter`: số giây máy khách nên chờ trước khi gửi lại;
   * hết hạn mức thì theo lúc Medplum mở lại hạn mức.
   */
  constructor(
    readonly what: string,
    readonly retryAfter = 1
  ) {
    super(`Kho đang bận: ${what}`);
    this.name = 'BusyError';
  }
}

/** Truy cập dữ liệu của MỘT phòng khám. Mọi thứ khác trong BFF chỉ biết giao diện này, không biết Medplum. */
export interface ClinicStore extends OutboxStore {
  searchPatients(intent: SearchIntent, limit: number): Promise<PatientSearchResult>;
  /** `created` là false khi `clientUuid` đã được dùng: gửi lại không tạo bệnh nhân trùng. */
  createPatient(input: NewPatientInput): Promise<{ patient: PatientSummary; created: boolean }>;
  readPatient(id: string): Promise<PatientSummary | undefined>;
  /** Bổ sung thông tin còn thiếu (CCCD, ngày sinh). Trả về undefined nếu không có bệnh nhân. */
  updatePatient(id: string, patch: { cccd?: string | undefined; birthDate?: string | undefined }): Promise<PatientSummary | undefined>;

  checkIn(input: CheckInInput, now: Date, options?: CheckInOptions): Promise<{ item: QueueItem; created: boolean } | undefined>;
  listQueue(day: string): Promise<QueueItem[]>;
  /**
   * Lễ tân check-in một lượt đăng ký từ xa (planned → arrived), đặt `checkedInAt`. Lượt đang no-show thì đặt thêm
   * `returnedAt` (dấu hiệu bền "quay lại sau khi lỡ lượt") — chỉ lượt có dấu hiệu này được chen ngay sau ca đang khám.
   */
  arriveRemote(encounterId: string, now: Date): Promise<'ok' | 'not-found' | 'not-planned'>;
  /** Bác sĩ gọi tiếp khi tới lượt mà lượt đăng ký từ xa chưa có mặt: đặt `noShowAt`, giữ `planned`. KHÔNG tự mở lượt kế. */
  markNoShow(encounterId: string, now: Date): Promise<'ok' | 'not-found' | 'not-waiting'>;
  /** p50 (giây) theo BÁC SĨ từ các lượt đã khám xong gần đây: Lớp 1 của ETA. KHÔNG trả all.p50. Một truy vấn (tái dùng finishedVisits). */
  doctorP50(fromDay: string, limit: number): Promise<Map<string, number>>;
  /**
   * Tóm tắt và dị ứng của bệnh nhân đang chờ hoặc đang khám trong ngày (nạp trước cho lúc mất mạng, OFF-4).
   * `patientIds` chỉ lọc bớt: không bao giờ trả về người ngoài hàng chờ của ngày đó.
   */
  prefetchQueue(day: string, patientIds?: string[]): Promise<QueuePatient[]>;
  cancelVisit(encounterId: string): Promise<'ok' | 'not-found' | 'not-waiting'>;
  /** `openedAt`: mở lúc mất mạng, mốc theo máy khách (đã kiểm tra hợp lý). */
  openVisit(encounterId: string, doctor: Doctor, now: Date, openedAt?: Date): Promise<OpenResult>;
  readVisit(encounterId: string): Promise<VisitContext | undefined>;
  /** Ngữ cảnh tối thiểu cho xem trước tin nhắc: chỉ Encounter + tên/SĐT/id bệnh nhân, KHÔNG đọc dị ứng/tiền sử/lượt trước. */
  reminderContext(encounterId: string): Promise<ReminderContext | undefined>;
  completeVisit(command: CompleteCommand): Promise<CompleteResult>;

  // Lịch hẹn (T-APPT). Trùng giờ vẫn đặt được (không chia khung giờ); `countAppointmentsAt` cho lễ tân biết số người cùng giờ.
  /** `created` là false khi `clientUuid` đã được dùng. undefined: không có bệnh nhân. */
  createAppointment(input: NewAppointmentInput): Promise<{ appointment: AppointmentView; created: boolean } | undefined>;
  /** Lịch chưa hủy của một ngày (giờ Việt Nam), theo giờ hẹn. */
  listAppointments(day: string): Promise<AppointmentView[]>;
  /** Lịch từ hôm nay trở đi của một bệnh nhân và ngày tái khám gợi ý theo đơn mới nhất. */
  patientAppointments(patientId: string, today: string): Promise<PatientAppointments>;
  countAppointmentsAt(slot: AppointmentSlot, exceptId?: string): Promise<number>;
  /** 'closed': lịch đã hủy hoặc người bệnh đã tới. 'conflict': người khác vừa sửa. Hủy lại một lịch đã hủy là 'ok'. */
  changeAppointment(id: string, change: AppointmentChange): Promise<'ok' | 'not-found' | 'closed' | 'conflict'>;

  listAllergies(patientId: string): Promise<AllergyView[]>;
  addAllergy(patientId: string, input: { clientUuid: string; kind: 'class' | 'ingredient'; value: string; label?: string | undefined }, now: Date): Promise<AllergyView | undefined>;
  removeAllergy(patientId: string, allergyId: string): Promise<boolean>;
  listHistory(patientId: string): Promise<HistoryItem[]>;
  addHistory(patientId: string, input: { clientUuid: string; text: string }, now: Date): Promise<HistoryItem | undefined>;
  removeHistory(patientId: string, itemId: string): Promise<boolean>;
  patientVisits(patientId: string, limit: number): Promise<VisitSummary[]>;

  readPrescription(id: string): Promise<PrescriptionDetail | undefined>;
  pendingPrescriptions(limit: number): Promise<PendingPrescription[]>;
  /** Đưa việc gửi của đơn về "chờ gửi" để thử ngay. 'not-retryable' nếu đơn đã gửi xong. */
  retryPrescription(id: string, now: Date): Promise<'ok' | 'not-found' | 'not-retryable'>;

  finishedVisits(fromDay: string, limit: number): Promise<{ visits: FinishedVisit[]; truncated: boolean }>;
  /** Quét `limit` lượt khám đã đóng mới nhất, báo lượt thiếu bản ghi (T-IDEM-2b). Chỉ đọc. */
  scanClosedVisits(limit: number): Promise<ClosedVisitScan>;
}

/** Trả về kho của phòng khám theo `slug`. `slug` luôn lấy từ phiên đã xác thực, không từ tham số của yêu cầu. */
export type StoreFactory = (tenantSlug: string) => Promise<ClinicStore>;
