import { SPECIALTIES, SPECIALTY_LABEL, type QueueItem, type Specialty } from '@phongmach/clinical';
import type { PatientSummary } from '@phongmach/fhir-vn-model';
import { useRef, useState, type FormEvent } from 'react';
import { api } from '../api';
import { formatClock, pad3 } from '../format';
import { ReminderPreview } from './ReminderPreview';
import { ageYears } from './labels';

/**
 * Đăng ký khám từ xa (M0: lễ tân cấp số qua điện thoại trước khi khách tới). Tạo lượt `planned` + priority `appointment`.
 * Sinh `clientUuid` MỘT lần (giữ qua gửi lại). Đây là thao tác cần mạng: khách gọi điện, lễ tân cấp số và báo giờ ước tính.
 */
export function RemoteRegister({ token, patient, online }: { token: string; patient: PatientSummary; online: boolean }) {
  const years = ageYears(patient.birthDate);
  const [specialty, setSpecialty] = useState<Specialty>(years !== undefined && years < 16 ? 'nhi' : 'noi');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [item, setItem] = useState<QueueItem>();
  const [preview, setPreview] = useState(false);
  // Một UUID cho mỗi lần đăng ký: bấm đúp hay gửi lại sau lỗi mạng không cấp hai số.
  const uuid = useRef(crypto.randomUUID());

  const register = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const { item: created } = await api.remoteRegister(token, { clientUuid: uuid.current, patientId: patient.id, specialty, priority: 'appointment', remote: true });
      setItem(created);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const eta = item?.etaAt ? formatClock(item.etaAt) : undefined;

  return (
    <form className="checkin" onSubmit={register} aria-label="Đăng ký khám từ xa" data-testid="remote-register">
      <h3>Đăng ký khám từ xa (giữ chỗ)</h3>
      {error && <p className="error" role="alert">{error}</p>}
      <label>Chuyên khoa
        <select value={specialty} onChange={(e) => setSpecialty(e.target.value as Specialty)} data-testid="remote-specialty">
          {SPECIALTIES.map((s) => <option key={s} value={s}>{SPECIALTY_LABEL[s]}</option>)}
        </select>
      </label>
      {!item && (
        <button className="primary" disabled={busy || !online} title={!online ? 'Đăng ký từ xa cần mạng' : undefined} data-testid="remote-register-submit">
          Đăng ký từ xa
        </button>
      )}
      {item && (
        <div className="notice" role="status" data-testid="remote-registered">
          <p>
            Đã cấp số <b>{pad3(item.number)}</b> cho {patient.fullName}.
            {eta ? <> Giờ khám ước tính: <b>khoảng {eta}</b>{item.etaRough && <span className="badge warn" data-testid="remote-eta-rough"> ước tính thô</span>}.</> : null}
            {!eta && item.etaUnavailable ? <span data-testid="remote-eta-unavailable"> Chưa tính được giờ khám ước tính: xem lại ở màn "Hàng chờ".</span> : null}
          </p>
          <button type="button" className="secondary" onClick={() => setPreview(true)} data-testid="remote-reminder-open">
            Xem trước tin nhắc <span className="badge warn">MÔ PHỎNG</span>
          </button>
        </div>
      )}
      {preview && item && <ReminderPreview token={token} id={item.id} onClose={() => setPreview(false)} />}
    </form>
  );
}
