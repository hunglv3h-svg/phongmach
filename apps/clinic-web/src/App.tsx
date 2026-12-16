import { useCallback, useEffect, useRef, useState } from 'react';
import { api, loadAuth, saveAuth, setUnauthorizedHandler, type AuthState } from './api';
import { DemoBanner } from './components/DemoBanner';
import { Login } from './components/Login';
import { Shell } from './components/Shell';
import { OfflineProvider } from './local/OfflineProvider';
import { purgeLegacySessionDrafts } from './local/store';
import { useLocalStore } from './local/useLocalStore';

export function App() {
  const [auth, setAuth] = useState<AuthState | undefined>(() => loadAuth());
  const [mode, setMode] = useState<'demo' | 'real'>();
  const [notice, setNotice] = useState<string>();
  // Phiên vừa hết hạn (401) của ai: màn hình đăng nhập báo "Phiên đã hết hạn: đăng nhập lại để đồng bộ N mục" (OFF-6).
  const [expired, setExpired] = useState<{ tenant: string; userId: string }>();
  const authRef = useRef(auth);
  authRef.current = auth;
  // Token đang bị thu hồi vì người dùng chủ động đăng xuất: 401 của nó là hệ quả của lần đăng xuất, không phải hết phiên.
  const revoking = useRef<string | undefined>(undefined);
  const store = useLocalStore(auth ? { tenant: auth.tenant.slug, userId: auth.user.id } : undefined);

  const update = useCallback((next: AuthState | undefined) => {
    saveAuth(next);
    setAuth(next);
  }, []);

  useEffect(() => purgeLegacySessionDrafts(), []);

  // Phát hiện chế độ BFF (demo/real) để dải nhãn nói đúng về xác thực. demoUsers() 200 ⇒ demo; 404 ⇒ real.
  useEffect(() => {
    api.demoUsers().then(
      () => setMode('demo'),
      () => setMode('real')
    );
  }, []);

  // Hết phiên (401): chỉ về màn hình đăng nhập, KHÔNG xóa dữ liệu trên máy (đăng nhập lại đúng người thì dùng tiếp).
  useEffect(() => {
    setUnauthorizedHandler((token) => {
      const a = authRef.current;
      // 401 của một phiên cũ (yêu cầu còn bay lúc đăng xuất) không đăng xuất phiên mới. 401 trong lúc đang đăng xuất chủ động
      // (một lượt gửi còn chạy sau khi máy chủ đã thu hồi token) không báo "Phiên đã hết hạn": `logout` tự kết thúc phiên.
      if (a?.token !== token || revoking.current === token) return;
      if (a) setExpired({ tenant: a.tenant.slug, userId: a.user.id });
      update(undefined);
    });
    return () => setUnauthorizedHandler(undefined);
  }, [update]);

  const login = useCallback(
    (next: AuthState) => {
      setExpired(undefined);
      update(next);
    },
    [update]
  );

  // Đăng xuất: xóa dữ liệu trên máy của người này (bản nháp có dữ liệu lâm sàng) cùng khóa của nó.
  // Còn mục chưa đồng bộ thì người dùng đã chọn "giữ dữ liệu đã mã hóa trên máy" (OFF-6): không xóa; `useLocalStore` đóng kho
  // khi phiên kết thúc, sau lượt đồng bộ đang chạy (OFF-8, rủi ro còn lại 3).
  const logout = async (keep: boolean) => {
    setNotice(undefined);
    setExpired(undefined);
    // Thu hồi phiên ở máy chủ (mode real thu hồi thật; mode demo chỉ trả ok, không thu hồi). Lỗi hay quá hạn thì vẫn đăng xuất trên máy.
    const token = authRef.current?.token;
    revoking.current = token;
    if (token) await api.logout(token).catch(() => undefined);
    if (!keep) {
      try {
        await store?.destroy();
      } catch {
        setNotice('Không xóa được dữ liệu đã mã hóa trên máy khi đăng xuất. Đóng các tab khác của ứng dụng, đăng nhập rồi đăng xuất lại.');
      }
    }
    update(undefined);
  };

  return (
    <>
      <DemoBanner {...(mode ? { mode } : {})} />
      {auth ? (
        store ? (
          <OfflineProvider auth={auth} store={store}>
            <Shell auth={auth} store={store} {...(mode ? { mode } : {})} onLogout={(keep) => void logout(keep)} />
          </OfflineProvider>
        ) : (
          <main className="page"><p className="muted">Đang mở dữ liệu trên máy…</p></main>
        )
      ) : (
        <Login onLogin={login} {...(notice ? { notice } : {})} {...(expired ? { expired } : {})} />
      )}
    </>
  );
}
