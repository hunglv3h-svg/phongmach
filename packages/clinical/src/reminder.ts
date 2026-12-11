// Mẫu tin nhắc giờ chờ (SMS/Zalo, M0: chỉ xem trước, mô phỏng) + logic chống spam + đọc/ghi trạng thái nhắc.
// Mọi hàm thuần: không gọi mạng, test được bằng thời gian ảo. Tin KHÔNG chứa dữ liệu sức khỏe; trường người dùng
// nhập đưa vào tin đều qua `zaloField`; số điện thoại người nhận che bằng `maskPhone`.
import type { Encounter } from '@medplum/fhirtypes';
import { EXTENSIONS, maskPhone } from '@phongmach/fhir-vn-model';
import type { QueueItem } from './dto.js';
import { zaloField } from './zalo.js';

export type ReminderMilestone = 'registered' | 'soon' | 'delayed' | 'missed';
export type ReminderChannel = 'sms' | 'zalo';

export interface ReminderParams {
  clinic: string;
  /** Tùy chọn, đã lọc bằng zaloField. */
  patientName?: string;
  number: number;
  /** "khoảng 19:40" theo giờ Việt Nam. Không có khi no-show (chưa tính được ETA). */
  etaText?: string;
  milestone: ReminderMilestone;
}

export interface ReminderMessage {
  channel: ReminderChannel;
  /** Số nhận đã che (maskPhone). Không có khi không có SĐT hợp lệ. */
  recipient?: string;
  params: ReminderParams;
  /** Các dòng của tin, văn bản thuần. */
  lines: string[];
}

export interface SpamPolicy {
  /** Ngưỡng lệch ETA để gửi "delayed" (phút). */
  deltaMinutes: number;
  /** Im lặng tối thiểu giữa 2 tin (phút). */
  quietMinutes: number;
  /** Trần số tin mỗi lượt. */
  maxPerVisit: number;
  /** "sắp tới lượt" khi ahead <= soonAhead. */
  soonAhead: number;
}

export const DEFAULT_SPAM_POLICY: SpamPolicy = { deltaMinutes: 20, quietMinutes: 15, maxPerVisit: 4, soonAhead: 2 };

export interface ReminderState {
  sentCount: number;
  /** ISO. */
  lastSentAt?: string;
  /** ETA đã báo khách gần nhất (ISO). */
  lastNotifiedEtaAt?: string;
  sentSoon?: boolean;
  sentMissed?: boolean;
}

export interface ReminderDecision {
  send: boolean;
  milestone?: ReminderMilestone;
  /** Vì sao gửi/không gửi (để log, KHÔNG chứa PII). */
  reason: string;
}

const MINUTE_MS = 60_000;
const OFFSET_MS = 7 * 3_600_000;

/** "khoảng HH:MM" theo giờ Việt Nam (UTC+7). */
export function etaTextOf(etaAtIso: string): string {
  const d = new Date(new Date(etaAtIso).getTime() + OFFSET_MS);
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const mm = String(d.getUTCMinutes()).padStart(2, '0');
  return `khoảng ${hh}:${mm}`;
}

/** Chọn kênh SMS → Zalo. SMS nếu có SĐT hợp lệ; không thì Zalo; không có cả hai → undefined (không gửi). */
export function pickChannel(hasPhone: boolean, hasZalo: boolean): ReminderChannel | undefined {
  if (hasPhone) return 'sms';
  if (hasZalo) return 'zalo';
  return undefined;
}

const MILESTONE_LINE: Record<ReminderMilestone, (p: ReminderParams) => string> = {
  registered: (p) => `Đã ghi nhận đăng ký khám, số thứ tự ${p.number}${p.etaText ? `, dự kiến ${p.etaText}` : ''}.`,
  soon: (p) => `Sắp tới lượt số ${p.number}${p.etaText ? ` (${p.etaText})` : ''}, mời Quý khách tới quầy.`,
  delayed: (p) => `Lượt số ${p.number} dự kiến lùi giờ${p.etaText ? `, nay ${p.etaText}` : ''}.`,
  missed: (p) => `Đã tới lượt số ${p.number} nhưng chưa thấy Quý khách; mời Quý khách quay lại quầy để được gọi tiếp.`,
};

/**
 * Dựng tin nhắc. `lines` KHÔNG chứa dữ liệu sức khỏe (chẩn đoán/triệu chứng/thuốc/lý do khám): chỉ tên phòng khám,
 * (tùy chọn) tên khách đã lọc, số thứ tự, giờ ước tính, câu theo mốc. `recipient` = maskPhone(phone) nếu có.
 */
export function reminderMessage(input: {
  clinic: string;
  patientName?: string | undefined;
  number: number;
  etaAt?: string | undefined;
  milestone: ReminderMilestone;
  channel: ReminderChannel;
  phone?: string | undefined;
}): ReminderMessage {
  const name = zaloField(input.patientName);
  const params: ReminderParams = {
    clinic: zaloField(input.clinic),
    ...(name ? { patientName: name } : {}),
    number: input.number,
    ...(input.etaAt ? { etaText: etaTextOf(input.etaAt) } : {}),
    milestone: input.milestone,
  };
  const recipient = input.phone ? maskPhone(input.phone) : undefined;
  return {
    channel: input.channel,
    ...(recipient ? { recipient } : {}),
    params,
    lines: [
      params.clinic,
      `Kính gửi Quý khách${params.patientName ? ` ${params.patientName}` : ''},`,
      MILESTONE_LINE[params.milestone](params),
    ],
  };
}

export interface ReminderInput {
  now: Date;
  ahead: number;
  etaAt?: string | undefined;
  noShow: boolean;
  state: ReminderState;
  policy: SpamPolicy;
}

export interface MilestoneSelection {
  /** Mốc phù hợp lúc này; không có khi không có gì để báo. */
  milestone?: ReminderMilestone;
  /** Vì sao chọn/không chọn (KHÔNG chứa PII). */
  reason: string;
}

/**
 * NGUỒN DUY NHẤT chọn mốc tin cho một lượt, dùng chung cho bản xem trước (BFF) và đường gửi (qua `decideReminder`).
 * Ưu tiên `missed` > `soon` > `registered` > `delayed`; chưa xét chống spam:
 * - no-show: `missed` nếu chưa gửi, nếu đã gửi thì dừng tin ETA (`missed-sent`); không xét mốc khác khi no-show;
 * - `soon` khi `ahead <= soonAhead` và chưa gửi `soon`;
 * - `registered` (xác nhận đăng ký kèm giờ ước tính) khi lượt chưa nhận tin nào;
 * - `delayed` khi ETA lệch >= `deltaMinutes` so với ETA đã báo gần nhất.
 */
export function selectMilestone(args: Omit<ReminderInput, 'now'>): MilestoneSelection {
  const { ahead, etaAt, noShow, state, policy } = args;
  if (noShow) return state.sentMissed ? { reason: 'missed-sent' } : { milestone: 'missed', reason: 'missed' };
  if (ahead <= policy.soonAhead && !state.sentSoon) return { milestone: 'soon', reason: 'soon' };
  if (state.sentCount === 0) return { milestone: 'registered', reason: 'registered' };
  if (etaAt && state.lastNotifiedEtaAt) {
    const diff = Math.abs(new Date(etaAt).getTime() - new Date(state.lastNotifiedEtaAt).getTime());
    if (diff >= policy.deltaMinutes * MINUTE_MS) return { milestone: 'delayed', reason: 'delayed' };
  }
  return { reason: 'no-change' };
}

/**
 * Quyết định có gửi tin nhắc không cho một lượt. Hàm thuần (không tác dụng phụ), test bằng thời gian ảo.
 * Chọn mốc TRƯỚC (`selectMilestone`), rồi mới chống spam. Mỗi lần CHỈ phát một mốc. `etaAt` undefined khi no-show.
 * `missed` (tin duy nhất mời khách quay lại) KHÔNG bị chặn bởi im lặng tối thiểu và có suất riêng ngoài `maxPerVisit`
 * (chỉ gửi một lần nhờ `sentMissed`); trần `maxPerVisit` đếm các tin còn lại. `reason` KHÔNG chứa PII.
 */
export function decideReminder(args: ReminderInput): ReminderDecision {
  const { now, state, policy } = args;
  const selected = selectMilestone(args);
  if (!selected.milestone) return { send: false, reason: selected.reason };
  if (selected.milestone !== 'missed') {
    const regular = state.sentCount - (state.sentMissed ? 1 : 0);
    if (regular >= policy.maxPerVisit) return { send: false, reason: 'cap' };
    if (state.lastSentAt && now.getTime() - new Date(state.lastSentAt).getTime() < policy.quietMinutes * MINUTE_MS) {
      return { send: false, reason: 'quiet' };
    }
  }
  return { send: true, milestone: selected.milestone, reason: selected.reason };
}

/**
 * Tập lượt còn có thể nhắc, từ danh sách đã `sortQueue`:
 * - `waiting` (đã tới quầy, đang chờ) và `planned-remote` chưa no-show (đang chờ tới lượt);
 * - `planned-remote` ĐANG no-show (có để phát đúng một `missed` rồi tạm dừng — các lượt này không có ETA);
 * - loại hẳn `in-exam` (đang khám), `done`, `cancelled`.
 */
export function plannableVisits(sorted: QueueItem[]): QueueItem[] {
  return sorted.filter((i) => i.status === 'waiting' || i.status === 'planned-remote');
}

const intOf = (enc: Encounter, url: string): number | undefined => enc.extension?.find((x) => x.url === url)?.valueInteger;
const dtOf = (enc: Encounter, url: string): string | undefined => enc.extension?.find((x) => x.url === url)?.valueDateTime;
const boolOf = (enc: Encounter, url: string): boolean | undefined => enc.extension?.find((x) => x.url === url)?.valueBoolean;

/** Đọc `ReminderState` từ các extension nhắc lịch trên Encounter (hàm thuần). */
export function readReminderState(enc: Encounter): ReminderState {
  return {
    sentCount: intOf(enc, EXTENSIONS.reminderSentCount) ?? 0,
    ...(dtOf(enc, EXTENSIONS.reminderLastSentAt) ? { lastSentAt: dtOf(enc, EXTENSIONS.reminderLastSentAt) } : {}),
    ...(dtOf(enc, EXTENSIONS.reminderLastEtaAt) ? { lastNotifiedEtaAt: dtOf(enc, EXTENSIONS.reminderLastEtaAt) } : {}),
    ...(boolOf(enc, EXTENSIONS.reminderSentSoon) ? { sentSoon: true } : {}),
    ...(boolOf(enc, EXTENSIONS.reminderSentMissed) ? { sentMissed: true } : {}),
  };
}

const REMINDER_URLS = new Set<string>([
  EXTENSIONS.reminderSentCount,
  EXTENSIONS.reminderLastSentAt,
  EXTENSIONS.reminderLastEtaAt,
  EXTENSIONS.reminderSentSoon,
  EXTENSIONS.reminderSentMissed,
]);

/**
 * Ghi `ReminderState` sau một lần gửi vào Encounter (hàm thuần, nhận/trả Encounter). Tăng `sentCount`, đặt `lastSentAt=now`;
 * theo mốc: `lastNotifiedEtaAt=etaAt` (soon/delayed), `sentSoon=true` (soon), `sentMissed=true` (missed).
 */
export function applyReminder(enc: Encounter, decision: ReminderDecision, etaAt: string | undefined, now: Date): Encounter {
  const prev = readReminderState(enc);
  const next: ReminderState = {
    sentCount: prev.sentCount + 1,
    lastSentAt: now.toISOString(),
    ...(prev.lastNotifiedEtaAt ? { lastNotifiedEtaAt: prev.lastNotifiedEtaAt } : {}),
    ...(prev.sentSoon ? { sentSoon: true } : {}),
    ...(prev.sentMissed ? { sentMissed: true } : {}),
  };
  if (decision.milestone === 'soon') {
    next.sentSoon = true;
    if (etaAt) next.lastNotifiedEtaAt = etaAt;
  } else if (decision.milestone === 'delayed' || decision.milestone === 'registered') {
    if (etaAt) next.lastNotifiedEtaAt = etaAt;
  } else if (decision.milestone === 'missed') {
    next.sentMissed = true;
  }
  const kept = (enc.extension ?? []).filter((x) => !REMINDER_URLS.has(x.url ?? ''));
  const extension = [
    ...kept,
    { url: EXTENSIONS.reminderSentCount, valueInteger: next.sentCount },
    ...(next.lastSentAt ? [{ url: EXTENSIONS.reminderLastSentAt, valueDateTime: next.lastSentAt }] : []),
    ...(next.lastNotifiedEtaAt ? [{ url: EXTENSIONS.reminderLastEtaAt, valueDateTime: next.lastNotifiedEtaAt }] : []),
    ...(next.sentSoon ? [{ url: EXTENSIONS.reminderSentSoon, valueBoolean: true }] : []),
    ...(next.sentMissed ? [{ url: EXTENSIONS.reminderSentMissed, valueBoolean: true }] : []),
  ];
  return { ...enc, extension };
}
