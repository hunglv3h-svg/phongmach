import { useEffect, useRef, useState } from 'react';
import { api, type ReminderPreview as ReminderPreviewData } from '../api';

/** Nhãn mô phỏng (KH 5.1/NFR-6: mọi phần mô phỏng có nhãn trên màn hình). */
export const REMINDER_SIMULATED_LABEL = 'MÔ PHỎNG: không có tin nhắn nào được gửi';

const CHANNEL_LABEL: Record<'sms' | 'zalo', string> = { sms: 'SMS', zalo: 'Zalo' };

/**
 * Bản xem trước tin nhắc giờ chờ (M0: mô phỏng, không gửi). Lấy nội dung từ `GET /api/queue/:id/reminder-preview`
 * (BFF dựng từ hàm thuần `reminderMessage`, không chứa dữ liệu sức khỏe). Gửi SMS/Zalo thật là việc của M1.
 */
export function ReminderPreview({ token, id, onClose }: { token: string; id: string; onClose: () => void }) {
  const [data, setData] = useState<ReminderPreviewData>();
  const [error, setError] = useState<string>();
  const close = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    close.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await api.reminderPreview(token, id);
        if (live) setData(r);
      } catch (e) {
        if (live) setError((e as Error).message);
      }
    })();
    return () => {
      live = false;
    };
  }, [token, id]);

  return (
    <div className="dialog-backdrop">
      <section className="card dialog" role="dialog" aria-modal="true" aria-labelledby="reminder-title" data-testid="reminder-preview">
        <h2 id="reminder-title">Xem trước tin nhắc giờ chờ</h2>
        <p className="badge warn" data-testid="reminder-simulated">{REMINDER_SIMULATED_LABEL}</p>
        {error && <p className="error" role="alert">{error}</p>}
        {!data && !error && <p className="muted">Đang tải…</p>}
        {data && (
          <>
            <p data-testid="reminder-channel">
              Kênh: {data.channel ? <b>{CHANNEL_LABEL[data.channel]}</b> : <span className="muted">chưa có số điện thoại hợp lệ</span>}
              {data.channel && <> · Gửi tới: {data.recipient ? <b className="mono">{data.recipient}</b> : <span className="muted">—</span>}</>}
            </p>
            {data.note && <p className="offline-note small" data-testid="reminder-note">{data.note}</p>}
            {data.milestone && !data.wouldSend && (
              <p className="muted small" data-testid="reminder-held">Lúc này bộ gửi sẽ chưa gửi tin này (chống gửi dồn dập).</p>
            )}
            <div className="zalo-message" data-testid="reminder-message">
              {data.lines.map((line, i) => <p key={i}>{line}</p>)}
            </div>
            <p className="muted small" data-testid="reminder-why">
              Tin nhắc chỉ có số thứ tự và giờ ước tính, không có chẩn đoán, triệu chứng hay tên thuốc.
              Gửi SMS/Zalo thật cần nhà cung cấp brandname và sự đồng ý nhận tin của khách (M1).
            </p>
          </>
        )}
        <div className="actions">
          <button className="primary" ref={close} onClick={onClose} data-testid="reminder-close">Đóng</button>
        </div>
      </section>
    </div>
  );
}
