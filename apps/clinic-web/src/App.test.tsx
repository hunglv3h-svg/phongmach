// @vitest-environment jsdom
// Bộ xử lý 401 của App (`setUnauthorizedHandler`): khi nào một phản hồi 401 được coi là "Phiên đã hết hạn" (OFF-6).
// Render App thật với fetch giả; chỉ thay kho trên máy, bộ máy đồng bộ và màn hình chính bằng bản rỗng để 401 đi đúng đường
// `api.ts` → bộ xử lý của App, như khi bộ máy đồng bộ hay màn hàng chờ nhận 401.
import 'fake-indexeddb/auto';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LOGOUT_TIMEOUT_MS, api, saveAuth, type AuthState } from './api';
import { App } from './App';

const store = vi.hoisted(() => ({ destroy: vi.fn(async () => undefined) }));
const shell = vi.hoisted(() => ({ onLogout: undefined as ((keep: boolean) => void) | undefined }));
vi.mock('./local/useLocalStore', () => ({ useLocalStore: (owner: unknown) => (owner ? store : undefined) }));
vi.mock('./local/OfflineProvider', () => ({ OfflineProvider: ({ children }: { children: ReactNode }) => children }));
vi.mock('./components/Shell', () => ({
  Shell: (p: { auth: AuthState; onLogout: (keep: boolean) => void }) => {
    shell.onLogout = p.onLogout;
    return <p data-testid="shell">{p.auth.token}</p>;
  },
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const auth: AuthState = { token: 'tok-a', user: { id: 'doc', name: 'Bác sĩ A', role: 'doctor' }, tenant: { slug: 'noi', name: 'Phòng khám Nội' } };
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

let el: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
/** Lời gọi thu hồi phiên đang chờ máy chủ trả lời: bài kiểm tự quyết lúc nó xong. */
let finishLogout: (() => void) | undefined;

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === '/api/session/logout') {
        return new Promise<Response>((resolve, reject) => {
          finishLogout = () => resolve(json(200, { ok: true }));
          init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
        });
      }
      if (url.startsWith('/api/audit')) return json(401, { error: 'unauthenticated' });
      return json(404, { error: 'not-found' });
    })
  );
  saveAuth(auth);
  el = document.createElement('div');
  root = createRoot(el);
});

afterEach(() => {
  act(() => root.unmount());
  saveAuth(undefined);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  store.destroy.mockClear();
  shell.onLogout = finishLogout = undefined;
});

const has = (id: string) => el.querySelector(`[data-testid="${id}"]`) !== null;
/** Một yêu cầu mang `token` nhận 401 (như lượt gửi của bộ máy đồng bộ). */
const unauthorized = (token: string) => act(() => api.audit(token).then(() => undefined, () => undefined));

it('bỏ qua 401 mang token của phiên cũ; 401 mang token hiện tại thì báo hết phiên', async () => {
  await act(async () => root.render(<App />));
  expect(has('shell')).toBe(true);

  await unauthorized('tok-cu');
  expect(has('shell')).toBe(true);
  expect(has('session-expired')).toBe(false);

  // Đối chứng: cùng đường đi nhưng token khớp thì về màn hình đăng nhập và báo hết phiên.
  await unauthorized('tok-a');
  expect(has('shell')).toBe(false);
  expect(has('session-expired')).toBe(true);
});

it.each([false, true])('đăng xuất chủ động (giữ dữ liệu: %s): 401 của token đang thu hồi không báo "Phiên đã hết hạn"', async (keep) => {
  await act(async () => root.render(<App />));
  await act(async () => shell.onLogout!(keep));
  expect(finishLogout).toBeDefined(); // đang chờ máy chủ thu hồi phiên

  // Khe đăng xuất: máy chủ đã thu hồi token, một lượt gửi còn chạy nhận 401 trước khi App gỡ bộ máy đồng bộ.
  await unauthorized('tok-a');
  await act(async () => finishLogout!());

  expect(has('shell')).toBe(false);
  expect(has('session-expired')).toBe(false);
  expect(store.destroy).toHaveBeenCalledTimes(keep ? 0 : 1);
});

it('máy chủ không trả lời lệnh thu hồi phiên: đăng xuất vẫn xong sau thời hạn, không kẹt ở màn hình chính', async () => {
  vi.useFakeTimers();
  await act(async () => root.render(<App />));
  await act(async () => shell.onLogout!(false));
  // Máy chủ đã thu hồi nhưng phản hồi không về: 401 trong lúc chờ bị bỏ qua, nên chỉ thời hạn của lệnh thu hồi đưa người dùng ra.
  await unauthorized('tok-a');
  expect(has('shell')).toBe(true);
  await act(async () => vi.advanceTimersByTimeAsync(LOGOUT_TIMEOUT_MS));
  expect(has('shell')).toBe(false);
  expect(has('session-expired')).toBe(false);
});
