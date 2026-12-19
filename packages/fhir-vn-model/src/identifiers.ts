// Hệ định danh. Dùng URN tạm cho đến khi chốt tên miền chuẩn (kế hoạch, Q9, T-FHIR).
export const SYSTEMS = {
  cccd: 'urn:phongmach:cccd',
  clientUuid: 'urn:phongmach:client-uuid',
  /** Mã đơn thuốc do cổng quốc gia cấp sau khi nhận đơn (M0: cổng mô phỏng). */
  prescriptionCode: 'urn:phongmach:ma-don-thuoc-quoc-gia',
  /** Mã đơn nội bộ sinh lúc ký, in lên đơn (mã QR). Cơ chế mã thật phụ thuộc cổng quốc gia (TL34 Q1). */
  prescriptionLocal: 'urn:phongmach:ma-don-noi-bo',
  visitCode: 'urn:phongmach:luot-kham',
  drug: 'urn:phongmach:thuoc',
  icd10: 'http://hl7.org/fhir/sid/icd-10',
  allergyClass: 'urn:phongmach:nhom-di-ung',
  ingredient: 'urn:phongmach:hoat-chat',
  specialty: 'urn:phongmach:chuyen-khoa',
  priority: 'urn:phongmach:uu-tien',
  task: 'urn:phongmach:task',
  /** Người dùng ứng dụng (nhân viên phòng khám). */
  user: 'urn:phongmach:nguoi-dung',
} as const;

export const EXTENSIONS = {
  /** Đánh dấu một HumanName là bản không dấu do hệ thống sinh ra để tìm kiếm (T-NAME). */
  nameFolded: 'urn:phongmach:ext:name-folded',
  queueNumber: 'urn:phongmach:ext:so-thu-tu',
  /** Lúc bác sĩ mở hồ sơ: mốc bắt đầu của đồng hồ phiên khám (T-TELE). */
  examOpened: 'urn:phongmach:ext:luc-mo-ho-so',
  /** Mốc mở hồ sơ theo đồng hồ của ai: 'client' khi mở lúc mất mạng (máy khách gửi lúc đồng bộ); không có là máy chủ. */
  examOpenedSource: 'urn:phongmach:ext:nguon-luc-mo-ho-so',
  visitSeconds: 'urn:phongmach:ext:thoi-gian-kham-giay',
  /** Thời gian phiên khám đo ở đâu: 'server', 'client' (ký khi mất mạng), 'client-invalid' (giờ máy khách không hợp lý, không tính). */
  visitSecondsSource: 'urn:phongmach:ext:nguon-thoi-gian-kham',
  /** Xác nhận của bác sĩ trước một cảnh báo kê đơn. */
  ruleAck: 'urn:phongmach:ext:xac-nhan-canh-bao',
  /** Chữ ký mô phỏng, không có giá trị pháp lý. */
  simulated: 'urn:phongmach:ext:mo-phong',
  attempts: 'urn:phongmach:ext:so-lan-gui',
  nextAttempt: 'urn:phongmach:ext:lan-gui-tiep',
  claimedAt: 'urn:phongmach:ext:nhan-viec-luc',
  lastError: 'urn:phongmach:ext:loi-gan-nhat',
  followUpDays: 'urn:phongmach:ext:tai-kham-sau-ngay',
  /** Lúc nhân viên đánh dấu đã gọi hoặc nhắn nhắc lịch hẹn (nhắc tay, hệ thống không gửi gì). */
  remindedAt: 'urn:phongmach:ext:luc-nhac-hen',
  /** Nguồn của lượt khám: 'remote' cho đăng ký từ xa. Ghi lúc tạo, giữ nguyên suốt vòng đời (kể cả sau check-in). */
  origin: 'urn:phongmach:ext:nguon-dang-ky',
  /** Mốc lễ tân check-in vật lý một lượt đăng ký từ xa (planned → arrived). Để xếp "ngay sau ca đang khám". */
  checkedInAt: 'urn:phongmach:ext:check-in-luc',
  /** Mốc bác sĩ gọi tiếp mà lượt đăng ký từ xa chưa có mặt tại quầy (no-show tạm). */
  noShowAt: 'urn:phongmach:ext:chua-co-mat',
  /**
   * Mốc khách quay lại quầy SAU KHI đã lỡ lượt (có `noShowAt` lúc check-in). Dấu hiệu bền, duy nhất để `sortQueue` cho chen
   * ngay sau ca đang khám; khách đăng ký từ xa tới đúng lượt không có extension này và giữ thứ tự theo số.
   */
  returnedAt: 'urn:phongmach:ext:quay-lai-sau-lo-luot',
  /** Số tin nhắc đã gửi cho lượt (chống spam: trần số tin). */
  reminderSentCount: 'urn:phongmach:ext:nhac-so-tin',
  /** Thời điểm gửi tin nhắc gần nhất (chống spam: im lặng tối thiểu). */
  reminderLastSentAt: 'urn:phongmach:ext:nhac-gui-luc',
  /** ETA đã báo khách ở tin gần nhất (so sánh ngưỡng lệch). */
  reminderLastEtaAt: 'urn:phongmach:ext:nhac-eta-da-bao',
  /** Đã gửi mốc "sắp tới lượt" chưa (gửi một lần). */
  reminderSentSoon: 'urn:phongmach:ext:nhac-da-bao-sap-toi',
  /** Đã gửi mốc "đã qua lượt, mời quay lại" chưa (gửi một lần). */
  reminderSentMissed: 'urn:phongmach:ext:nhac-da-bao-qua-luot',
} as const;

/**
 * Hệ của các khóa tìm chính xác ghi vào `Patient.meta.tag` (T-NAME, tiêu chí M0-3). Medplum tìm tên theo ĐẦU TỪ và số điện thoại
 * theo "chứa", không xếp hạng và cắt ở số kết quả yêu cầu; ở phòng khám lớn, người khớp đúng có thể nằm ngoài phần được trả về.
 * Tìm theo `_tag` thì chính xác và có chỉ mục. Xem `searchKeys.ts`.
 */
export const SEARCH_TAGS = {
  /** Một từ của tên không dấu, chữ thường ("nguyen", "an"). */
  nameWord: 'urn:phongmach:tim:tu-ten',
  /** 4 số cuối của số điện thoại. */
  phoneSuffix: 'urn:phongmach:tim:sdt-4-so-cuoi',
} as const;

/** Tham số `If-None-Exist` để tạo có điều kiện theo UUID do client sinh (T-IDEM). */
export function clientUuidQuery(clientUuid: string): string {
  return `identifier=${SYSTEMS.clientUuid}|${clientUuid}`;
}
