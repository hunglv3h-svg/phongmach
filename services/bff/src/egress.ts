// Kiểm soát kết nối ra ngoài của BFF (T-EGR, phần BFF): BFF chỉ được gọi tới các host trong danh sách cho phép, mặc định chặn.
// Lớp duy nhất gọi ra ngoài là MedplumClient (medplum.ts), nên bọc `fetch` của nó. Phần Medplum tự gọi ra ngoài (HIBP F2, kiểm
// tra phiên bản F7) cần mạng nội bộ + proxy egress ở Compose: việc T-EGR-2.

/** Host (kèm cổng nếu có, như `URL.host`) ngoài danh sách cho phép. Lời gọi không được gửi đi. */
export class EgressBlockedError extends Error {
  constructor(readonly host: string) {
    super(`Kết nối ra ngoài bị chặn: ${host} không nằm trong EGRESS_ALLOW`);
    this.name = 'EgressBlockedError';
  }
}

/** `host[:port]` viết thường, như `new URL(...).host`. */
export const hostOf = (url: string): string => new URL(url).host.toLowerCase();

/**
 * `fetch` chỉ gửi tới host trong `allow`; host khác ném `EgressBlockedError` trước khi mở kết nối. URL không đọc được cũng bị
 * chặn (fail-closed). `onBlocked` để ghi log (chỉ host, không đường dẫn hay tham số: đường dẫn FHIR có thể mang id bệnh nhân).
 */
export function egressFetch(allow: ReadonlySet<string>, onBlocked: (host: string) => void = () => undefined, inner: typeof fetch = fetch): typeof fetch {
  return (input, init) => {
    let host: string;
    try {
      host = hostOf(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    } catch {
      host = '(URL không đọc được)';
    }
    if (!allow.has(host)) {
      onBlocked(host);
      return Promise.reject(new EgressBlockedError(host));
    }
    return inner(input, init);
  };
}
