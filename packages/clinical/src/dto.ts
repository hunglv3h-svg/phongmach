// Kiểu dữ liệu dùng chung giữa BFF và giao diện (chỉ là hình dạng JSON; không phụ thuộc FHIR).
import type { PatientSummary } from '@phongmach/fhir-vn-model';
import type { Allergy } from '@phongmach/rules';

export type Specialty = 'noi' | 'nhi';
export const SPECIALTIES: readonly Specialty[] = ['noi', 'nhi'];
export const SPECIALTY_LABEL: Record<Specialty, string> = { noi: 'Nội tổng quát', nhi: 'Nhi' };

export type QueuePriority = 'normal' | 'appointment' | 'urgent';
export const PRIORITIES: readonly QueuePriority[] = ['normal', 'appointment', 'urgent'];
export const PRIORITY_LABEL: Record<QueuePriority, string> = { normal: 'Thường', appointment: 'Đã hẹn', urgent: 'Cấp cứu/ưu tiên' };

// 'planned-remote' là trạng thái HIỂN THỊ (đã đăng ký-chưa tới quầy), ánh xạ từ Encounter.status 'planned';
// không phải một giá trị enum lưu trữ mới trên FHIR.
export type QueueStatus = 'planned-remote' | 'waiting' | 'in-exam' | 'done' | 'cancelled';

export const QUEUE_STATUS_LABEL: Record<QueueStatus, string> = {
  'planned-remote': 'Đã đăng ký · chưa tới',
  waiting: 'Đang chờ',
  'in-exam': 'Đang khám',
  done: 'Xong',
  cancelled: 'Hủy',
};

export interface QueueItem {
  /** id lượt khám (Encounter). */
  id: string;
  number: number;
  /** YYYYMMDD-NNN */
  code: string;
  status: QueueStatus;
  priority: QueuePriority;
  specialty: Specialty;
  patientId: string;
  patientName: string;
  birthDate?: string;
  arrivedAt: string;
  calledAt?: string;
  doctorName?: string;
  /** Người dùng đang giữ hồ sơ (để giao diện biết "bạn đang khám"). */
  doctorUserId?: string;
  reason?: string;
  /**
   * UUID của lần bấm "Cấp số" tạo ra lượt này (máy khách sinh ngẫu nhiên, viết thường). Không phải dữ liệu bệnh nhân.
   * Máy khách dùng nó để nhận ra lượt của chính mình khi yêu cầu cấp số tới được máy chủ mà phản hồi không về.
   */
  clientUuid?: string;
  /** Lượt đăng ký từ xa (có extension origin = 'remote'). */
  remote?: boolean;
  /** Mốc check-in vật lý tại quầy của lượt đăng ký từ xa. Thời gian chờ trên màn hàng chờ tính từ mốc này. */
  checkedInAt?: string;
  /** Tới lượt mà chưa có mặt tại quầy: bác sĩ đã gọi tiếp. */
  noShow?: boolean;
  /** Mốc quay lại quầy SAU KHI đã lỡ lượt (no-show). Chỉ lượt có mốc này được chen ngay sau ca đang khám cùng chuyên khoa. */
  returnedAt?: string;
  /** Giờ khám ước tính (ISO). Không có khi không tính được (đã done/cancelled). */
  etaAt?: string;
  /** Phản hồi đăng ký từ xa: BFF không tính được giờ ước tính cho lượt vừa tạo (giao diện phải nói rõ, không im lặng bỏ dòng). */
  etaUnavailable?: boolean;
  /** ETA là ước tính thô (dùng hằng số dự phòng vì chưa đủ số liệu p50). */
  etaRough?: boolean;
  /** Cờ cảnh báo cho lễ tân: ETA lệch > 15 phút so với giờ đã báo khách gần nhất. */
  etaWarn?: boolean;
  /** ETA đã báo khách gần nhất (từ trạng thái nhắc lịch). BFF dùng để tính `etaWarn`; web không cần hiển thị. */
  lastNotifiedEtaAt?: string;
}

/** Màn hình chờ chỉ có số thứ tự và chữ cái đầu: không có họ tên đầy đủ (tối thiểu hóa dữ liệu hiển thị nơi công cộng). */
export interface DisplayItem {
  number: number;
  initials: string;
  priority: QueuePriority;
}

export interface DisplayBoard {
  clinic: string;
  now: string;
  inExam: DisplayItem[];
  waiting: DisplayItem[];
}

export interface VitalsInput {
  temperatureC?: number;
  pulse?: number;
  systolic?: number;
  diastolic?: number;
  respiratoryRate?: number;
  spo2?: number;
  weightKg?: number;
  heightCm?: number;
}

export interface ExamInput {
  reason?: string;
  symptoms?: string;
  findings?: string;
  vitals: VitalsInput;
}

export interface AllergyView extends Allergy {
  id: string;
  recordedAt?: string;
}

export interface HistoryItem {
  id: string;
  text: string;
  recordedAt?: string;
}

/** Trạng thái gửi cổng liên thông của một đơn. */
export type GatewayStatus = 'signed' | 'sending' | 'retry' | 'sent' | 'failed';

export const GATEWAY_LABEL: Record<GatewayStatus, string> = {
  signed: 'Đã ký',
  sending: 'Đang gửi',
  retry: 'Chờ gửi lại',
  sent: 'Đã gửi',
  failed: 'Lỗi, cần xử lý',
};

export interface GatewayView {
  taskId: string;
  status: GatewayStatus;
  attempts: number;
  nextAttemptAt?: string;
  lastError?: string;
  nationalCode?: string;
}

export interface PrescriptionLineView {
  drug: string;
  name: string;
  unit: string;
  instruction: string;
  quantity?: number;
  perDose?: number;
  timesPerDay?: number;
  days?: number;
}

export interface AckView {
  key: string;
  message: string;
  reason: string;
}

export interface PrescriptionSummary {
  /** id của List đại diện cho đơn. */
  id: string;
  /** Mã đơn nội bộ in trên đơn. */
  code: string;
  signedAt: string;
  signerName?: string;
  patientId: string;
  patientName?: string;
  lines: PrescriptionLineView[];
  advice?: string;
  followUpDays?: number;
  acknowledgements: AckView[];
  gateway?: GatewayView;
}

/** Một lịch hẹn. `day`/`time` là giờ Việt Nam, tính ở BFF để máy khách đặt múi giờ khác vẫn hiện đúng. */
export interface AppointmentView {
  id: string;
  patientId: string;
  patientName: string;
  phone?: string;
  /** YYYY-MM-DD */
  day: string;
  /** HH:MM */
  time: string;
  /** Lúc nhân viên đánh dấu đã nhắc (gọi hoặc nhắn tay). */
  remindedAt?: string;
  /** Lượt khám đã dùng lịch này: 'registered' đã cấp số từ xa, chưa tới; 'arrived' đã tới quầy. Có thì không đổi hay hủy được nữa. */
  visit?: 'registered' | 'arrived';
}

export interface PatientAppointments {
  upcoming: AppointmentView[];
  /** Ngày tái khám theo đơn mới nhất; không có khi đã qua hoặc đã có lịch chưa tới. */
  suggestedDay?: string;
}

export interface DiagnosisView {
  code: string;
  name: string;
}

export interface VisitSummary {
  encounterId: string;
  date: string;
  specialty: Specialty;
  doctorName?: string;
  reason?: string;
  symptoms?: string;
  findings?: string;
  vitals: VitalsInput;
  diagnoses: DiagnosisView[];
  prescription?: PrescriptionSummary;
  visitSeconds?: number;
}

/** Số đo thời gian phiên khám (T-TELE), tính từ lúc bác sĩ mở hồ sơ đến lúc ký và in. */
export interface VisitMetrics {
  from: string;
  to: string;
  targetP50Seconds: number;
  targetP90Seconds: number;
  /** Phiên dài hơn ngưỡng bị loại (thường là bỏ dở hoặc đi ăn trưa), nêu rõ số lượng để không giấu. */
  excludedLongerThanSeconds: number;
  /** Có nhiều lượt hơn số tối đa đọc được nên số liệu chưa đủ. */
  truncated: boolean;
  doctors: Array<MetricsGroup & { name: string }>;
  all: MetricsGroup;
}

export interface MetricsGroup {
  visits: number;
  excluded: number;
  /** Số lượt (đã tính trong `visits`) đo bằng đồng hồ máy khách vì mở hoặc ký lúc mất mạng (OFF-3). */
  clientMeasured: number;
  /** Lượt có giờ máy khách không hợp lý: không đo được, không tính vào phân vị, đếm riêng để không giấu. */
  invalidClock: number;
  p50Seconds?: number;
  p90Seconds?: number;
}

/** Bệnh nhân trong hàng chờ hôm nay kèm dị ứng, nạp sẵn về máy để tìm và khám khi mất mạng (OFF-4). */
export interface QueuePatient {
  patient: PatientSummary;
  allergies: AllergyView[];
}

/** Mọi thứ bác sĩ cần thấy khi mở hồ sơ để khám. */
export interface VisitContext {
  visit: QueueItem;
  patient: PatientSummary;
  allergies: AllergyView[];
  history: HistoryItem[];
  /** Các lượt khám đã xong gần nhất, mới nhất trước (không gồm lượt hiện tại). */
  previous: VisitSummary[];
}

/** Đơn thuốc kèm thông tin cần để in. */
export interface PrescriptionDetail {
  prescription: PrescriptionSummary;
  patient: PatientSummary;
  diagnoses: DiagnosisView[];
  encounterId: string;
}

/** Một dòng ở màn hình "đơn chưa gửi được". */
export interface PendingPrescription {
  prescriptionId: string;
  code: string;
  signedAt: string;
  patientName?: string;
  doctorName?: string;
  gateway: GatewayView;
}
