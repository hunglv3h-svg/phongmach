# Kế hoạch sửa các phát hiện review PR #34 (OFF-8-R3)

Worktree: `D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix` (nhánh `fix/off-8-r3-review`, gốc `origin/fix/off-8-r3` = `b93e651`).
**Mọi lệnh chạy với `cwd` là đúng đường dẫn tuyệt đối này.** Đường dẫn tương đối chạy từ workspace cha sẽ rơi vào `phongmach` (nhánh khác).
PR #34 có head là `fix/off-8-r3`. Kế hoạch này chỉ commit cục bộ; việc đẩy lên PR #34 là của bước sau.

Nguồn: `.worktrees/off8-r3-verify/.agents/tasks/off-8-r3-verify-2026-12-11/{review.md,review.json,stack.md,full-suite.md}`.

## Đối chiếu phát hiện với mã hiện tại (sau merge #30/#31)

| # | Phát hiện | Vị trí hiện tại | Còn đúng? |
|---|---|---|---|
| 1 | Lượt gửi chạy tiếp sau đăng xuất (MEDIUM) | `apps/clinic-web/src/local/sync.ts`: `runOnce()` chụp `const s = this.session()` ở dòng 449, vòng `for (let progress = true; progress && !stop; )` dòng 484–540, `send(op.meta.kind, payload, s.token)` dòng 498, không kiểm `this.stopped` hay `this.session()` trong vòng. `OfflineProvider.tsx:73` gọi `client.engine.stop()` khi gỡ. `api.ts:132` gọi `onUnauthorized?.()` không kèm token; `App.tsx:37-41` đăng xuất `authRef.current` bất kể 401 thuộc token nào. | Còn đúng. Thêm một chi tiết: sau khi `OfflineProvider` gỡ, `authRef.current` của nó không còn được cập nhật, nên `session()` vẫn trả phiên cũ. Chỉ `this.stopped` phát hiện được đăng xuất; kiểm token chỉ bắt được trường hợp đổi phiên trong cùng một provider. |
| 2 | Thiếu bài cho đăng xuất giữ dữ liệu giữa lượt gửi (LOW) | `useLocalStore.test.tsx` chỉ có một bài, một mục, nhánh 401. `App.tsx:55-69` `logout(keep)` không còn `store.close()`. | Còn đúng. |
| 3 | Kho mở vô thời hạn khi fetch treo (LOW) | `sync.ts:131` `closeAfterSync` chỉ đóng trong callback của khóa. `api.ts:105-135` `request()` không có thời hạn. `store.ts:166` `STALL_MS = 20_000` là thời hạn duy nhất của kho. | Còn đúng. |
| 4 | `void closeAfterSync(...)` không `.catch` (LOW) | `useLocalStore.ts:30`. | Còn đúng. |

Không có phát hiện nào bị bỏ qua.

## Quyết định thiết kế

- **D1 (phát hiện 1).** Kiểm ngay trước `this.emit({ sending: op.id })` trong vòng gửi: `if (this.stopped || !this.sameSession(s)) { stop = true; break; }`. Hàm mới `private sameSession(s: Session): boolean` gọi lại `this.session()` và trả true khi có phiên, cùng `token` với `s`, cùng `tenant`/`userId` với `this.owner`. Sau vòng lặp `settleFocus` vẫn chạy như cũ, nên OFF-8 (chuyển mục đang ký sang dạng ngoại tuyến) không đổi. `schedule()` đã tự bỏ qua khi `stopped`; khi chỉ đổi token, lượt hẹn sau sẽ gửi tiếp bằng token mới. Không emit `paused` ở đây: kiểm đầu lượt của lượt sau đã lo việc đó.
- **D2 (401 lạc của phiên cũ).** Yêu cầu đang bay lúc đăng xuất (nhiều nhất một sau D1) vẫn có thể trả 401. Sửa ở chỗ gọi bộ xử lý: `api.ts` đổi kiểu thành `setUnauthorizedHandler(fn: ((token: string) => void) | undefined)` và gọi `onUnauthorized?.(options.token)`. Bộ xử lý ở `App.tsx` bỏ qua khi `authRef.current?.token !== token`. Lý do: chỉ App biết phiên hiện tại; sửa trong bộ máy đồng bộ không chặn được vì `request()` gọi bộ xử lý trước khi bộ máy thấy lỗi. Không có luồng làm mới token trong `clinic-web` (`api.refresh` không được gọi ở đâu), nên so token không bỏ sót trường hợp hợp lệ.
- **D3 (phát hiện 3): đóng cưỡng bức sau thời hạn trong `closeAfterSync`, KHÔNG đặt thời hạn cho fetch.** Thêm `export const CLOSE_WAIT_MS = STALL_MS` (20 s, import `STALL_MS` từ `./store`) và tham số thứ tư `maxWaitMs = CLOSE_WAIT_MS`. Hàm chạy đua giữa lời xin khóa và một `setTimeout(maxWaitMs)`; bên nào tới trước thì đóng, có cờ `closed` để chỉ gọi `store.close()` một lần, và `clearTimeout` khi lời xin khóa xong (thành công hay lỗi). Lý do không chọn `AbortSignal.timeout` cho lời gọi của bộ máy: `request()` ném lại `AbortError` (không phải `ApiError`), nên `classify` xếp mục vào `error` (cần xử lý, sai N3). Nếu đổi thành `status 0` thì hàng rào ngày A-1 (`dateFenceAllows`) coi mục là "chưa tới máy chủ" trong khi máy chủ có thể đã ghi, mở lại đúng lỗi hai mã đơn mà A-1 chặn. Nó cũng đổi hành vi đồng bộ khi máy chủ chậm. Đóng cưỡng bức chỉ chạm tới kho của người đã đăng xuất. Sau D1 lượt gửi dừng trước mục kế tiếp, nên khóa chỉ bị giữ quá 20 s khi một yêu cầu treo. Khi đó lần ghi sau yêu cầu treo ném `DatabaseClosedError`, `run()` bắt lỗi và không hẹn lại (đã `stopped`). Mục vẫn `pending` trên đĩa và được gửi lại cùng UUID ở lần đăng nhập sau (N1, N2). Chọn 20 s vì đó là thời hạn kho tự coi là treo (`STALL_MS`), không thêm con số mới.
- **D4 (phát hiện 4).** `useLocalStore.ts`: `void closeAfterSync(opened, { tenant, userId }).catch(() => opened.close())`. Giữ `closeAfterSync` ném lỗi khi xin khóa bị từ chối (đã `clearTimeout`), để nơi gọi quyết định đóng.

## Thứ tự

Mục 1 (stack) độc lập với mục 2–6 nhưng phải xong trước mục 7. Mục 2–5 mỗi mục: viết bài, chạy thấy ĐỎ trên mã chưa sửa và lưu log, sửa, chạy thấy XANH, commit. Bài của phát hiện 2 nằm trong mục 2 vì nó chỉ đỏ khi chưa có D1. Mục 4 phải đi trước mục 5: sau D3, `closeAfterSync` bị từ chối vẫn để nơi gọi đóng, nên bài của mục 4 cần `.catch` để xanh.

Lệnh dùng chung (cwd = worktree):
- Một tệp: `pnpm --filter @phongmach/clinic-web exec vitest run src/local/<tệp>`
- Kiểu: `pnpm --filter @phongmach/clinic-web typecheck`
- Log bằng chứng: `.agents/tasks/off-8-r3/review-fix-2026-12-11/<tên>.txt` (theo cách thư mục `.agents/tasks/off-8-r3/` đã làm: `red-*.txt`, `green-*.txt`).
- Chuỗi token giả mới trong bài kiểm thử phải kèm chú thích `// scan-secrets: allow — token giả của kiểm thử` như `sync.test.ts:324`, nếu không `pnpm scan:secrets` của CI đỏ.

# Implementation Plan

- [ ] 1. Dựng stack riêng cho worktree này (Medplum 8303, BFF 8130), kiểm cổng trước.
      Kiểm trước: `Get-NetTCPConnection -State Listen -LocalPort 8303,8130,5390,4390,8111,4174` phải rỗng; `docker ps -a --filter name=phongmach-medplum-e2es1` không có container đang chạy (hiện chỉ còn volume `phongmach-medplum-e2es1_{medplum-data,postgres-data}`). Cổng nào bận thì dừng và báo, không giết tiến trình của phiên khác. Không đụng `phongmach-medplum` (8103), `ttchgis-*`, `runner-*`.
      Chép (không commit, đều gitignored; xác nhận bằng `git check-ignore`) từ `.worktrees/off8-r3-verify`: `infra/medplum/.stack-e2es1/` và `services/bff/.demo-tenants.json` (khớp volume và seed đã có, khỏi seed lại). Chép `logs/start-medplum.ps1`, `start-bff.ps1`, `start-preview.ps1`, `run-dev-e2e.ps1` từ `off8-r3-verify/.agents/tasks/off-8-r3-verify-2026-12-11/logs/` sang `.agents/tasks/off-8-r3/review-fix-2026-12-11/logs/`, sửa `$Root`/`$Logs` thành worktree `off8-r3-fix` và thư mục logs mới. Chạy `start-medplum.ps1` (không `-Seed`) rồi `start-bff.ps1 -Tag bff`.
      Ghi `stack.md` (cổng, PID wrapper, lệnh tắt) trong thư mục kế hoạch, theo mẫu `off8-r3-verify/.../stack.md`.
      Files: `.agents/tasks/off-8-r3/review-fix-2026-12-11/{stack.md,logs/*.ps1}` (mới); bản chép gitignored ở `infra/medplum/.stack-e2es1/`, `services/bff/.demo-tenants.json`.
      Verify: `Invoke-WebRequest http://localhost:8303/healthcheck` → 200; `Invoke-WebRequest http://127.0.0.1:8130/api/health` → 200 `{"ok":true}`; `POST /api/session {"tenant":"noi-tong-quat","userId":"noi-doctor"}` → 200. Gặp 429 từ Medplum (5 lần đăng nhập/phút/IP) thì chờ 60–90 s rồi thử lại, không sửa mã.

- [ ] 2. Phát hiện 1 (bộ máy): bài ĐỎ rồi sửa D1 trong `runOnce`.
      Bài mới trong `apps/clinic-web/src/local/sync.test.ts`, trong `describe('chỉ gửi mục của chính người đang đăng nhập (OFF-6)')`, dùng `engine()`, `offlineChain()`, `statuses()` và `bff.gate`/`bff.inFlight` có sẵn:
      (a) "dừng bộ máy giữa lượt: không gửi mục nào sau mục đang bay". Enqueue `offlineChain().all` (5 mục), `bff.gate = new Promise(r => release = r)`, `const p = e.run()`, `await vi.waitFor(() => expect(bff.inFlight).toBe(1))`, `e.stop()`, `release()`, `await p`. Khẳng định `bff.requests` dài 1, mục `patient` là `done`, bốn mục còn lại `pending`.
      (b) "phiên đổi token giữa lượt: lượt đang chạy không gửi tiếp bằng token cũ". Như (a) nhưng thay `e.stop()` bằng đổi biến `session` sang `{ ...docSession, token: 'tok-doc-2' }` và `bff.tokens.set('tok-doc-2', { userId: 'doc', name: 'BS. Thử' })`. Sau `await p`: `bff.requests` dài 1 với token `tok-doc`. Rồi `await e.syncNow()`: mọi mục `done`, mọi yêu cầu sau yêu cầu đầu mang `tok-doc-2`. <!-- scan-secrets: allow — token giả của kiểm thử -->
      (c) Phát hiện 2, trong `apps/clinic-web/src/local/useLocalStore.test.tsx`: bài mới "Đăng xuất, giữ dữ liệu giữa lúc đang gửi nhiều mục: không gửi thêm mục nào, kho vẫn đóng". Harness `AppLike({ auth, onStore })` dựng đúng cây của `App`: `useLocalStore(owner từ auth)` rồi `auth && store ? <OfflineProvider auth={auth} store={store}>{null}</OfflineProvider> : null`. `auth` là `{ token: 'tok-doc', user: { id: 'doc', name: 'BS. Thử', role: 'doctor' }, tenant: { slug: 'noi', name: 'Nội' } }`. Trước khi render: mở `openEncryptedStore(owner)`, `new SyncEngine({ store, owner, session: () => undefined }).enqueue([3 mục 'patient' độc lập])` (dựng như `patientOp` trong `sync.test.ts`), `close()`. Đặt `bff.gate`, render, `await vi.waitFor(() => expect(posts()).toBe(1))` với `posts = () => bff.requests.filter(r => r.method === 'POST').length` (GET `/api/queue` của `refreshQueue` cũng bị chặn ở gate nên phải lọc). Đăng xuất như `App.logout(true)` ở chế độ demo (không còn `store.close()`): `act(() => root.render(<AppLike auth={undefined} …/>))`. `release()`. Khẳng định: `await vi.waitFor(() => expect(s.ids()).rejects.toThrow())` (kho đóng), sau đó chờ thêm vài vòng `setTimeout(…, 20)` trong `act` rồi `posts()` vẫn là 1. Mở lại kho: mục đầu `done`, hai mục sau `pending`.
      Viết cả (a), (b), (c) TRƯỚC khi sửa. Chạy trên mã chưa sửa, lưu `red-sync-stop-giua-luot.txt` (mong đợi: (a) thấy 5 yêu cầu, (b) thấy yêu cầu mang `tok-doc` sau khi đổi, (c) `posts()` = 3). Sửa `sync.ts` theo D1 (`sameSession` + kiểm trước `emit({ sending })`), cập nhật chú thích đầu tệp nếu cần (OFF-6).
      Files: `apps/clinic-web/src/local/sync.ts`, `apps/clinic-web/src/local/sync.test.ts`, `apps/clinic-web/src/local/useLocalStore.test.tsx`
      Verify: `pnpm --filter @phongmach/clinic-web exec vitest run src/local/sync.test.ts src/local/useLocalStore.test.tsx src/local/client.test.ts src/local/syncList.test.ts` xanh toàn bộ (gồm các bài OFF-8 trong `describe('OFF-8: …')` và bài "401: tạm dừng…"), lưu `green-sync-stop-giua-luot.txt`; `pnpm --filter @phongmach/clinic-web typecheck` mã thoát 0. Commit: `fix(OFF-8-R3): luot gui dung truoc moi muc khi bo may da dung hoac phien doi; bai dang xuat giu du lieu giua luot gui (review #34)`.

- [ ] 3. Phát hiện 1 (401 lạc của phiên cũ): bài ĐỎ rồi sửa D2.
      `apps/clinic-web/src/api.test.ts`: sửa bài "401 khi đã có token thì gọi bộ xử lý đăng xuất" để khẳng định `expect(onUnauthorized).toHaveBeenCalledWith('tok')`. Chạy trên mã chưa sửa, lưu `red-api-401-token.txt` (mong đợi: được gọi không đối số).
      Sửa D2: `apps/clinic-web/src/api.ts` (kiểu handler và lời gọi ở dòng 101 và 132) và `apps/clinic-web/src/App.tsx` (bộ xử lý dòng 37–41 bỏ qua khi `authRef.current?.token !== token`, giữ nguyên phần còn lại; chú thích một dòng: 401 của phiên cũ không đăng xuất phiên mới). `useLocalStore.test.tsx:71` và `sync.test.ts` gọi `setUnauthorizedHandler(() => …)` vẫn hợp kiểu.
      Files: `apps/clinic-web/src/api.ts`, `apps/clinic-web/src/App.tsx`, `apps/clinic-web/src/api.test.ts`
      Verify: `pnpm --filter @phongmach/clinic-web exec vitest run src/api.test.ts src/local/useLocalStore.test.tsx src/local/sync.test.ts` xanh, lưu `green-api-401-token.txt`; `pnpm --filter @phongmach/clinic-web typecheck` mã thoát 0. Commit: `fix(OFF-8-R3): 401 cua phien cu khong dang xuat phien moi (review #34)`.

- [ ] 4. Phát hiện 4: bài ĐỎ rồi sửa D4.
      Bài mới trong `useLocalStore.test.tsx`: "xin khóa đồng bộ bị từ chối khi đóng kho: vẫn đóng, không có lời hứa bị bỏ rơi". Render `Harness who={owner}`, chờ `store`. `Object.defineProperty(navigator, 'locks', { configurable: true, value: { request: () => Promise.reject(new DOMException('gone', 'AbortError')) } })` (jsdom không có `navigator.locks`; `defaultLocks()` đọc lúc gọi `closeAfterSync`). Render `who={undefined}`. Khẳng định `await vi.waitFor(() => expect(s.ids()).rejects.toThrow())`. Dọn `delete (navigator as { locks?: unknown }).locks` trong `finally`. Không tạo `SyncEngine` trong bài này.
      Chạy trên mã chưa sửa, lưu `red-close-after-sync-catch.txt` (mong đợi: `waitFor` hết hạn và vitest báo unhandled rejection). Sửa `useLocalStore.ts:30` theo D4.
      Files: `apps/clinic-web/src/local/useLocalStore.ts`, `apps/clinic-web/src/local/useLocalStore.test.tsx`
      Verify: `pnpm --filter @phongmach/clinic-web exec vitest run src/local/useLocalStore.test.tsx` xanh, không có dòng "Unhandled" trong output; lưu `green-close-after-sync-catch.txt`. Commit: `fix(OFF-8-R3): dong kho khi xin khoa dong bo bi tu choi (review #34)`.

- [ ] 5. Phát hiện 3: bài ĐỎ rồi sửa D3.
      Bài mới trong `sync.test.ts`, `describe('closeAfterSync')`, kho giả `{ close: vi.fn() } as unknown as LocalStore`, `vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })` như `store.test.ts:382`, `vi.useRealTimers()` trong `finally`:
      (a) "khóa bị giữ mãi (fetch treo): vẫn đóng sau STALL_MS". `never: Locks = { request: () => new Promise(() => {}) }`. `const p = closeAfterSync(store, owner, never)`. `await vi.advanceTimersByTimeAsync(STALL_MS - 1)` → `close` chưa gọi. `await vi.advanceTimersByTimeAsync(1)` → `close` gọi đúng 1 lần, rồi mới `await p`. (Khẳng định trước khi `await p`, vì trên mã cũ `p` không bao giờ xong.) Import `STALL_MS` từ `./store`.
      (b) "khóa tới trước: đóng một lần, không còn hẹn giờ". `await closeAfterSync(store, owner, inTabLocks)`, `close` 1 lần, `vi.getTimerCount()` là 0, advance `STALL_MS` vẫn 1 lần.
      (c) "xin khóa bị từ chối: lời hứa bị từ chối, không còn hẹn giờ, kho chưa bị đóng hai lần" (để `.catch` của mục 4 là nơi đóng).
      Chạy trên mã chưa sửa, lưu `red-close-after-sync-han.txt` (mong đợi (a) đỏ; (b), (c) có thể xanh). Sửa `sync.ts` theo D3: `CLOSE_WAIT_MS`, tham số `maxWaitMs`, cờ `closed`, `Promise.race`, `clearTimeout` trong `finally` của lời xin khóa; cập nhật chú thích JSDoc của `closeAfterSync` (lý do không đặt thời hạn cho fetch, một câu).
      Files: `apps/clinic-web/src/local/sync.ts`, `apps/clinic-web/src/local/sync.test.ts`
      Verify: `pnpm --filter @phongmach/clinic-web exec vitest run src/local/sync.test.ts src/local/useLocalStore.test.tsx` xanh, lưu `green-close-after-sync-han.txt`; `pnpm --filter @phongmach/clinic-web test` xanh toàn gói (trước là 251 bài/20 tệp, giờ thêm các bài mới); typecheck mã thoát 0. Commit: `fix(OFF-8-R3): dong kho cuong buc sau STALL_MS neu luot gui treo (review #34)`.

- [ ] 6. Cập nhật tài liệu cho khớp mã.
      `docs/ke-hoach-trien-khai.md` dòng 1035 (rủi ro còn lại 3): thêm hai câu về phần sửa sau review (lượt gửi dừng trước mỗi mục khi bộ máy dừng hoặc phiên đổi; 401 của phiên cũ không đăng xuất phiên mới; kho đóng cưỡng bức sau 20 s nếu lượt gửi treo; đóng cả khi xin khóa bị từ chối). `trang-thai-chuc-nang.md` dòng 131: chỉ nối một mệnh đề vào ghi chú OFF-8-R3, không đổi ký hiệu trạng thái (vẫn chờ duyệt ở PR #34). Sinh lại docx: `python scripts/md-to-docx.py trang-thai-chuc-nang.md docs/ke-hoach-trien-khai.md`.
      Files: `docs/ke-hoach-trien-khai.md`, `docs/ke-hoach-trien-khai.docx`, `trang-thai-chuc-nang.md`, `trang-thai-chuc-nang.docx`
      Verify: `python scripts/check-docx-sync.py` mã thoát 0 (bước của CI). Commit: `docs(OFF-8-R3): ghi phan sua sau review #34; docx`.

- [ ] 7. Bộ kiểm thử đầy đủ trên stack riêng, ghi số liệu.
      Cần mục 1. Chạy lần lượt, mỗi lệnh lưu log trong thư mục kế hoạch:
      `pnpm typecheck`; `pnpm test`; `pnpm scan:secrets`; `pnpm build`;
      tích hợp: đặt `MEDPLUM_URL=http://localhost:8303` và `MEDPLUM_ADMIN_EMAIL`/`MEDPLUM_ADMIN_PASSWORD` đọc từ `infra/medplum/.stack-e2es1/.env` (không in ra log), rồi `pnpm --filter @phongmach/bff test:integration`;
      `e2e:conflict` trên Vite dev 3 lần (cuộc đua 401 lúc ký chỉ lộ trên dev): `logs/run-dev-e2e.ps1 -Root <worktree> -Log <thư mục kế hoạch>\dev-e2e-conflict-lanN.txt -Tag lanN`;
      `pnpm e2e` trên bản build như CI: `pnpm --filter @phongmach/clinic-web build`, `logs/start-preview.ps1 -Tag preview` (4390), `$env:E2E_URL='http://127.0.0.1:4390'`, `pnpm e2e`, rồi tắt preview;
      `pnpm e2e:cycles` với `MEDPLUM_URL=http://localhost:8303` và tài khoản siêu quản trị ở trên, chỉ khi 8111/4174 trống (bài tự dựng BFF và bản build ở hai cổng này).
      Gặp 429 thì chờ 60–90 s rồi chạy lại. Không tắt, không bỏ qua bài đỏ; đỏ thì tìm nguyên nhân gốc và báo.
      Ghi `verification.md` trong thư mục kế hoạch: bảng lệnh/mã thoát/đạt/trượt (mẫu `full-suite.md` của off8-r3-verify), các cặp ĐỎ→XANH của mục 2–5 kèm tên log, và `git status --porcelain` cuối.
      Files: `.agents/tasks/off-8-r3/review-fix-2026-12-11/{verification.md,*.txt}`
      Verify: mọi lệnh mã thoát 0; `pnpm e2e` 0 dòng `✗` (lần trước 72 bước: 13 + 29 + 16 + 14); 3/3 lần `e2e:conflict` dev xanh gồm bước 13 "401 đúng lúc ký (OFF-8)". Commit bằng chứng: `test(OFF-8-R3): bang chung sau sua review #34`.

- [ ] 8. Tắt stack của phiên này.
      `taskkill /T /F` theo PID wrapper đã ghi (BFF, preview/dev nếu còn), rồi `docker compose -p phongmach-medplum-e2es1 --project-directory "<worktree>\infra\medplum\.stack-e2es1" -f "<worktree>\infra\medplum\docker-compose.yml" down` (giữ volume, không `-v`, không bao giờ `down` thiếu `-p`).
      Files: không.
      Verify: `Get-NetTCPConnection -State Listen -LocalPort 8130,5390,4390,8303` rỗng; `docker ps -a --filter name=phongmach-medplum-e2es1` rỗng; `phongmach-medplum-medplum-server-1` (8103) vẫn chạy nếu trước đó đang chạy.

## Khe hở và giả định

- Bộ xử lý 401 trong `App.tsx` (D2) không có bài unit riêng vì `App` cần `Shell` và cả cây giao diện. Bài ở `api.test.ts` ghim hợp đồng (bộ xử lý nhận token); phần so token trong App là một dòng, được kiểm bằng typecheck và review.
- Bài (c) của mục 2 dùng harness có cấu trúc như `App` (`useLocalStore` → `OfflineProvider`) thay vì render `App` thật. `App.logout(true)` ở chế độ demo rút gọn thành `update(undefined)` vì `api.logout` lỗi bị nuốt và `store.close()` đã bị bỏ.
- Đường `navigator.locks` thật (Chromium) chỉ được e2e `e2e:conflict` bước 13 bao phủ; jsdom dùng `inTabLocks`.
