import { clock } from '../format';
import { useState } from 'react';
import { api, type AuthState } from '../api';
import { usePoll } from '../hooks';
import { NEED_NETWORK } from '../local/client';
import { useOffline } from '../local/OfflineProvider';

const Value = ({ seconds, target }: { seconds?: number; target: number }) =>
  seconds === undefined ? <span className="muted">—</span> : <span className={seconds <= target ? 'badge ok' : 'badge bad'}>{clock(seconds)} <small>({seconds} giây)</small></span>;

/** `simulated`: số đang xem tính từ dữ liệu demo mô phỏng (xem metricsSource.ts); chỉ khi đó mới hiện nhãn M0-1 chưa đo. */
export function Metrics({ auth, simulated }: { auth: AuthState; simulated: boolean }) {
  const [days, setDays] = useState(14);
  const { client, online } = useOffline();
  // Qua `client.call`: lời gọi thành công gỡ cờ mất mạng (và lời gọi lỗi mạng cũng được tính), nên màn này không tự mâu thuẫn
  // ("Mất mạng" cạnh bảng số vừa tải) và cũng trở thành một nguồn thoát khỏi "Mất mạng".
  const m = usePoll(() => client.call(() => api.metrics(auth.token, days)), 10_000, [auth.token, days]);
  const data = m.data;
  return (
    <main className="page">
      <div className="page-head">
        <h1>Thời gian một lượt khám</h1>
        <label className="inline">
          Khoảng thời gian
          <select value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label="Khoảng thời gian">
            <option value={1}>Hôm nay</option>
            <option value={7}>7 ngày</option>
            <option value={14}>14 ngày</option>
            <option value={30}>30 ngày</option>
          </select>
        </label>
      </div>
      <p className="muted">Từ lúc bác sĩ mở hồ sơ đến lúc ký và in đơn, do máy chủ đo. Lượt mở hoặc ký lúc mất mạng được đo bằng đồng hồ của máy khám (máy chủ kiểm tra hợp lý khi đồng bộ) và đếm riêng ở cột "Đo ở máy khám". Mục tiêu: trung vị ≤ 60 giây, p90 ≤ 120 giây (TL34 B.5).{auth.user.role === 'doctor' ? ' Bạn chỉ thấy số của chính mình.' : ''}</p>
      {simulated && <p className="muted" data-testid="metrics-demo-note">Các con số trên trang này tính từ <b>dữ liệu demo mô phỏng</b>, không phải số đo M0-1 với bác sĩ thật. Mốc nghiệm thu M0-1 (3 bác sĩ thật, mỗi người ≥10 lượt) chưa đo.</p>}
      {!online && <p className="offline-note" data-testid="needs-network">{NEED_NETWORK}: số đo do máy chủ tính.</p>}
      {m.error && online && <p className="error" role="alert">{m.error}</p>}
      {data && (
        <>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Bảng dữ liệu, cuộn ngang bằng phím mũi tên">
            <table data-testid="metrics-table">
              <thead><tr><th>Bác sĩ</th><th>Số lượt</th><th>Trung vị (p50)</th><th>p90</th><th>Phiên bị loại</th><th>Đo ở máy khám</th><th>Giờ không hợp lý</th></tr></thead>
              <tbody>
                {data.doctors.map((d) => (
                  <tr key={d.name} data-testid="metrics-row">
                    <td>{d.name}</td><td>{d.visits}</td>
                    <td><Value seconds={d.p50Seconds} target={data.targetP50Seconds} /></td>
                    <td><Value seconds={d.p90Seconds} target={data.targetP90Seconds} /></td>
                    <td>{d.excluded}</td>
                    <td>{d.clientMeasured}</td>
                    <td>{d.invalidClock}</td>
                  </tr>
                ))}
                <tr className="total" data-testid="metrics-total">
                  <td><b>Toàn phòng khám</b></td><td>{data.all.visits}</td>
                  <td><Value seconds={data.all.p50Seconds} target={data.targetP50Seconds} /></td>
                  <td><Value seconds={data.all.p90Seconds} target={data.targetP90Seconds} /></td>
                  <td>{data.all.excluded}</td>
                  <td>{data.all.clientMeasured}</td>
                  <td>{data.all.invalidClock}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {data.all.visits === 0 && <p className="muted">Chưa có lượt khám nào trong khoảng này.</p>}
          <p className="muted small">Phiên dài hơn {Math.round(data.excludedLongerThanSeconds / 60)} phút (thường là bỏ dở) không tính vào phân vị nhưng được đếm ở cột "Phiên bị loại". Lượt làm lúc mất mạng có giờ máy khám không hợp lý (âm, ở tương lai, dài hơn khoảng máy chủ thấy) vẫn được lưu nhưng không tính, đếm ở cột "Giờ không hợp lý".{data.truncated ? ' Số liệu bị cắt vì quá nhiều lượt: hãy chọn khoảng ngắn hơn.' : ''}</p>
        </>
      )}
    </main>
  );
}
