import { useMemo, useState } from 'react';
import type { AuthState } from '../api';
import type { Opened } from '../local/client';
import { useOffline } from '../local/OfflineProvider';
import type { LocalStore } from '../local/store';
import { syncListActions } from '../local/syncActions';
import { useSyncOverview } from '../local/useSyncOverview';
import { ROLE_LABEL } from '../format';
import { simulatedMetrics } from '../metricsSource';
import { Visit } from '../visit/Visit';
import { Appointments } from './Appointments';
import { AuditLog } from './AuditLog';
import { Display } from './Display';
import { Gateway } from './Gateway';
import { Metrics } from './Metrics';
import { Queue } from './Queue';
import { Reception } from './Reception';
import { Scope } from './Scope';
import { SyncBar } from './SyncBar';
import { SyncNotices, SyncPanel } from './SyncPanel';

type Screen = 'reception' | 'queue' | 'appointments' | 'visit' | 'display' | 'gateway' | 'metrics' | 'audit' | 'scope';

export function Shell({ auth, store, mode, onLogout }: { auth: AuthState; store: LocalStore; mode?: 'demo' | 'real'; onLogout: (keepData: boolean) => void }) {
  const { client } = useOffline();
  const overview = useSyncOverview();
  const [listOpen, setListOpen] = useState(false);
  // Danh sách chỉ được làm ba việc: đồng bộ ngay, xác nhận lại, in lại. Không có việc bỏ mục.
  const actions = useMemo(() => syncListActions(client), [client]);
  const [screen, setScreen] = useState<Screen>('reception');
  const [visit, setVisit] = useState<Opened>();
  const [confirm, setConfirm] = useState<number>();
  const [moreOpen, setMoreOpen] = useState(false);
  const { role } = auth.user;
  const clinical = role !== 'assistant';
  // Nhãn "dữ liệu demo mô phỏng" chỉ hiện khi số đo đúng là từ dữ liệu demo (không ở phòng khám thử M0-1, không ở AUTH_MODE=real).
  const simulated = simulatedMetrics(mode, auth.tenant.slug);

  const tabs: Array<{ id: Screen; label: string; show: boolean; more?: boolean }> = [
    { id: 'reception', label: 'Tiếp đón', show: true },
    { id: 'queue', label: 'Hàng chờ', show: true },
    { id: 'appointments', label: 'Lịch hẹn', show: true },
    { id: 'visit', label: visit ? `Đang khám: ${visit.context.patient.fullName}` : 'Khám bệnh', show: clinical && !!visit },
    { id: 'display', label: 'Màn hình chờ', show: true },
    { id: 'gateway', more: true, label: 'Liên thông', show: true },
    { id: 'metrics', more: true, label: 'Thời gian khám', show: clinical },
    { id: 'audit', more: true, label: 'Nhật ký truy cập', show: role === 'owner' },
    { id: 'scope', more: true, label: 'Phạm vi', show: true },
  ];

  // Còn mục chưa đồng bộ: không xóa dữ liệu khi đăng xuất, hỏi người dùng (OFF-6). Không có nút hủy dữ liệu chưa đồng bộ.
  const logout = async () => {
    const pending = await store.pendingCount().catch(() => 0);
    if (pending > 0) setConfirm(pending);
    else onLogout(false);
  };

  return (
    <div className="shell">
      <header className="topbar">
        <div className="brand">
          <strong>{auth.tenant.name}</strong>
          <small data-testid="whoami">{auth.user.name} · {ROLE_LABEL[role]}</small>
        </div>
        <nav aria-label="Chức năng" className={moreOpen ? 'main-nav more-open' : 'main-nav'}>
          {tabs.filter((t) => t.show).map((t) => (
            <button
              key={t.id}
              className={`${screen === t.id ? 'tab active' : 'tab'}${t.more ? ' tab-more-item' : ''}`}
              aria-current={screen === t.id ? 'page' : undefined}
              onClick={() => { setScreen(t.id); setMoreOpen(false); }}
              data-testid={`tab-${t.id}`}
            >
              <span className={`tab-icon icon-${t.id}`} aria-hidden="true" />
              <span className="tab-label">{t.label}</span>
            </button>
          ))}
          <button className={moreOpen || tabs.some((t) => t.more && t.show && t.id === screen) ? 'tab tab-more-toggle active' : 'tab tab-more-toggle'} aria-expanded={moreOpen} onClick={() => setMoreOpen((o) => !o)} data-testid="tab-more">
            <span className="tab-icon icon-more" aria-hidden="true" />
            <span className="tab-label">Thêm</span>
          </button>
        </nav>
        <SyncBar view={overview.view} open={listOpen} onToggle={() => setListOpen((o) => !o)} onSyncNow={() => void actions.syncNow()} />
        <button className="ghost" onClick={() => void logout()}>Đăng xuất</button>
      </header>
      {confirm !== undefined && (
        <div className="dialog-backdrop">
          <section className="card dialog" role="alertdialog" aria-labelledby="logout-title" data-testid="logout-dialog">
            <h2 id="logout-title">Còn {confirm} mục chưa đồng bộ</h2>
            <p>Các thao tác làm lúc mất mạng chưa lên máy chủ. Chúng nằm trên máy này, đã mã hóa, và chỉ được gửi bằng phiên của chính bạn.</p>
            <div className="actions">
              <button className="primary" onClick={() => { setConfirm(undefined); void client.engine.syncNow(); }} data-testid="logout-wait">Chờ đồng bộ</button>
              <button className="secondary" onClick={() => { setConfirm(undefined); onLogout(true); }} data-testid="logout-keep">Đăng xuất, giữ dữ liệu đã mã hóa trên máy</button>
            </div>
            <p className="muted small">Lần đăng nhập sau của bạn trên máy này sẽ tự gửi tiếp.</p>
          </section>
        </div>
      )}
      {/* Màn hình chờ đặt ở nơi công cộng và chỉ có số thứ tự với chữ cái đầu: không hiện thông báo (có họ tên bệnh nhân) ở đó. Huy hiệu ở thanh trên vẫn còn. */}
      <div className="content">
      {screen !== 'display' && <SyncNotices notices={overview.notices} onDismiss={overview.dismiss} onOpenList={() => setListOpen(true)} />}
      {listOpen && <SyncPanel view={overview.view} rows={overview.rows} actions={actions} onClose={() => setListOpen(false)} />}
      {screen === 'reception' && <Reception token={auth.token} />}
      {screen === 'queue' && <Queue auth={auth} onOpenVisit={(opened) => { setVisit(opened); setScreen('visit'); }} />}
      {screen === 'appointments' && <Appointments token={auth.token} />}
      {screen === 'visit' && visit && <Visit key={visit.context.visit.id} auth={auth} store={store} opened={visit} onDone={() => { setVisit(undefined); setScreen('queue'); }} />}
      {screen === 'display' && <Display token={auth.token} />}
      {screen === 'gateway' && <Gateway auth={auth} />}
      {screen === 'metrics' && clinical && <Metrics auth={auth} simulated={simulated} />}
      {screen === 'audit' && role === 'owner' && <AuditLog token={auth.token} />}
      {screen === 'scope' && <Scope simulatedMetrics={simulated} />}
      </div>
    </div>
  );
}
