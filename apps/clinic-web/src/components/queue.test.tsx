// @vitest-environment jsdom
// Q-ROW: dòng của cùng một lượt khám phải giữ nguyên phần tử DOM qua các lần thăm dò và khi hàng đợi đồng bộ đổi. Trước bản sửa,
// mục cấp số trên máy mang id tạm và dòng khóa theo id: máy chủ nhận thì id đổi sang id máy chủ, React tháo dòng và dựng dòng mới
// đúng lúc người dùng bấm "Gọi vào khám" (đo được ở e2e:cycles, .agents/tasks/q-row-2026-12-17).
// Bài dựng Queue thật với `mergeQueue` thật; chỉ thay OfflineProvider bằng một máy khách giả.
import type { QueueItem } from '@phongmach/clinical';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AuthState } from '../api';
import { mergeQueue } from '../local/cache';
import type { AnyOp, Payloads } from '../local/ops';
import type { OpMeta, OpStatus } from '../local/store';
import { Queue } from './Queue';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ME = { id: 'doc', name: 'BS. Hà' };
const UUID = '3f2b8c1e-5a47-4d09-9e6b-0c1d2e3f4a5b';
const state: { server: QueueItem[]; ops: AnyOp[]; ids: Map<string, string>; version: number } = { server: [], ops: [], ids: new Map(), version: 1 };
const client = {
  refreshQueue: async () => ({ day: '2026-10-20', items: state.server }),
  snapshot: async () => undefined,
  localQueue: async (items: QueueItem[]) => mergeQueue(items, state.ops, state.ids, ME),
  openVisit: async () => undefined,
};
vi.mock('../local/OfflineProvider', () => ({ useOffline: () => ({ client, online: true, sync: { version: state.version } }) }));

const auth = { token: 't', user: { id: 'doc', name: 'BS. Hà', role: 'doctor' } } as unknown as AuthState;
const item = (over: Partial<QueueItem>): QueueItem => ({ id: 'v1', number: 1, code: 'c', status: 'waiting', priority: 'normal', specialty: 'noi', patientId: 'p1', patientName: 'Nguyễn Văn An', arrivedAt: '2026-10-20T02:00:00Z', ...over });
const checkinOp = (status: OpStatus, result?: unknown): AnyOp => {
  const meta: OpMeta = { seq: 1, kind: 'checkin', status, deps: [], day: '2026-10-20', createdAt: Date.parse('2026-10-20T03:00:00Z'), attempts: 0, nextAt: 0 };
  const payload = { visitTmpId: 'tmp-v3', body: { clientUuid: UUID.toUpperCase(), patientId: 'tmp-p', specialty: 'noi', priority: 'normal', arrivedAt: '2026-10-20T03:00:00.000Z', proposedNumber: 3 }, display: { patientName: 'Trần Thị Bình' } } satisfies Payloads['checkin'];
  return { id: 'op1', meta, body: { payload, ...(result ? { result } : {}) }, updatedAt: 0 } as AnyOp;
};

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
const render = async () => {
  await act(async () => root.render(<Queue auth={auth} onOpenVisit={() => undefined} />));
  // Chờ thăm dò và hiệu ứng gộp (bất đồng bộ) xong.
  for (let i = 0; i < 5; i++) await act(async () => await new Promise((r) => setTimeout(r, 0)));
};
/** Thăm dò lại (nút "Làm mới") và đổi phiên bản hàng đợi đồng bộ, như khi bộ máy gửi xong một mục. */
const refresh = async () => {
  state.version++;
  await act(async () => (host.querySelector('.page-head button') as HTMLButtonElement).click());
  await render();
};
const row = (name: string) => [...host.querySelectorAll('[data-testid="queue-row"]')].find((li) => li.textContent?.includes(name))!;

beforeEach(async () => {
  Object.assign(state, { server: [], ops: [], ids: new Map(), version: 1 });
  host = document.createElement('div');
  root = createRoot(host);
});
afterEach(() => act(() => root.unmount()));

it('thăm dò trả dữ liệu y hệt: không dòng nào dựng lại', async () => {
  state.server = [item({ id: 'v1', clientUuid: 'a' }), item({ id: 'v2', number: 2, patientName: 'Lê Văn C' })];
  await render();
  const [a, c] = [row('Nguyễn Văn An'), row('Lê Văn C')];
  await refresh();
  await refresh();
  expect(row('Nguyễn Văn An')).toBe(a);
  expect(row('Lê Văn C')).toBe(c);
});

it('một lượt đổi: chỉ dòng đó đổi, dòng kia giữ nguyên phần tử', async () => {
  state.server = [item({ id: 'v1', clientUuid: 'a' }), item({ id: 'v2', number: 2, patientName: 'Lê Văn C', clientUuid: 'c' })];
  await render();
  const [a, c] = [row('Nguyễn Văn An'), row('Lê Văn C')];
  state.server = [item({ id: 'v1', clientUuid: 'a', status: 'in-exam', doctorUserId: 'doc', doctorName: 'BS. Hà' }), item({ id: 'v2', number: 2, patientName: 'Lê Văn C', clientUuid: 'c' })];
  await refresh();
  expect(row('Nguyễn Văn An').getAttribute('data-status')).toBe('in-exam');
  expect(row('Lê Văn C')).toBe(c);
  expect(row('Lê Văn C')).not.toBe(a);
});

it('mục cấp số trên máy được máy chủ nhận (id tạm → id máy chủ, có clientUuid): vẫn là cùng phần tử DOM', async () => {
  state.ops = [checkinOp('pending')];
  await render();
  const before = row('Trần Thị Bình');
  expect(before.getAttribute('data-tentative')).toBe('true');
  const server = item({ id: 'srv-v3', number: 3, patientName: 'Trần Thị Bình', clientUuid: UUID });
  state.server = [server];
  state.ops = [checkinOp('done', { item: server, created: true })];
  state.ids = new Map([['tmp-v3', 'srv-v3']]);
  await refresh();
  const after = row('Trần Thị Bình');
  expect(after.getAttribute('data-tentative')).toBe('false');
  expect(host.querySelectorAll('[data-testid="queue-row"]')).toHaveLength(1);
  expect(after).toBe(before);
});

it('mục cấp số mất phản hồi: máy chủ đã có lượt khám, mục trên máy chưa xong (khớp theo clientUuid): vẫn cùng phần tử', async () => {
  state.ops = [checkinOp('retry')];
  await render();
  const before = row('Trần Thị Bình');
  state.server = [item({ id: 'srv-v3', number: 3, patientName: 'Trần Thị Bình', clientUuid: UUID })];
  await refresh();
  expect(host.querySelectorAll('[data-testid="queue-row"]')).toHaveLength(1);
  expect(row('Trần Thị Bình')).toBe(before);
});
