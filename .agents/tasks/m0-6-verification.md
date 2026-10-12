# M0-6 — Xác minh (cho người review; không cần chạy lại)

Worktree: `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\m0-6-demo-rehearsal`
Nhánh: `feat/m0-6-demo-rehearsal` (nền `ff28ea9`). Lần lặp: **đầu tiên** (không có `m0-6-review.json`).
Môi trường: Windows + PowerShell; demo Docker `phongmach-demo` phục vụ `http://localhost:8081`; Medplum `phongmach-medplum` đang chạy.

## Bất biến môi trường (đã kiểm, không recreate)

- 3 container `phongmach-medplum` giữ nguyên id trước và sau: `6bdd98a57bb8` (medplum-server, 8103), `396bce70e6ed` (postgres), `75c24bc8cbaf` (redis) — đều `Up`. **Không** chạy `docker compose up/down` cho project đó; chỉ `docker ps` để đọc. `GET http://localhost:8103/healthcheck` → `{"ok":true}`.
- Hook phê duyệt Telegram (`~/.kiro/hooks/tg-approve.json`) **không còn**.
- Không đụng `.worktrees/off8-sign-print`, `trial1-seed-data`, `trial2-ui-v02`.
- **Hàng chờ hai phòng khám demo không bị đổi**: đo trước và sau các bài, Nội vẫn 6 ca (3 in-exam→đã có, 3 waiting, 2 done), đúng thứ tự số 1–6.

## Các deliverable và nơi làm

1. **Kịch bản 10 phút** — `docs/kich-ban-trinh-dien.md` (mới). Chia theo phút, mỗi nhịp: ai nói gì / mở màn nào / bấm gì / số nào hiện (từ kỳ vọng đã đo) / câu trả lời sẵn. Luồng lõi + nhịp ngoại tuyến + nhịp Thời gian khám/Nhật ký. Nhịp mô phỏng (ký số, cổng quốc gia, Zalo) có **câu nói nguyên văn**.
2. **Cách ngắt mạng + xử lý sự cố** — trong `kich-ban-trinh-dien.md`, mục "Ngắt mạng an toàn": chỉ tắt Wi-Fi / DevTools Offline, cấm dừng container; kẹt "Mất mạng" thì F5 (~5 ms). Dẫn chiếu `.agents/tasks/dieu-tra-che-do-mat-mang.md`. **Không sửa lỗi mode-loss ở nhánh này.**
3. **Nhãn trung thực (ba mức):**
   - (a) `apps/clinic-web/src/components/Metrics.tsx`: thêm **một** dòng `<p data-testid="metrics-demo-note">` ngay dưới đoạn muted hiện có; KHÔNG đổi `usePoll(() => api.metrics…)`.
   - (b) `apps/clinic-web/src/components/Scope.tsx`: thêm một dòng vào mảng `MISSING`: "M0-1 … chưa đo".
   - (c) `kich-ban-trinh-dien.md` nhịp "Thời gian khám" nói rõ điều này.
   - e2e: `apps/clinic-web/e2e/visit.mjs` — thêm assert `metrics-demo-note` (khối metrics, ~dòng 363) và assert đúng một dòng `/M0-1/` + `/chưa đo/` trong `missing` (khối scope, ~dòng 401).
4. **Bài diễn tập tự động** — `apps/clinic-web/e2e/demo-rehearsal.mjs` (mới), script `pnpm demo:rehearsal` (root `package.json`) + `e2e:demo` (clinic-web `package.json`). Chạy trên `:8081`, ASSERT từng nhịp, in thời lượng từng nhịp + tổng, nêu tên nhịp khi hỏng, `resetQueue()` đầu+cuối, chỉ đọc. Ngoại tuyến dùng `context.setOffline(true/false)` — KHÔNG `route.abort`. Chromium qua `chromiumPath()`.
5. **Chế độ quay video** — `RECORD_VIDEO=1` → `newContext({ recordVideo })`, in đường dẫn `.webm`. **Đã quay được thật** trong môi trường này (xem bên dưới). File không commit (`apps/clinic-web/e2e/video/` đã gitignore).
6. **Checklist máy dự phòng** — trong `kich-ban-trinh-dien.md`: chuẩn bị trước, kiểm trước giờ, chuyển máy dự phòng/video; sự cố đã xảy ra (Medplum down + 3 container id và lệnh `docker start`; 429 hạn mức đăng nhập; cổng 5173 bận → 5183 → `E2E_URL`; Docker Desktop chưa mở; kẹt "Mất mạng" → F5).

**Cập nhật tài liệu hiện trạng:** `README.md` (mục "Giới hạn" + bước 5 walkthrough + bảng Kiểm thử + dòng lỗi mode-loss), `docs/ke-hoach-trien-khai.md` (5.7 dòng T-TELE, 5.9 dòng M0-6 + đoạn narrative "M0-6"). `Scope.tsx`/`visit.mjs` đã thuộc deliverable 3. `DemoBanner.tsx`: **không đổi** — dải nhãn đã nói "Dữ liệu hoàn toàn là giả"; thêm M0-1 vào đó sẽ phá các assert đã có trong `visit.mjs` phân tích dải nhãn, nên nhãn M0-1 đặt ở Metrics + Scope (có bài e2e riêng) là đủ và đúng chỗ.

## Lệnh đã chạy và kết quả (thật)

Trước khi chạy: `pnpm install` ở worktree (9 project; `services/bff` ban đầu thiếu `tsc` vì chưa cài — sau `install` thì đủ).

### 1. Typecheck — XANH
`pnpm typecheck` (từ worktree) → tất cả 9 project `Done`, exit 0.

### 2. Unit test — XANH
`pnpm test` (từ worktree) → exit 0. Trong đó:
- `apps/clinic-web`: 14 test files, **212 test** passed.
- `services/bff`: 10 test files, **128 test** passed (unit).
- Các gói khác (model/catalogs/rules/clinical/print/trial) passed.
`pnpm --filter @phongmach/clinic-web test` chạy lại riêng sau khi khôi phục nhãn: 212 passed, exit 0.

### 3. Bài diễn tập tự động trên `:8081` — XANH (bề mặt B)
`pnpm demo:rehearsal` (E2E_URL để mặc định `http://localhost:8081`) → **13/13 nhịp xanh**, exit 0. Thời lượng từng nhịp in ra; tổng ~3,3–3,6 giây. Trích:
```
✓  1. hai phòng khám demo sẵn sàng: noi-tong-quat (3 người dùng), nhi (2 người dùng)  (181 ms)
✓  2. tiếp đón: tìm "nguyen van" ra 9 kết quả phân biệt được  (583 ms)
✓  3. tiếp đón: tìm 4 số cuối "5678" hoạt động (intent=phone-fragment, 4 kết quả)  (101 ms)
✓  4. hàng chờ Nội hôm nay: 6 ca trộn trạng thái (1 đang khám, 3 chờ, 2 xong)  (409 ms)
✓  5. màn hình chờ hiện số thứ tự, không lộ họ tên bệnh nhân  (51 ms)
✓  6. ngoại tuyến: tắt mạng trình duyệt → "Mất mạng"; bật lại → tự về "Có mạng" (không kẹt)  (120 ms)
✓  7. liên thông: cổng đơn thuốc quốc gia MÔ PHỎNG hiện nhãn + trạng thái  (556 ms)
   ⓘ nhãn "metrics-demo-note" chưa có trên bản demo :8081 (nhãn thuộc bản build từ worktree; bề mặt A kiểm riêng)
✓  8. Thời gian khám phòng Nội (14 ngày): 20 lượt, p50 58s / p90 110s (số từ dữ liệu demo mô phỏng, M0-1 chưa đo)  (150 ms)
✓  9. nhật ký truy cập phòng Nội: 100 dòng, không lộ tên bệnh nhân/thuốc  (171 ms)
✓ 10. trang "Phạm vi": nêu rõ phần thật / mô phỏng (chữ ký số, cổng đơn thuốc) / chưa làm  (103 ms)
✓ 11. cách ly đa tenant: phòng Nhi có hàng chờ 6 ca riêng, Metrics 13 lượt riêng, không thấy dữ liệu phòng Nội  (640 ms)
✓ 12. dọn xong: hàng chờ demo giữ nguyên thứ tự và trạng thái như trước khi chạy  (221 ms)
✓ 13. không có lỗi nào trong console của trình duyệt  (0 ms)
Đạt 13/13 nhịp. Tổng thời lượng: 3289 ms (3.3 giây).
```
> Lưu ý quan trọng cho người chạy lại: driver tôn trọng `E2E_URL`/`BASE` (theo đề bài). Nếu shell còn `E2E_URL` trỏ nơi khác (ví dụ bản preview `:4173` dùng cho bề mặt A), `pnpm demo:rehearsal` sẽ chạy vào đó và assert "6 ca" có thể đỏ. Xóa `E2E_URL` để dùng `:8081`. Đây là hành vi đúng (ghi đè có chủ đích), không phải lỗi driver.

### 4. Chế độ quay video — QUAY ĐƯỢC THẬT
`RECORD_VIDEO=1 pnpm demo:rehearsal` → 13/13 nhịp xanh, in đường dẫn:
```
🎬 Video bản chạy thật (đi hết kịch bản): …\apps\clinic-web\e2e\video\page@….webm   (~610 KB)
```
chrome-headless-shell của Playwright **ghi được video** trong môi trường này. File nằm trong thư mục đã gitignore (không commit).

### 5. Nhãn trung thực + phép thử ngược — XANH, và đỏ-khi-gỡ (bề mặt A)
Dựng bề mặt A từ worktree (vì image `:8081` không có mã mới): `pnpm seed` (SEED_PATIENTS=20, tạo 2 phòng khám demo mới trong Medplum), `pnpm --filter @phongmach/clinic-web build`, chạy BFF worktree (`DEMO_AUTH=1`, cổng 8110) và `preview` (cổng 4173, truy cập qua `http://localhost:4173`), rồi `E2E_URL=http://localhost:4173 pnpm --filter @phongmach/clinic-web e2e:visit`.
- **Bản đủ nhãn:** 25/25 bước xanh, exit 0 — gồm bước 20 (assert `metrics-demo-note` chứa "mô phỏng" + "M0-1") và bước 23 (assert đúng một dòng `/M0-1/`+`/chưa đo/` trong `missing` của trang Phạm vi).
- **Phép thử ngược — bỏ nhãn Metrics:** tạm xóa dòng `metrics-demo-note` khỏi `Metrics.tsx`, build lại, `e2e:visit` → **ĐỎ đúng chỗ**: `locator.innerText: Timeout … waiting for getByTestId('metrics-demo-note')` tại `visit.mjs:363`.
- **Phép thử ngược — bỏ dòng Scope M0-1:** khôi phục nhãn Metrics, tạm xóa dòng M0-1 khỏi mảng `MISSING` của `Scope.tsx`, build lại, `e2e:visit` → **ĐỎ đúng chỗ**: `ERR_ASSERTION actual 0, expected 1` tại `visit.mjs:401` (đếm dòng M0-1).
- **Khôi phục cả hai nhãn**, build lại, `e2e:visit` → 25/25 xanh lại.
Cả hai nhãn hiện đang ở trạng thái **đã khôi phục** trong mã nguồn.

## Dọn dẹp

- Dừng BFF (8110) và preview (4173) nền bằng PID của tiến trình giữ cổng (không dùng `pkill -f` theo mẫu chữ).
- Dọn hàng chờ demo đầu+cuối bài diễn tập; đã kiểm Nội vẫn 6 ca đúng thứ tự.
- Hai phòng khám demo seed cho bề mặt A là Project MỚI trong Medplum (như các phòng khám trial để lại); không đụng hai phòng khám demo của `:8081`, không đụng volume Medplum.
- `git status` chỉ gồm các file deliverable (xem dưới); video/screenshots/`.demo-tenants.json` đều gitignore (`!!`), không bị theo dõi.

## File thay đổi (git status --short)
```
 M .gitignore                                     (thêm e2e/video/ vào ignore)
 M README.md
 M apps/clinic-web/e2e/visit.mjs
 M apps/clinic-web/package.json                   (thêm script e2e:demo)
 M apps/clinic-web/src/components/Metrics.tsx     (một dòng nhãn)
 M apps/clinic-web/src/components/Scope.tsx       (một dòng MISSING)
 M docs/ke-hoach-trien-khai.md
 M package.json                                   (thêm script demo:rehearsal)
?? apps/clinic-web/e2e/demo-rehearsal.mjs
?? docs/kich-ban-trinh-dien.md
```

## Không làm (theo yêu cầu)
- Không merge/rebase/push.
- Không sửa lỗi mode-loss "Mất mạng không tự thoát" (thuộc nhánh khác); chỉ né và ghi trong kịch bản.
- Không đổi cách Metrics lấy dữ liệu (giữ `usePoll(() => api.metrics…)`), chỉ thêm dòng nhãn.
- Không `docker compose down -v`, không recreate container `phongmach-medplum`.

---

# Xác minh lần cuối (chạy lại THẬT trước khi commit)

Lần chạy này do bước xác minh cuối thực hiện trên đúng worktree, mọi lệnh chạy thật (không chỉ đọc code).

## Bất biến container Medplum — KHÔNG recreate

| Thời điểm | medplum-server | postgres | redis | healthcheck |
|---|---|---|---|---|
| TRƯỚC | `6bdd98a57bb8` Up | `396bce70e6ed` Up (healthy) | `75c24bc8cbaf` Up (healthy) | `{"ok":true}` |
| SAU | `6bdd98a57bb8` Up | `396bce70e6ed` Up (healthy) | `75c24bc8cbaf` Up (healthy) | `{"ok":true}` |

Ba id GIỮ NGUYÊN, vẫn chạy → không recreate. Không chạy `docker compose up/down` cho project `phongmach-medplum`. (Container một lần `phongmach-medplum-init-data-1` = `3900d84905e5` ở trạng thái `Exited (0)` từ lúc dựng — bình thường, không phải một trong ba.)

## 1. `pnpm typecheck` — XANH
Tất cả 9 project `Done`, exit 0.

## 2. `pnpm test` — XANH
Exit 0. clinic-web **212 passed** (14 file), bff **128 passed** (10 file), và các gói: model 54, catalogs 16, rules 27, clinical 83, print 4, trial 13.

## 3. Bài diễn tập `pnpm demo:rehearsal` trên `:8081` — chạy THẬT HAI LẦN (tiêu chí 5.3 "diễn tập hai lần")

Cả hai lần **13/13 nhịp xanh**, exit 0. Thời lượng từng nhịp (ms):

| Nhịp | Mô tả | Lần 1 | Lần 2 |
|---|---|---|---|
| 1 | hai phòng khám demo sẵn sàng | 238 | 164 |
| 2 | tiếp đón: tìm "nguyen van" → 9 kết quả | 759 | 677 |
| 3 | tìm 4 số cuối "5678" (phone-fragment, 4 kết quả) | 101 | 95 |
| 4 | hàng chờ Nội 6 ca (1 khám, 3 chờ, 2 xong) | 406 | 387 |
| 5 | màn hình chờ không lộ họ tên | 67 | 35 |
| 6 | ngoại tuyến: tắt mạng → "Mất mạng"; bật lại → tự về "Có mạng" | 346 | 127 |
| 7 | liên thông: cổng quốc gia MÔ PHỎNG có nhãn + trạng thái | 566 | 572 |
| 8 | Thời gian khám Nội 14 ngày: 20 lượt, p50 58s / p90 110s | 145 | 172 |
| 9 | nhật ký Nội 100 dòng, không lộ tên/thuốc | 156 | 244 |
| 10 | trang "Phạm vi" (thật/mô phỏng/chưa làm) | 150 | 145 |
| 11 | cách ly đa tenant: Nhi 6 ca riêng, Metrics 13 lượt riêng | 643 | 684 |
| 12 | dọn xong: hàng chờ demo không đổi | 199 | 199 |
| 13 | không có lỗi console | 1 | 0 |
| **Tổng** | | **3777 ms (3.8s)** | **3503 ms (3.5s)** |

Nhịp 7 (Metrics) in dòng ⓘ: nhãn `metrics-demo-note` chưa có trên bản demo `:8081` (bản build cũ từ repo gốc); assert mềm ở đây là đúng, nhãn kiểm cứng ở bề mặt A (mục 5).

## 4. Phép thử ngược cho bài diễn tập (mutation testing)

Tạm đổi assert nhịp 4 trong `demo-rehearsal.mjs` từ `states.length === 6` thành `=== 99`, chạy `pnpm demo:rehearsal`:
- **ĐỎ đúng nhịp 4**: in `✗ Hỏng ở nhịp 4`, `AssertionError … 6 !== 99` (actual 6, expected 99) tại `demo-rehearsal.mjs:142`, exit 1.
- Hoàn tác lại `=== 6`, chạy lại → **13/13 xanh** (tổng 3422 ms), exit 0.
→ Assert theo nhịp có hiệu lực, nêu đúng tên/thứ tự nhịp hỏng. File đã về nguyên trạng (git không thấy diff ngoài dự kiến).

## 5. Phép thử ngược cho nhãn trung thực — **bề mặt A (bản build từ worktree)**

Dựng bề mặt A từ worktree (KHÔNG dùng image `:8081`, vì image build từ repo gốc không có mã mới):
`SEED_PATIENTS=20 pnpm seed` (2 phòng khám demo trong Medplum thật) → `pnpm --filter @phongmach/clinic-web build` → BFF `DEMO_AUTH=1` cổng 8110 (nền) + `vite preview` cổng 4173 (nền, truy cập qua `http://localhost:4173`) → `E2E_URL=http://localhost:4173 pnpm --filter @phongmach/clinic-web e2e:visit`.

- **Bản đủ nhãn (baseline):** **25/25 bước xanh**, exit 0 — gồm bước 20 (assert `metrics-demo-note` khớp /mô phỏng/ + /M0-1/) và bước 23 (assert đúng một dòng /M0-1/ + /chưa đo/ trong khối "Chưa làm ở M0").
- **Bỏ nhãn Metrics:** tạm xóa dòng `metrics-demo-note` khỏi `Metrics.tsx`, build lại, chạy `e2e:visit` → **ĐỎ đúng bước 20**: `locator.innerText: Timeout 30000ms … waiting for getByTestId('metrics-demo-note')` tại `visit.mjs:363`, exit 1.
- **Khôi phục nhãn**, build lại, chạy `e2e:visit` → **25/25 xanh lại**, exit 0.

Bề mặt dùng: bản build từ worktree qua `vite preview` (4173) + BFF (8110) + Medplum seed — KHÔNG phải demo `:8081`. Nhãn ở trạng thái đã khôi phục (diff `Metrics.tsx` = +1 dòng).

## 6. Video dự phòng — QUAY ĐƯỢC THẬT

`RECORD_VIDEO=1 pnpm demo:rehearsal` (trên `:8081`) → 13/13 nhịp xanh, in đường dẫn `.webm` thật, ví dụ:
`apps\clinic-web\e2e\video\page@68c68806b7add10a5411efabb0e2cc3a.webm` (~570 KB; một lần khác ~625 KB).
chrome-headless-shell của Playwright **ghi được video** trong môi trường này. File nằm trong `apps/clinic-web/e2e/video/` đã gitignore → KHÔNG commit; doc tham chiếu theo đường dẫn (nhị phân lớn giữ làm artifact cục bộ). Không có hạng mục nào bị môi trường chặn.

## 7. Dọn dẹp

- Dừng BFF (8110) và preview (4173) nền theo PID giữ cổng (không `pkill -f` theo mẫu chữ).
- Để demo `:8081` chạy tiếp (không `docker compose down -v`).
- Hai phòng khám demo seed cho bề mặt A là Project trong Medplum (như phòng khám trial để lại); không đụng volume, không recreate container.
- Secret không commit: `services/bff/.demo-tenants.json`, `services/bff/.data/audit.ndjson`, video, screenshots — đều `git check-ignore` xác nhận bị bỏ qua.
