import { PRIORITY_LABEL, SPECIALTY_LABEL } from '@phongmach/clinical';
import { useEffect, useState } from 'react';
import { api, type AuthState } from '../api';
import { ageText, formatClock, pad3, waitText } from '../format';
import { useNow, usePoll } from '../hooks';
import type { LocalQueueItem } from '../local/cache';
import { NEED_NETWORK, type Opened } from '../local/client';
import { useOffline } from '../local/OfflineProvider';
import { ReminderPreview } from '../queue/ReminderPreview';
import { QUEUE_STATUS_LABEL } from '../queue/labels';

const CLOSED_SHOWN = 8;
const STATUS_LABEL = QUEUE_STATUS_LABEL;

export function Queue({ auth, onOpenVisit }: { auth: AuthState; onOpenVisit: (opened: Opened) => void }) {
  const { token, user } = auth;
  const { client, online, sync } = useOffline();
  // Có mạng: tải hàng chờ của máy chủ (giữ ảnh chụp và nạp trước người mới). Mất mạng: không gọi, dùng ảnh chụp trên máy.
  const server = usePoll((signal) => (online ? client.refreshQueue(signal) : Promise.resolve(undefined)), 5000, [token, client, online]);
  const [merged, setMerged] = useState<{ items: LocalQueueItem[]; offline: boolean; fetchedAt?: string }>();
  const now = useNow(15_000);
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState<string>();
  // Lượt đang chờ xác nhận hủy (giữ cả dòng để hộp thoại gọi đúng tên và số). Hủy là thao tác phá hủy nên phải xác nhận trước.
  const [pendingCancel, setPendingCancel] = useState<LocalQueueItem>();
  // id lượt đang mở bản xem trước tin nhắc (mô phỏng).
  const [previewId, setPreviewId] = useState<string>();
  const clinical = user.role !== 'assistant';

  // Gộp với thao tác chưa đồng bộ trên máy, mỗi khi máy chủ trả hàng chờ mới hoặc hàng đợi đồng bộ thay đổi.
  useEffect(() => {
    let live = true;
    void (async () => {
      const fresh = server.data;
      const snap = fresh ? undefined : await client.snapshot();
      const items = await client.localQueue(fresh?.items ?? snap?.items ?? []);
      if (live) setMerged({ items, offline: !fresh, ...(snap ? { fetchedAt: snap.fetchedAt } : {}) });
    })();
    return () => {
      live = false;
    };
  }, [client, server.data, sync.version]);

  const act = async (id: string, fn: () => Promise<void>) => {
    setBusy(id);
    setError(undefined);
    try {
      await fn();
      server.reload();
    } catch (e) {
      setError((e as Error).message);
      server.reload();
    } finally {
      setBusy(undefined);
    }
  };

  const items = merged?.items ?? [];
  const inExam = items.filter((i) => i.status === 'in-exam');
  const waiting = items.filter((i) => i.status === 'waiting');
  // Đã đăng ký từ xa, chưa tới quầy: nhóm riêng, không nằm giữa những người đang đứng chờ thật.
  const plannedRemote = items.filter((i) => i.status === 'planned-remote');
  // Gần nhất trước, chỉ hiện CLOSED_SHOWN lượt để danh sách không dài ra suốt ngày.
  const closedAll = items.filter((i) => i.status === 'done' || i.status === 'cancelled').sort((a, b) => b.number - a.number);
  const closed = closedAll.slice(0, CLOSED_SHOWN);
  const renumbered = items.filter((i) => i.local?.renumbered);

  const row = (i: LocalQueueItem, next: boolean) => {
    const mine = i.doctorUserId === user.id;
    const age = ageText(i.birthDate);
    const local = i.local;
    return (
      // Khóa theo clientUuid của lần cấp số (Q-ROW): mục cấp số trên máy mang id tạm, máy chủ nhận thì id đổi sang id máy chủ; khóa theo
      // id thì React tháo dòng và dựng dòng mới đúng lúc người dùng bấm. Lượt khám không có clientUuid (máy chủ bản cũ) khóa theo id.
      <li key={i.clientUuid?.toLowerCase() ?? i.id} className={`queue-row ${i.status}`} data-testid="queue-row" data-status={i.status} data-number={i.number} data-tentative={String(!!local?.tentative)} data-pending={String(!!local?.pending)}>
        <span className="queue-number" aria-label={`Số ${i.number}${local?.tentative ? ' (tạm)' : ''}`}>
          {pad3(i.number)}
          {local?.tentative && <span className="tentative"> (tạm)</span>}
        </span>
        <div className="queue-who">
          <strong>{i.patientName}</strong>
          <small>{[age, SPECIALTY_LABEL[i.specialty], i.priority !== 'normal' ? PRIORITY_LABEL[i.priority] : undefined, i.reason].filter(Boolean).join(' · ')}</small>
        </div>
        <div className="queue-state">
          <span className={`badge ${i.status === 'waiting' ? 'warn' : i.status === 'in-exam' ? 'ok' : i.status === 'planned-remote' ? 'muted' : 'muted'}`}>{STATUS_LABEL[i.status]}</span>
          {i.remote && i.status === 'waiting' && <span className="badge muted" data-testid="row-remote">Đăng ký từ xa</span>}
          {i.noShow && <span className="badge bad" data-testid="row-no-show">Chưa có mặt</span>}
          {local?.pending && !local.attention && <span className="badge warn" data-testid="row-pending">Chờ đồng bộ</span>}
          {local?.attention && <span className="badge bad" data-testid="row-attention">Cần xử lý</span>}
          {/* Đăng ký từ xa: thời gian chờ tính từ lúc tới quầy (checkedInAt), không từ lúc gọi điện đăng ký (arrivedAt). */}
          {i.status === 'waiting' && <small>chờ {waitText(i.checkedInAt ?? i.arrivedAt, now)} (từ {formatClock(i.checkedInAt ?? i.arrivedAt)})</small>}
          {i.status === 'in-exam' && <small>{i.doctorName}</small>}
          {/* Cờ "lệch > 15 phút" (AC-6.2) chưa hiện: chưa có đường ghi giờ đã báo khách (reminderLastEtaAt), bộ gửi tin T5 sẽ ghi. */}
          {(i.status === 'waiting' || i.status === 'planned-remote') && i.etaAt && (
            <small data-testid="row-eta">
              Dự kiến khoảng {formatClock(i.etaAt)}
              {i.etaRough && <span className="badge warn" data-testid="row-eta-rough"> ước tính thô</span>}
            </small>
          )}
          {next && <span className="chip" data-testid="next-chip">Tiếp theo</span>}
        </div>
        <div className="queue-actions">
          {i.status === 'waiting' && clinical && (
            <button className={next ? 'primary' : 'secondary'} disabled={busy === i.id} onClick={() => void act(i.id, async () => onOpenVisit(await client.openVisit(i)))} data-testid="call">
              Gọi vào khám
            </button>
          )}
          {i.status === 'in-exam' && clinical && (
            <button className="secondary" disabled={!mine || busy === i.id} title={mine ? undefined : `Đang do ${i.doctorName ?? 'người khác'} khám`} onClick={() => void act(i.id, async () => onOpenVisit(await client.openVisit(i)))} data-testid="continue">
              {mine ? 'Tiếp tục khám' : 'Đang có người khám'}
            </button>
          )}
          {i.status === 'planned-remote' && (
            // Khách tới quầy: lễ tân/bác sĩ check-in để chuyển vào hàng chờ (planned → arrived). Cần mạng.
            <button className="primary" disabled={busy === i.id || !online} title={!online ? NEED_NETWORK : undefined} onClick={() => void act(i.id, async () => void (await api.arriveRemote(token, i.id)))} data-testid="remote-checkin">
              Check-in
            </button>
          )}
          {i.status === 'planned-remote' && clinical && !i.noShow && (
            // Tới lượt mà khách chưa có mặt: bác sĩ "gọi tiếp" cho ĐÚNG lượt này (đặt noShow); KHÔNG tự mở lượt kế.
            <button className="secondary" disabled={busy === i.id || !online} title={!online ? NEED_NETWORK : undefined} onClick={() => void act(i.id, async () => void (await api.noShow(token, i.id)))} data-testid="no-show">
              Gọi tiếp (chưa có mặt)
            </button>
          )}
          {(i.status === 'planned-remote' || (i.status === 'waiting' && i.remote)) && (
            <button className="ghost" disabled={!online || !!local?.tentative} title={!online ? NEED_NETWORK : undefined} onClick={() => setPreviewId(i.id)} data-testid="reminder-open">
              Xem trước tin nhắc <span className="badge warn">MÔ PHỎNG</span>
            </button>
          )}
          {(i.status === 'waiting' || i.status === 'planned-remote') && (
            // Hủy lượt: cần mạng (N4); lượt cấp lúc mất mạng chưa lên máy chủ thì chưa hủy được. Bấm chỉ MỞ hộp thoại xác nhận; chỉ khi xác nhận mới thực sự hủy.
            <button className="ghost" disabled={busy === i.id || !online || !!local?.tentative} title={!online ? NEED_NETWORK : local?.tentative ? 'Chưa đồng bộ' : undefined} onClick={() => setPendingCancel(i)} data-testid="cancel">Hủy</button>
          )}
        </div>
      </li>
    );
  };

  return (
    <main className="page">
      {previewId && <ReminderPreview token={token} id={previewId} onClose={() => setPreviewId(undefined)} />}
      {pendingCancel && (
        <div className="dialog-backdrop">
          <section className="card dialog" role="alertdialog" aria-labelledby="cancel-visit-title" data-testid="cancel-visit-dialog">
            <h2 id="cancel-visit-title">Hủy lượt khám?</h2>
            <p>Hủy lượt của {pendingCancel.patientName} số {pad3(pendingCancel.number)}?</p>
            <div className="actions">
              <button className="secondary" autoFocus onClick={() => setPendingCancel(undefined)} data-testid="cancel-visit-dismiss">Giữ lại</button>
              <button
                className="ghost"
                onClick={() => {
                  const id = pendingCancel.id;
                  setPendingCancel(undefined);
                  void act(id, async () => void (await api.cancelVisit(token, id)));
                }}
                data-testid="cancel-visit-confirm"
              >
                Hủy lượt
              </button>
            </div>
          </section>
        </div>
      )}
      <div className="page-head">
        <h1>Hàng chờ hôm nay{server.data ? <small> · {server.data.day.split('-').reverse().join('/')}</small> : null}</h1>
        <button className="secondary" onClick={server.reload}>Làm mới</button>
      </div>
      {merged?.offline && (
        <p className="offline-note" data-testid="queue-offline">
          Mất mạng: hàng chờ theo dữ liệu trên máy này{merged.fetchedAt ? ` (tải lần cuối lúc ${formatClock(merged.fetchedAt)})` : ''}. Người do máy khác cấp số khi mất mạng chưa hiện ở đây.
        </p>
      )}
      {renumbered.map((i) => (
        <p key={i.id} className="notice" role="status" data-testid="renumbered">
          Số {pad3(i.local!.renumbered!.from)} (cấp khi mất mạng) của {i.patientName} đã đổi thành {pad3(i.local!.renumbered!.to)}: máy khác đã cấp số đó trước.
        </p>
      ))}
      {(error || server.error) && <p className="error" role="alert">{error ?? server.error}</p>}
      {!merged && !server.error && <p className="muted">Đang tải…</p>}
      {merged && items.length === 0 && <p className="muted">Chưa có ai trong hàng chờ. Vào "Tiếp đón", tìm bệnh nhân rồi bấm "Cấp số".</p>}

      {inExam.length > 0 && (
        <section aria-label="Đang khám">
          <h2>Đang khám</h2>
          <ul className="queue-list" data-testid="in-exam">{inExam.map((i) => row(i, false))}</ul>
        </section>
      )}
      {waiting.length > 0 && (
        <section aria-label="Đang chờ">
          <h2>Đang chờ ({waiting.length})</h2>
          <ul className="queue-list" data-testid="waiting">{waiting.map((i, idx) => row(i, idx === 0))}</ul>
        </section>
      )}
      {plannedRemote.length > 0 && (
        <section aria-label="Đã đăng ký chưa tới">
          <h2>Đã đăng ký · chưa tới ({plannedRemote.length})</h2>
          <ul className="queue-list" data-testid="planned-remote">{plannedRemote.map((i) => row(i, false))}</ul>
        </section>
      )}
      {closed.length > 0 && (
        <section aria-label="Đã xong">
          <h2>Đã xong hoặc hủy ({closedAll.length})</h2>
          <ul className="queue-list compact" data-testid="closed">{closed.map((i) => row(i, false))}</ul>
          {closedAll.length > closed.length && <p className="muted small">… và {closedAll.length - closed.length} lượt cũ hơn trong ngày.</p>}
        </section>
      )}
    </main>
  );
}
