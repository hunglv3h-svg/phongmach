// @vitest-environment jsdom
// OFF-8, rủi ro còn lại 3: 401 đúng lúc "Ký & In" mà kho trên máy bị đóng TRƯỚC khi bộ máy kịp chuyển mục sang dạng ngoại tuyến.
// Ở ứng dụng thật: phản hồi 401 gọi `setUnauthorizedHandler` → App đăng xuất (auth = undefined) → `useLocalStore` dọn dẹp và đóng
// kho, trong lúc bộ máy còn giữ khóa và đang chuyển mục. Bài này đi đúng đường đó (hook thật, kho mã hóa thật, phản hồi 401 thật
// qua `api.ts`), và cho việc đóng kho xảy ra NGAY khi phản hồi 401 về — trường hợp xấu nhất của cuộc đua (đo được trên máy chủ dev
// Vite: kho đóng khoảng 4 ms sau phản hồi 401, giữa lúc dựng bản ngoại tuyến và lúc ghi nó).
import 'fake-indexeddb/auto';
import Dexie from 'dexie';
import { act, useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setUnauthorizedHandler, type CompleteRequest } from '../api';
import { FakeBff, FakeClock } from './fakeBff';
import { newTmpId, type NewOp, type Payloads } from './ops';
import { openEncryptedStore, type DraftStore, type Owner } from './store';
import { SyncEngine, type Promote } from './sync';
import { useLocalStore } from './useLocalStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const owner: Owner = { tenant: 'noi', userId: 'doc' };
let bff: FakeBff;
let root: ReturnType<typeof createRoot>;

beforeEach(() => {
  bff = new FakeBff();
  vi.stubGlobal('fetch', bff.fetch);
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  setUnauthorizedHandler(undefined);
  act(() => root.unmount());
  for (const name of await Dexie.getDatabaseNames()) await Dexie.delete(name);
  vi.unstubAllGlobals();
});

function Harness({ who, onStore }: { who: Owner | undefined; onStore: (s: DraftStore | undefined) => void }) {
  const store = useLocalStore(who);
  useEffect(() => {
    onStore(store);
  }, [store, onStore]);
  return null;
}

it('401 đúng lúc ký làm giao diện đóng kho TRƯỚC khi chuyển xong: kho chờ bộ máy xong lượt đang chạy, vẫn trả offline để in từ máy', async () => {
  let store: DraftStore | undefined;
  const onStore = (s: DraftStore | undefined) => (store = s);
  act(() => root.render(<Harness who={owner} onStore={onStore} />));
  // Kho mở bất đồng bộ (WebCrypto + IndexedDB): chờ trong act để cập nhật trạng thái của hook được React xử lý đúng cách.
  while (!store) await act(() => new Promise((r) => setTimeout(r, 10)));
  const s = store!;

  const engine = new SyncEngine({ store: s, owner, session: () => ({ token: 'tok-doc', ...owner }), clock: new FakeClock(), isOnline: () => true });
  const body: CompleteRequest = { clientUuid: crypto.randomUUID(), exam: { symptoms: 'Đau họng', vitals: {} }, diagnoses: ['J02.9'], prescription: { lines: [{ drug: 'X' }], acknowledgements: [] } };
  const visitId = `srv-${crypto.randomUUID()}`;
  const op: NewOp = { id: body.clientUuid, kind: 'complete', payload: { visitId, body } };
  const rxTmpId = newTmpId();
  const promote: Promote = async (p) => {
    // Như `offlinePart` của `OfflineClient.complete`: đọc kho trước khi có bản ngoại tuyến để ghi.
    await s.ids();
    const c = p as Payloads['complete'];
    return { payload: { ...c, rxTmpId, body: { ...c.body, clientTimes: { openedAt: '2026-10-20T03:01:00.000Z', signedAt: '2026-10-20T03:02:00.000Z' } } } };
  };
  bff.patients.set('p', { id: 'p', fullName: 'A' });
  bff.visits.set(visitId, { item: { id: visitId, number: 1, code: 'c', status: 'in-exam', priority: 'normal', specialty: 'noi', patientId: 'p', patientName: 'A', arrivedAt: 'x', doctorUserId: 'doc' } as never, clientUuid: 'cu' });
  bff.fault(/complete$/, { status: 401, body: { error: 'unauthenticated' } });
  await engine.enqueue([op]);

  // Như App: 401 → về màn hình đăng nhập ngay (auth = undefined) → `useLocalStore` dọn dẹp kho của người vừa hết phiên.
  setUnauthorizedHandler(() => act(() => root.render(<Harness who={undefined} onStore={onStore} />)));
  const out = await engine.submit(op.id, promote);
  expect(out).toEqual({ kind: 'offline' });
  engine.stop();

  // Kho vẫn phải được đóng (không để khóa mã hóa nằm lại sau khi hết phiên)...
  await vi.waitFor(() => expect(s.ids()).rejects.toThrow());
  // ...và mở lại kho của chính người đó (như khi đăng nhập lại): bản đã chuyển còn nguyên để gửi lại và in lại.
  const reopened = await openEncryptedStore(owner);
  const saved = (await new SyncEngine({ store: reopened, owner, session: () => undefined }).ops()).find((o) => o.id === op.id)!;
  expect(saved.meta.status).toBe('pending');
  expect((saved.body.payload as { rxTmpId?: string }).rxTmpId).toBe(rxTmpId);
  reopened.close();
});
