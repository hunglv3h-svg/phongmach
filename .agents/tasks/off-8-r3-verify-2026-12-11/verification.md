# Kiểm chứng PR #34 (OFF-8-R3): đóng kho sau lượt đồng bộ đang chạy khi 401 đúng lúc ký

**Kết luận: PR #34 chưa đủ.** Bằng chứng chạy thật đều đạt (dev e2e 5/5 trên đầu PR, đối chứng origin/main đỏ 3/3, đột biến M1 đỏ, bộ đầy đủ xanh), nhưng review còn một phát hiện MEDIUM chưa xử lý: lượt gửi đang chạy tiếp tục gửi sau khi đăng xuất (xem mục "Vì sao chưa đủ").

## Mã đã kiểm

Ngày chạy 13/12/2026, Windows, pnpm 12.8.1. Không sửa mã, không commit, không merge, không push.

| Vai trò | Worktree | HEAD | Khớp |
|---|---|---|---|
| Đầu PR #34 | `.worktrees/off8-r3-verify` | `9a3bb3ffcd6d8fec6ff41d4020fb5eaf79eb8906` | `= origin/fix/off-8-r3` (`git rev-parse` cả hai ra cùng sha) |
| Đối chứng | `.worktrees/off8-r3-control` | `bac09f99666cdcf7671a995b29de2ec4d22ea1a3` | `= origin/main` |

`git log --oneline origin/main..HEAD` có 7 commit: `2682c31` (tái hiện đỏ trước sửa), `d713eee` (bản sửa), `2801c01` (bằng chứng), `ae661cd` (tài liệu) và 3 commit merge từ main (`b518138`, `d8e3b3c`, `9a3bb3f`). Thư mục `apps/clinic-web/e2e/` giống hệt giữa hai HEAD (`git diff --stat` rỗng), nên PR và đối chứng chạy cùng một kịch bản. `git status --short` trên worktree PR, trước và sau mọi bước: chỉ có `?? .agents/tasks/off-8-r3-verify-2026-12-11/`.

Môi trường riêng theo `stack.md`: Medplum `phongmach-medplum-e2es1` ở `localhost:8303` (hạn mức đăng nhập mặc định 5 lần/phút/IP), BFF `127.0.0.1:8130` (`AUTH_MODE=demo`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`), seed `SEED_PATIENTS=5`, Vite dev `127.0.0.1:5390 --strictPort`, `vite preview` `127.0.0.1:4390`. Không đụng `phongmach-medplum` (8103), `ttchgis-demo-*`, `ttchgis-bn-anh-*`, `runner-*`. Không gặp HTTP 429 ở lần chạy nào.

## e2e:conflict trên Vite dev: đầu PR so với origin/main

Mỗi lượt dùng `logs/run-dev-e2e.ps1`: khởi động một Vite dev mới từ worktree tương ứng, chờ `/` trả 200, chạy `pnpm --filter @phongmach/clinic-web e2e:conflict` với `E2E_URL=http://127.0.0.1:5390`, dừng cả cây tiến trình (`taskkill /T /F`), kiểm cổng 5390 trống. Giữa hai lượt chờ 60 s. BFF dùng chung cho cả hai bên là hợp lệ vì PR #34 chỉ đổi `apps/clinic-web`. Chi tiết: `dev-e2e-results.md`.

| Mã | Lượt | Kết quả | Exit | Bước 13 | Thời gian | Log |
|---|---|---|---|---|---|---|
| Đầu PR `9a3bb3f` | 1 | Đạt 14/14 | 0 | ✓ | 31 s | `dev-prhead-run1.log` |
| Đầu PR `9a3bb3f` | 2 | Đạt 14/14 | 0 | ✓ | 22 s | `dev-prhead-run2.log` |
| Đầu PR `9a3bb3f` | 3 | Đạt 14/14 | 0 | ✓ | 31 s | `dev-prhead-run3.log` |
| Đầu PR `9a3bb3f` | 4 | Đạt 14/14 | 0 | ✓ | 27 s | `dev-prhead-run4.log` |
| Đầu PR `9a3bb3f` | 5 | Đạt 14/14 | 0 | ✓ | 20 s | `dev-prhead-run5.log` |
| origin/main `bac09f9` | 1 | Hỏng ở bước 13 (1–12 đạt) | 1 | ✗ | 58 s | `dev-control-run1.log` |
| origin/main `bac09f9` | 2 | Hỏng ở bước 13 (1–12 đạt) | 1 | ✗ | 73 s | `dev-control-run2.log` |
| origin/main `bac09f9` | 3 | Hỏng ở bước 13 (1–12 đạt) | 1 | ✗ | 54 s | `dev-control-run3.log` |

**Đầu PR: 5/5 đạt. Đối chứng origin/main: 0/3 đạt (đỏ 3/3 ở bước 13, cùng một lỗi).**

Dòng bước 13 ở đầu PR (`dev-prhead-run1.log`, giống ở cả 5 lượt):

```
✓ 13. 401 đúng lúc ký (OFF-8, Rủi ro còn lại 3): bộ máy chuyển sang ký khi mất mạng và in từ máy, không im lặng bỏ qua
Đạt 14/14.
```

Dòng bước 13 ở đối chứng (`dev-control-run1.log`, giống ở cả 3 lượt):

```
✗ Hỏng ở bước 13
 Error: hết thời gian chờ: OFF-8: 401 lúc ký phải in từ máy hoặc hiện kết quả ký, không im lặng bỏ qua
    at eventually (.../off8-r3-control/apps/clinic-web/e2e/offline-helpers.mjs:138:35)
    at async .../off8-r3-control/apps/clinic-web/e2e/offline-conflict.mjs:340:3
# E2E_EXIT=1 END=2026-12-13T10:19:11 DURATION_S=58
```

Bước 13 đạt nghĩa là khi `/complete` trả 401, trong thời hạn chờ có trang in (`print-frame`, mang nhãn "KÝ KHI MẤT MẠNG") hoặc màn hình `offline-sign-result`. Ở đối chứng không có cả hai: đúng lỗi đã ghi ở lần kiểm chứng trước (`dat-lich-e2e-s1/.../verification.md`, đỏ 2/3 ở `cd12c7f`, đỏ 2/2 ở `8053a29`).

## Đột biến M1: đóng kho ngay khi 401 (hành vi cũ)

Đột biến: `git checkout origin/main -- apps/clinic-web/src/local/useLocalStore.ts apps/clinic-web/src/local/sync.ts apps/clinic-web/src/App.tsx` (3 tệp, +6/−19). Bài kiểm `useLocalStore.test.tsx` giữ nguyên bản PR. Chi tiết: `mutation.md`.

| Bước | Phép kiểm | Kết quả | Exit | Log |
|---|---|---|---|---|
| ĐỎ | Unit `src/local/useLocalStore.test.tsx` | 1/1 hỏng: `DatabaseClosedError: Database has been closed` | 1 | `mutation-M1-unit-red.log` |
| ĐỎ | Dev `e2e:conflict` lượt 1 | hỏng bước 13, cùng lỗi như đối chứng, 53 s | 1 | `mutation-M1-e2e-red-run1.log` |
| ĐỎ | Dev `e2e:conflict` lượt 2 | hỏng bước 13, 58 s | 1 | `mutation-M1-e2e-red-run2.log` |
| ĐỎ | Dev `e2e:conflict` lượt 3 | hỏng bước 13, 51 s | 1 | `mutation-M1-e2e-red-run3.log` |
| XANH | Unit sau khôi phục | 1/1 đạt | 0 | `mutation-M1-unit-green.log` |
| XANH | Dev `e2e:conflict` sau khôi phục | Đạt 14/14, bước 13 ✓, 22 s | 0 | `mutation-M1-e2e-green.log` |

Bằng chứng khôi phục (`git checkout 9a3bb3f -- <ba tệp>` rồi `git reset -q -- <ba tệp>`):
- `git status --short`: chỉ còn `?? .agents/tasks/off-8-r3-verify-2026-12-11/`.
- `git diff HEAD --stat` và `git diff --cached --stat`: rỗng. `git diff 9a3bb3f -- <ba tệp>`: 0 dòng.
- Băm blob HEAD so với cây làm việc khớp cả ba tệp: `useLocalStore.ts` `3dddfbc9f672…`, `sync.ts` `825840fe51be…`, `App.tsx` `cefba19ccaf8…`.

Thêm M2 (không bao giờ đóng kho, sửa một dòng trong `useLocalStore.ts`): unit ĐỎ, `AssertionError: promise resolved "Map{}" instead of rejecting` ở dòng 77 (`mutation-M2-unit-red.log`), đã khôi phục với cùng cách kiểm. Bài unit mới bắt được cả đóng quá sớm (M1) và không đóng (M2). Bước 13 của e2e chỉ bắt được M1.

## Bộ kiểm thử đầy đủ trên đầu PR `9a3bb3f`

Chi tiết và lệnh: `full-suite.md`.

| Lệnh | Exit | Pass | Fail | Skip | Log |
|---|---|---|---|---|---|
| `pnpm typecheck` | 0 | 8/8 gói, 0 `error TS` | 0 | 0 | `full-typecheck.log` |
| `pnpm test` | 0 | 720 (node:test 7 + vitest 713) | 0 | 0 | `full-test.log` |
| `pnpm --filter @phongmach/bff test:integration` (Medplum thật 8303) | 0 | 105 (6 tệp) | 0 | 0 | `full-integration.log` |
| `pnpm --filter @phongmach/clinic-web build` | 0 | | | | `full-web-build.log` |
| `pnpm e2e` trên bản build (`vite preview` 4390, như job `e2e` của CI) | 0 | 72 (smoke 13, visit 29, offline 16, conflict 14) | 0 | 0 | `full-e2e-run1.log` |

Chi tiết `pnpm test`: 7 (`scripts`, `infra/medplum`) + 54 (`fhir-vn-model`) + 16 (`catalogs`) + 28 (`rules`) + 144 (`clinical`) + 4 (`print`) + 13 (`trial`) + 251 (`clinic-web`, 20 tệp, gồm bài mới `useLocalStore.test.tsx`) + 203 (`bff`, 16 tệp). `pnpm e2e` mất 123 s, log có 72 dòng `✓` và 0 dòng `✗`. `e2e:cycles` và `demo:rehearsal` của CI không nằm trong `pnpm e2e` nên không chạy ở đây.

## Review

Nguồn: `review.md`, `review.json` (`"approved": false`, verdict **NEEDS_CHANGES**).

| # | Mức | Độ chắc | Phát hiện | Đề xuất của review |
|---|---|---|---|---|
| 1 | **MEDIUM** | likely | Lượt gửi chạy tiếp sau đăng xuất: vòng gửi trong `runOnce` tiếp tục gửi các mục còn lại bằng token cũ sau khi bộ máy đã `stop()`; một 401 lạc có thể đăng xuất người vừa đăng nhập | Kiểm `this.stopped` và phiên hiện tại trước mỗi `send`, rồi `break` |
| 2 | LOW | confirmed | Thiếu bài kiểm cho "Đăng xuất, giữ dữ liệu" giữa lượt gửi nhiều mục; `App.logout(keep)` sau khi bỏ `store.close()` không có bài nào | Thêm bài unit nhiều mục, dọn dẹp giữa lượt |
| 3 | LOW | confirmed | Kho mở vô thời hạn khi fetch treo: `closeAfterSync` chờ khóa, `request()` trong `api.ts:105-135` không có thời hạn | `AbortSignal.timeout` cho lời gọi của bộ máy, hoặc đóng cưỡng bức sau thời gian chờ tối đa |
| 4 | LOW | confirmed | `void closeAfterSync(...)` ở `useLocalStore.ts:30` không có `.catch`: nếu `navigator.locks.request` bị từ chối thì thành unhandled rejection và kho không đóng | `.catch(() => opened.close())` |

Review xác nhận cơ chế sửa OFF-8 đúng: `settleFocus` (chuyển sang ký khi mất mạng) chạy bên trong khóa `phongmach-sync:<db>`, và `closeAfterSync` xin cùng khóa đó, nên việc đóng kho luôn xếp sau lần ghi. Review không tìm thấy lỗ ở: 401 thứ hai trong lúc chờ, đổi tenant/người dùng, kho mở xong sau dọn dẹp, cập nhật trạng thái sau khi gỡ, hẹn giờ của bộ máy.

## Vì sao chưa đủ

Điều kiện "đủ" gồm 5 ý. Bốn ý đầu đạt: dev e2e xanh 5/5 trên đầu PR; đối chứng đỏ 3/3; M1 đỏ (unit và e2e 3/3); bộ đầy đủ xanh. Ý thứ năm không đạt: review có một phát hiện MEDIUM (#1).

### Nguyên nhân gốc của phát hiện MEDIUM

Đây là thay đổi hành vi do chính PR tạo ra. Trước PR, đóng kho ngay khi hết phiên làm lượt gửi đang chạy chết ở lần đọc/ghi kho kế tiếp, nên nhiều nhất một yêu cầu đang bay tới máy chủ. Sau PR, kho mở cho tới khi lượt gửi nhả khóa, nên lượt gửi chạy hết hàng đợi.

Bằng chứng trong mã ở đầu PR `9a3bb3f` (đọc mã, chưa có bài kiểm tái hiện):
- `apps/clinic-web/src/local/sync.ts:449`: `const s = this.session();` chụp phiên một lần ở đầu lượt.
- `sync.ts:484-540`: vòng `for (let progress = true; progress && !stop; )` chỉ dừng khi `stop` (mất mạng hoặc 401). Vòng lặp không kiểm `this.stopped` và không gọi lại `this.session()`.
- `sync.ts:498`: mọi mục đều gửi bằng `send(op.meta.kind, payload, s.token)`, tức token đã chụp.
- `OfflineProvider.tsx:73`: khi gỡ, `client.engine.stop()` chỉ đặt `this.stopped = true` (`sync.ts:277-280`), không cắt lượt đang chạy.
- `useLocalStore.ts:30`: dọn dẹp gọi `closeAfterSync`, chờ khóa, nên kho còn mở và các lệnh `commit` sau mỗi `send` thành công không còn ném lỗi như trước.

Hệ quả, theo `review.md`:
- Chế độ real: `api.logout(token)` thu hồi phiên, `send` kế tiếp nhận 401 và gọi `onUnauthorized` (`api.ts:132` → `App.tsx:37-41`). Nếu người khác (hoặc chính người đó) đã đăng nhập lại, App đá phiên mới về màn hình "Phiên đã hết hạn".
- Chế độ demo: token cũ còn dùng được, nên bộ máy đã dừng vẫn gửi hết các mục còn lại dưới tên người đã đăng xuất. Điều này trái bất biến OFF-6 "chỉ gửi bằng phiên của chính chủ kho".

Đường dễ gặp nhất là "Đăng xuất, giữ dữ liệu" (`keep = true`), vì nút này chỉ hiện khi còn mục chưa đồng bộ, đúng lúc bộ máy có thể đang đẩy một hàng đợi dài.

### Bản sửa đề xuất (CHƯA làm)

1. Trong `runOnce` (`sync.ts`), ngay trước `send` ở dòng 498: nếu `this.stopped`, hoặc `this.session()` trả phiên khác chủ kho (`tenant`, `userId`) hay khác `s.token`, thì `stop = true; break;`. `settleFocus` sau vòng lặp vẫn chạy, nên mục đang ký vẫn được chuyển sang bản ngoại tuyến và in. Nhánh 401 lúc ký vốn đã `break`, nên OFF-8 không đổi.
2. Thêm bài unit (phát hiện #2): hàng đợi từ 3 mục trở lên, `FakeBff` giữ yêu cầu đầu, gọi dọn dẹp của `useLocalStore` (hoặc `engine.stop()`) giữa lượt, rồi khẳng định không có `send` nào sau đó và kho cuối cùng vẫn đóng. Chứng minh bài này đỏ trên `9a3bb3f` trước khi sửa.
3. Có thể làm cùng lúc, vì nhỏ: `.catch(() => opened.close())` ở `useLocalStore.ts:30` (phát hiện #4).
4. Phát hiện #3 (fetch treo giữ kho mở) có thể để việc sau và ghi vào rủi ro còn lại, vì nó không làm hỏng dữ liệu.

Sau khi sửa cần chạy lại: bài unit mới (đỏ trước, xanh sau), `pnpm test`, `pnpm typecheck`, dev `e2e:conflict` ít nhất 5 lượt, `pnpm e2e` trên bản build.

## Tắt stack của phiên này

Chỉ tắt những gì phiên này dựng, theo PID đã ghi và theo tên compose project, không theo tên tiến trình (13/12/2026, sau mọi lần chạy):

```powershell
taskkill /T /F /PID 42540   # BFF 8130 (logs/bff-full.pid); cây con 42404, 40316, 39580, 5140, 25484, 37488 (node đang nghe 8130). TASKKILL_EXIT=0
$R = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify'
docker compose -p phongmach-medplum-e2es1 --project-directory "$R\infra\medplum\.stack-e2es1" -f "$R\infra\medplum\docker-compose.yml" down   # DOWN_EXIT=0
```

Trước khi tắt đã lần cây tiến trình: node 37488 (nghe 8130) là con cháu của wrapper 42540. Các tiến trình khác đã dừng từ trước: BFF đầu tiên (wrapper 40484) dừng ở bước bộ đầy đủ; mọi Vite dev 5390 (PR 5 lượt, đối chứng 3 lượt, M1 4 lượt) do `run-dev-e2e.ps1` dừng sau mỗi lượt; `vite preview` 4390 (22548) dừng sau `pnpm e2e`. Kiểm lại: không PID nào trong các tệp `logs/*.pid` còn sống ngoài 42540.

Kết quả kiểm sau khi tắt:
- `Get-NetTCPConnection -State Listen -LocalPort 8130,5390,4390,8303`: rỗng.
- `docker compose down` xóa 4 container `phongmach-medplum-e2es1-*` (medplum-server, init-data, postgres, redis) và mạng `phongmach-medplum-e2es1_default`. `docker ps -a --filter name=phongmach-medplum-e2es1`: rỗng.
- Stack chung không bị đụng: `docker ps` có 45 container trước và 42 sau; `Compare-Object` chỉ ra đúng 3 container `phongmach-medplum-e2es1-{medplum-server,postgres,redis}-1` đã mất. `phongmach-medplum-medplum-server-1` vẫn `Up 22 hours`, `http://localhost:8103/healthcheck` trả 200. 21 container `ttchgis-demo-*` vẫn chạy.
- Giữ lại volume `phongmach-medplum-e2es1_{medplum-data,postgres-data}`, thư mục `infra/medplum/.stack-e2es1/` (đã gitignore) và cả hai worktree `.worktrees/off8-r3-verify`, `.worktrees/off8-r3-control` để chạy lại sau khi sửa. Xóa hẳn stack khi không cần nữa: thêm `-v` vào lệnh `down` ở trên, rồi `Remove-Item -Recurse "$R\infra\medplum\.stack-e2es1"`.
