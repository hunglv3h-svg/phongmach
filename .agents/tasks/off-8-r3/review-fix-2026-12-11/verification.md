# Kiểm chứng phần sửa review PR #34 (OFF-8-R3)

Worktree `D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-fix`, nhánh `fix/off-8-r3-review`, gốc `b93e651` (`origin/fix/off-8-r3`).
Mọi bộ chạy ở HEAD `148fae3`. Stack riêng: xem `stack.md` (Medplum `phongmach-medplum-e2es1` localhost:8303, BFF 127.0.0.1:8130 `AUTH_MODE=demo`, web dev 5390, preview 4390). Không gặp HTTP 429 lần nào. Stack để chạy tiếp cho các lượt sau.

## Commit (cục bộ, chưa đẩy)

| Commit | Nội dung |
|---|---|
| `51c70c3` | fix(OFF-8-R3): lượt gửi dừng trước mỗi mục khi bộ máy đã dừng hoặc phiên đổi; bài đăng xuất giữ dữ liệu giữa lượt gửi |
| `42e0f1e` | fix(OFF-8-R3): 401 của phiên cũ không đăng xuất phiên mới |
| `7e94da5` | fix(OFF-8-R3): đóng kho khi xin khóa đồng bộ bị từ chối |
| `cfc4980` | fix(OFF-8-R3): đóng kho cưỡng bức sau `STALL_MS` nếu lượt gửi treo |
| `148fae3` | docs(OFF-8-R3): ghi phần sửa sau review #34; docx |

## Phát hiện và cách sửa

| # | Phát hiện | Sửa | Tệp |
|---|---|---|---|
| 1 (MEDIUM) | Lượt gửi chạy tiếp sau đăng xuất / `stop()` | Trong vòng gửi của `runOnce`, ngay trước `emit({ sending })`: `if (this.stopped \|\| !this.sameSession(s)) { stop = true; break; }`. `sameSession` gọi lại `session()` và so token, tenant, userId với phiên chụp đầu lượt và chủ kho. Sau vòng lặp `settleFocus` vẫn chạy (OFF-8 không đổi). | `local/sync.ts` |
| 1 (401 lạc) | 401 của lượt cũ đăng xuất phiên mới | `api.ts`: bộ xử lý 401 nhận token của yêu cầu (`onUnauthorized?.(options.token)`). `App.tsx`: bỏ qua khi `authRef.current?.token !== token`. Ở `clinic-web` không có luồng làm mới token, nên so token không bỏ sót ca hợp lệ. | `api.ts`, `App.tsx` |
| 2 (LOW) | Thiếu bài cho hàng đợi nhiều mục bị cắt giữa lượt bởi đăng xuất, gồm `App.logout(keep)` | Ba bài mới (xem bảng ĐỎ→XANH). | `sync.test.ts`, `useLocalStore.test.tsx` |
| 3 (LOW) | Kho mở mãi khi fetch treo | `closeAfterSync` chạy đua lời xin khóa với một hẹn giờ `maxWaitMs = CLOSE_WAIT_MS = STALL_MS` (20 s); cờ `closed` bảo đảm `close()` chỉ một lần; `clearTimeout` khi lời xin khóa xong (thành công hay lỗi). | `local/sync.ts` |
| 4 (LOW) | `void closeAfterSync(...)` không `.catch` | `void closeAfterSync(s, owner).catch(() => s.close())`. | `local/useLocalStore.ts` |

### Lý do chọn cách sửa phát hiện 3 (đóng cưỡng bức, không đặt thời hạn cho fetch)

Đây là cách đơn giản nhất mà đúng:
- Đặt thời hạn cho fetch của bộ máy (`AbortSignal.timeout`) đổi hành vi đồng bộ. `request()` ném lại `AbortError` (không phải `ApiError`), nên `classify` xếp mục vào `error` ("cần xử lý"), trái N3. Nếu đổi thành `status 0` thì hàng rào ngày A-1 (`dateFenceAllows`) coi mục là "chưa tới máy chủ" trong khi máy chủ có thể đã ghi, mở lại đúng lỗi một đơn hai mã mà A-1 chặn. Codebase cũng chưa có thời hạn fetch nào để theo.
- Đóng cưỡng bức chỉ chạm tới kho của người đã đăng xuất, không đổi gì người dùng thấy. Sau phát hiện 1, lượt gửi dừng trước mục kế tiếp, nên khóa chỉ bị giữ quá 20 s khi đúng một yêu cầu treo. Khi đó lần ghi sau yêu cầu treo ném `DatabaseClosedError`, `run()` bắt lỗi và không hẹn lại (đã `stopped`); mục vẫn `pending` trên đĩa và được gửi lại cùng UUID ở lần đăng nhập sau (N1, N2).
- 20 s là thời hạn có sẵn mà kho tự coi là treo (`STALL_MS` ở `store.ts:166`), không thêm con số mới.

Không có phát hiện nào buộc đổi điều người dùng thấy, nên không cần hỏi lại.

## ĐỎ → XANH

Mỗi bài viết trước khi sửa, chạy trên mã chưa sửa (ĐỎ), rồi chạy lại sau khi sửa (XANH).

| Mục | Bài | ĐỎ (mã chưa sửa) | XANH |
|---|---|---|---|
| 1, 2 | `sync.test.ts` "dừng bộ máy giữa lượt (đăng xuất): không gửi mục nào sau mục đang bay" | `red-sync-stop-giua-luot.txt`: thấy 5 yêu cầu, cần 1 | `green-sync-stop-giua-luot.txt` |
| 1, 2 | `sync.test.ts` "phiên đổi token giữa lượt: lượt đang chạy không gửi tiếp bằng token cũ, lượt sau gửi bằng token mới" | cùng tệp: `['tok-doc', 'tok-doc', …(3)]`, cần `['tok-doc']` | cùng tệp |
| 2 | `useLocalStore.test.tsx` "Đăng xuất, giữ dữ liệu giữa lúc đang gửi nhiều mục: không gửi thêm mục nào, kho vẫn đóng" (cây giống `App`: `useLocalStore` → `OfflineProvider` thật, đăng xuất như `App.logout(true)` ở chế độ demo) | cùng tệp: `posts()` = 3, cần 1 | cùng tệp. ĐỎ 3 bài / mã thoát 1; XANH 111/111 bài ở 4 tệp (`sync`, `useLocalStore`, `client`, `syncList`) / mã thoát 0 |
| 1 (401 lạc) | `api.test.ts` "401 khi đã có token thì gọi bộ xử lý đăng xuất" thêm `toHaveBeenCalledWith('tok')` | `red-api-401-token.txt`: gọi không đối số; 1 trượt / 7 đạt, mã thoát 1 | `green-api-401-token.txt`: 57/57 ở 3 tệp, mã thoát 0 |
| 4 | `useLocalStore.test.tsx` "xin khóa đồng bộ bị từ chối khi đóng kho: vẫn đóng, không có lời hứa bị bỏ rơi" | `red-close-after-sync-catch.txt`: kho không đóng, vitest báo "Unhandled Rejection AbortError: gone"; 1 trượt / 2 đạt, 1 lỗi, mã thoát 1 | `green-close-after-sync-catch.txt`: 3/3, không có dòng "Unhandled", mã thoát 0 |
| 3 | `sync.test.ts` `describe('closeAfterSync')` (a) "khóa bị giữ mãi (fetch treo): vẫn đóng sau STALL_MS"; (b) "khóa tới trước: đóng một lần, không còn hẹn giờ"; (c) "xin khóa bị từ chối: lời hứa bị từ chối, không còn hẹn giờ, kho chưa bị đóng (nơi gọi đóng)" | `red-close-after-sync-han.txt`: (a) trượt (`close` 0 lần), (b) (c) đạt; mã thoát 1 | `green-close-after-sync-han.txt`: 53/53 ở `sync` + `useLocalStore`, mã thoát 0; `green-clinic-web-test.txt`: cả gói 279/279 ở 20 tệp, mã thoát 0 |

Typecheck `@phongmach/clinic-web` mã thoát 0 sau mỗi mục.

## Đột biến M1: đóng kho ngay khi 401 (bỏ `closeAfterSync`)

Đổi tạm `useLocalStore.ts` thành `if (s) s.close();` (diff ở đầu `mutation-M1-unit.txt`), rồi khôi phục.

| Lệnh | Kết quả khi có M1 | Log |
|---|---|---|
| `vitest run src/local/useLocalStore.test.tsx` | ĐỎ: 2 trượt / 1 đạt, mã thoát 1. Bài "401 đúng lúc ký…" ném `DatabaseClosedError`; bài mới "Đăng xuất, giữ dữ liệu giữa lúc đang gửi nhiều mục…" cũng trượt (mục đầu không thành `done` vì kho đã đóng) | `mutation-M1-unit.txt` |
| `e2e:conflict` trên Vite dev | ĐỎ: "✗ Hỏng ở bước 13", `Error: hết thời gian chờ: OFF-8: 401 lúc ký phải in từ máy hoặc hiện kết quả ký, không im lặng bỏ qua`, mã thoát 1 | `mutation-M1-dev-e2e-conflict.txt` |
| Sau khi khôi phục: `vitest run src/local/useLocalStore.test.tsx` | 3/3, mã thoát 0; `git diff` rỗng | `mutation-M1-restored-unit.txt` |

## Bộ kiểm thử đầy đủ (HEAD `148fae3`)

| Lệnh | Mã thoát | Đạt | Trượt | Bỏ qua | Log |
|---|---|---|---|---|---|
| `pnpm typecheck` | 0 | — | — | — | `full-typecheck.txt` |
| `pnpm test` | 0 | 754 (node --test 7; vitest 54 + 16 + 28 + 145 + 4 + 13 + 279 `clinic-web` + 208) | 0 | 0 | `full-test.txt` |
| `pnpm scan:secrets` | 0 | 542 tệp | 0 | — | `full-scan-secrets.txt` (xem ghi chú 1) |
| `pnpm build` | 0 | — | — | — | `full-build.txt` |
| `pnpm --filter @phongmach/bff test:integration` (`MEDPLUM_URL=http://localhost:8303`, tài khoản quản trị đọc từ `.stack-e2es1/.env`, không in ra log) | 0 | 105 (6 tệp) | 0 | 0 | `full-integration.txt` |
| `e2e:conflict` trên Vite dev, lần 1 | 0 | 14/14 (gồm bước 13) | 0 | 0 | `dev-e2e-conflict-lan1.txt` (33 s) |
| `e2e:conflict` trên Vite dev, lần 2 | 0 | 14/14 (gồm bước 13) | 0 | 0 | `dev-e2e-conflict-lan2.txt` (38 s) |
| `e2e:conflict` trên Vite dev, lần 3 | 0 | 14/14 (gồm bước 13) | 0 | 0 | `dev-e2e-conflict-lan3.txt` (30 s) |
| `e2e:conflict` trên Vite dev, lần 4 | 0 | 14/14 (gồm bước 13) | 0 | 0 | `dev-e2e-conflict-lan4.txt` (28 s) |
| `e2e:conflict` trên Vite dev, lần 5 | 0 | 14/14 (gồm bước 13) | 0 | 0 | `dev-e2e-conflict-lan5.txt` (30 s) |
| `pnpm --filter @phongmach/clinic-web build` rồi `pnpm e2e` trên `vite preview` 4390 (như CI) | 0 | 74 bước: smoke 13/13, visit 29/29, offline-sign 18/18, offline-conflict 14/14 | 0 dòng `✗` | 0 | `full-clinic-web-build.txt`, `full-e2e-preview.txt` |
| `pnpm e2e:cycles` (20 chu kỳ, hạt giống 94620235), lần 1 | 1 | 13/14 | 1 (bước 14) | 0 | `full-e2e-cycles.txt` (xem ghi chú 2) |
| `pnpm e2e:cycles`, chạy lại đúng hạt giống 94620235 | 0 | 14/14, 0 bản ghi mất, 0 bản ghi trùng | 0 | 0 | `full-e2e-cycles-lan2.txt` |

5/5 lần `e2e:conflict` trên Vite dev liên tiếp đều xanh, gồm bước 13 "401 đúng lúc ký (OFF-8, Rủi ro còn lại 3)".

### Ghi chú

1. Lần chạy `pnpm scan:secrets` đầu tiên đỏ (mã thoát 1) vì `plan.md` dòng 49 (trong thư mục này, chưa commit) có chuỗi token giả `'tok-doc-2'`; script quét cả tệp chưa theo dõi (`git ls-files --cached --others`). Đã thêm chú thích `<!-- scan-secrets: allow — token giả của kiểm thử -->` cuối dòng đó, chạy lại xanh. Mã nguồn không bị báo lần nào: các chuỗi token giả mới trong `sync.test.ts` đã kèm `// scan-secrets: allow`.
2. `e2e:cycles` lần 1 đỏ ở bước 14 (lỗi console) với đúng một dòng `Failed to load resource: net::ERR_NO_BUFFER_SPACE`; 13 bước còn lại xanh (20/20 chu kỳ, mỗi chu kỳ in đúng một lần, không mất, không trùng). Nguyên nhân gốc: `ERR_NO_BUFFER_SPACE` là lỗi Chromium ứng với `WSAENOBUFS` của Windows, tức hệ điều hành hết bộ đệm socket. Máy đang chạy hơn 60 container của các phiên khác; lúc đó có 872 kết nối TCP, 416 ở `TIME_WAIT`. Lỗi nằm ở tầng mạng của máy, trước khi yêu cầu tới BFF, và không liên quan tới phần sửa (phần sửa chỉ làm lượt gửi dừng sớm hơn và đóng kho, không mở thêm kết nối). Chạy lại đúng hạt giống 94620235 thì xanh 14/14. `e2e:cycles` không nằm trong các bộ bắt buộc của bước này; ghi lại để người duyệt biết.

## `git status --porcelain` cuối

Trước commit bằng chứng:
```
?? .agents/tasks/off-8-r3/review-fix-2026-12-11/
```

Commit bằng chứng `test(OFF-8-R3): bang chung sau sua review #34` gồm `plan.md`, `stack.md`, `verification.md`, `*.txt` và `logs/*.ps1` của thư mục này. Sau commit chỉ còn chưa theo dõi các tệp chạy của stack (`logs/*.log`, `logs/*.pid`), cố ý không commit. Bản chép gitignored: `infra/medplum/.stack-e2es1/`, `services/bff/.demo-tenants.json`, `services/bff/.data/`. Không có thay đổi mã nào chưa commit.
