import { addDays, vnDay, type AppointmentSlot, type AppointmentView, type PatientAppointments as PatientData } from '@phongmach/clinical';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { formatDate, vnClock } from '../format';
import { usePoll } from '../hooks';
import { NEED_NETWORK } from '../local/client';
import { useOffline } from '../local/OfflineProvider';

/** Biểu mẫu ngày + giờ. Trùng giờ không bị chặn, chỉ báo đã có mấy người (phòng mạch không chia khung giờ). */
function SlotForm({ token, today, initial, except, submitLabel, onSubmit, onClose }: {
  token: string;
  today: string;
  initial: AppointmentSlot;
  except?: string;
  submitLabel: string;
  onSubmit: (slot: AppointmentSlot) => Promise<void>;
  onClose?: () => void;
}) {
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const [count, setCount] = useState<number>();
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    setCount(undefined);
    // Không đếm được (mất mạng chớp nhoáng, ngày đang gõ dở) thì bỏ dòng báo, không chặn đặt lịch.
    if (day >= today && time) api.sameTime(token, { day, time }, except).then((r) => live && setCount(r.count), () => undefined);
    return () => {
      live = false;
    };
  }, [token, today, day, time, except]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    await onSubmit({ day, time }).finally(() => setBusy(false));
  };

  return (
    <form className="appt-form" onSubmit={submit} aria-label={submitLabel} data-testid="appt-form">
      <div className="row">
        <label>Ngày hẹn <input type="date" required min={today} value={day} onChange={(e) => setDay(e.target.value)} data-testid="appt-day" /></label>
        <label>Giờ hẹn <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} data-testid="appt-time" /></label>
      </div>
      {!!count && <p className="muted small" role="status" data-testid="appt-same-time">Đã có {count} người hẹn cùng giờ này (vẫn đặt được).</p>}
      <div className="actions">
        <button className="secondary" disabled={busy || !day || !time} data-testid="appt-submit">{submitLabel}</button>
        {onClose && <button type="button" className="ghost" onClick={onClose}>Thôi</button>}
      </div>
    </form>
  );
}

/** Danh sách lịch kèm đổi, hủy, đánh dấu đã nhắc. Dùng ở màn "Lịch hẹn" và trong hồ sơ bệnh nhân. */
function AppointmentList({ token, today, items, showDay, onChanged }: { token: string; today: string; items: AppointmentView[]; showDay?: boolean; onChanged: () => void }) {
  const { online } = useOffline();
  const [busy, setBusy] = useState<string>();
  const [error, setError] = useState<string>();
  const [moving, setMoving] = useState<string>();
  const [cancelling, setCancelling] = useState<AppointmentView>();

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setError(undefined);
    try {
      await fn();
      setMoving(undefined);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(undefined);
      onChanged(); // cả khi lỗi: 409 nghĩa là danh sách đang xem đã cũ
    }
  };

  return (
    <>
      {cancelling && (
        <div className="dialog-backdrop">
          <section className="card dialog" role="alertdialog" aria-labelledby="cancel-appt-title" data-testid="cancel-appt-dialog">
            <h2 id="cancel-appt-title">Hủy lịch hẹn?</h2>
            <p>Hủy lịch hẹn của {cancelling.patientName} lúc {cancelling.time} ngày {formatDate(cancelling.day)}?</p>
            <div className="actions">
              <button type="button" className="secondary" autoFocus onClick={() => setCancelling(undefined)}>Giữ lại</button>
              <button type="button" className="ghost" onClick={() => { const { id } = cancelling; setCancelling(undefined); void act(id, () => api.cancelAppointment(token, id)); }} data-testid="cancel-appt-confirm">Hủy lịch hẹn</button>
            </div>
          </section>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      <ul className="queue-list">
        {items.map((a) => {
          const same = showDay ? 0 : items.filter((b) => b.time === a.time).length;
          const off = busy === a.id || !online;
          return (
            <li key={a.id} className="queue-row appt-row" data-testid="appt-row" data-visit={a.visit ?? ''}>
              <span className="queue-number" aria-label={`Hẹn lúc ${a.time}`}>{a.time}</span>
              <div className="queue-who">
                <strong>{showDay ? formatDate(a.day) : a.patientName}</strong>
                {!showDay && (a.phone ? <small><a href={`tel:${a.phone}`}>Gọi {a.phone}</a> · <a href={`sms:${a.phone}`}>Nhắn tin</a></small> : <small>Chưa có số điện thoại</small>)}
              </div>
              <div className="queue-state">
                {a.visit && <span className="badge ok" data-testid="appt-visit">{a.visit === 'arrived' ? 'Đã tới' : 'Đã cấp số từ xa'}</span>}
                {a.remindedAt && <span className="badge muted" data-testid="appt-reminded">Đã nhắc</span>}
                {a.remindedAt && <small>{vnClock(Date.parse(a.remindedAt))} {formatDate(vnDay(new Date(a.remindedAt)))}</small>}
                {same > 1 && <small data-testid="appt-same">{same} người cùng giờ</small>}
              </div>
              {!a.visit && (
                <div className="queue-actions">
                  <button type="button" className="secondary" disabled={off} onClick={() => void act(a.id, () => api.remindedAppointment(token, a.id, !a.remindedAt))} data-testid="appt-remind">{a.remindedAt ? 'Bỏ dấu đã nhắc' : 'Đánh dấu đã nhắc'}</button>
                  <button type="button" className="secondary" disabled={off} onClick={() => setMoving(moving === a.id ? undefined : a.id)} aria-expanded={moving === a.id} data-testid="appt-move">Đổi</button>
                  <button type="button" className="ghost" disabled={off} onClick={() => setCancelling(a)} data-testid="appt-cancel">Hủy</button>
                </div>
              )}
              {moving === a.id && !a.visit && (
                <div className="appt-move">
                  <SlotForm token={token} today={today} initial={a} except={a.id} submitLabel="Lưu lịch mới" onSubmit={(slot) => act(a.id, () => api.moveAppointment(token, a.id, slot))} onClose={() => setMoving(undefined)} />
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </>
  );
}

/** Màn "Lịch hẹn": ai đến hẹn hôm nay, ngày mai hay một ngày chọn, để gọi hoặc nhắn TAY. Hệ thống không tự gửi gì. */
export function Appointments({ token }: { token: string }) {
  const { online } = useOffline();
  const [today, setToday] = useState<string>();
  const [picked, setPicked] = useState<string>();
  // Ngày "hôm nay" là của máy chủ (giờ Việt Nam). Ngày của máy chỉ để hỏi lần đầu; máy đặt sai giờ thì lần hỏi sau tự đúng.
  const [guess] = useState(() => new Date(Date.now() + 7 * 3_600_000).toISOString().slice(0, 10));
  const day = picked ?? today ?? guess;
  const { data, error, reload } = usePoll(
    async (signal) => {
      if (!online) return undefined;
      const r = await api.appointments(token, day, signal);
      setToday(r.today);
      return r;
    },
    15_000,
    [token, day, online]
  );
  const base = today ?? guess;
  const quick = [{ label: 'Hôm nay', value: base, id: 'today' }, { label: 'Ngày mai', value: addDays(base, 1), id: 'tomorrow' }];
  const items = data?.day === day ? data.items : undefined; // không hiện danh sách của ngày cũ dưới tên ngày mới

  return (
    <main className="page">
      <div className="page-head">
        <h1>Lịch hẹn <small>· {formatDate(day)}</small></h1>
        <button className="secondary" onClick={reload}>Làm mới</button>
      </div>
      <div className="actions appt-days">
        {quick.map((q) => <button key={q.id} className={day === q.value ? 'primary' : 'secondary'} aria-pressed={day === q.value} onClick={() => setPicked(q.id === 'today' ? undefined : q.value)} data-testid={`appt-${q.id}`}>{q.label}</button>)}
        <label className="inline">Ngày khác <input type="date" value={day} onChange={(e) => e.target.value && setPicked(e.target.value)} data-testid="appt-pick-day" /></label>
      </div>
      <p className="muted small">Gọi hoặc nhắn tay rồi bấm "Đánh dấu đã nhắc". Hệ thống không tự gửi tin. Đặt lịch mới: mở hồ sơ bệnh nhân ở "Tiếp đón".</p>
      {!online && <p className="offline-note" data-testid="needs-network">{NEED_NETWORK}: lịch hẹn nằm trên máy chủ.</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {online && !items && !error && <p className="muted">Đang tải…</p>}
      {items?.length === 0 && <p className="muted" data-testid="appt-empty">Không có ai hẹn ngày này.</p>}
      {items && items.length > 0 && <div data-testid="appt-list"><AppointmentList token={token} today={base} items={items} onChanged={reload} /></div>}
    </main>
  );
}

/** Lịch hẹn của một bệnh nhân: xem, đổi, hủy, đặt mới. Ngày điền sẵn theo "tái khám sau N ngày" của đơn mới nhất. Cần mạng. */
export function PatientAppointments({ token, patientId }: { token: string; patientId: string }) {
  const [data, setData] = useState<PatientData & { today: string }>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [open, setOpen] = useState(false);
  // Một UUID cho mỗi lần đặt: bấm đúp hay gửi lại sau lỗi mạng không tạo hai lịch.
  const uuid = useRef(crypto.randomUUID());

  const load = useCallback(() => {
    api.patientAppointments(token, patientId).then(setData, (e: Error) => setError(e.message));
  }, [token, patientId]);
  useEffect(load, [load]);

  const create = async (slot: AppointmentSlot) => {
    setError(undefined);
    try {
      await api.createAppointment(token, { ...slot, clientUuid: uuid.current, patientId });
      uuid.current = crypto.randomUUID();
      setOpen(false);
      setNotice(`Đã đặt lịch hẹn ${slot.time} ngày ${formatDate(slot.day)}.`);
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <section className="checkin" aria-label="Lịch hẹn" data-testid="patient-appointments">
      <h3>Lịch hẹn</h3>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status" data-testid="appt-notice">{notice}</p>}
      {data && data.upcoming.length > 0 && <AppointmentList token={token} today={data.today} items={data.upcoming} showDay onChanged={load} />}
      {data?.suggestedDay && <p className="small" data-testid="appt-suggested">Đơn gần nhất dặn tái khám ngày <b>{formatDate(data.suggestedDay)}</b>.</p>}
      {data && (open || data.suggestedDay
        ? <SlotForm key={data.suggestedDay ?? ''} token={token} today={data.today} initial={{ day: data.suggestedDay ?? '', time: '' }} submitLabel="Đặt lịch hẹn" onSubmit={create} {...(data.suggestedDay ? {} : { onClose: () => setOpen(false) })} />
        : <button type="button" className="secondary" onClick={() => setOpen(true)} data-testid="appt-new">Đặt lịch hẹn</button>)}
    </section>
  );
}
