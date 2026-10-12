# Kế hoạch M0-6 — "Ổn định khi trình diễn"

Worktree (TUYỆT ĐỐI, mọi lệnh/ghi file nhắm vào đây):
`d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\m0-6-demo-rehearsal`
Nhánh `feat/m0-6-demo-rehearsal` nền `ff28ea9` (feat/demo-rich-seed, có bản sửa seed 409/40001). KHÔNG tạo worktree mới. KHÔNG đụng `.worktrees/off8-sign-print`, `trial1-seed-data`, `trial2-ui-v02`.

Loop review dừng khi `.agents/tasks/m0-6-review.json` có `verdict` = `APPROVED`.

## Hai bề mặt kiểm chứng (QUAN TRỌNG — đừng lẫn)

- **Bề mặt A — bản build từ worktree (vite preview):** dùng cho phép thử nhãn trung thực (yêu cầu 3). Nhãn Metrics (a) và dòng Scope (b) là **mã nguồn mới**, chỉ hiện trên bản build dựng TỪ worktree. KHÔNG dùng image demo `:8081` cho việc này — image đó build từ checkout ở repo gốc, không có thay đổi của worktree.
- **Bề mặt B — demo Docker đang chạy ở `:8081` (chỉ đọc):** dùng cho bài diễn tập tự động (yêu cầu 4). Nó chỉ *lái* ứng dụng đã dựng sẵn, không cần mã nguồn mới baked in. Dữ liệu demo (2 tenant, hàng chờ 6 ca trộn trạng thái, Metrics, Audit) đã có để assert.

Hệ quả: bài e2e nhãn trung thực chạy qua harness e2e sẵn có của clinic-web (dev server `:5173`/`:5183` hoặc preview từ worktree, đặt `E2E_URL` nếu cổng khác), KHÔNG qua `:8081`. Bài diễn tập chạy với `E2E_URL=http://localhost:8081`.

## Thứ tự công việc

- [ ] 1. Thêm nhãn trung thực vào `apps/clinic-web/src/components/Metrics.tsx`.
      Thêm MỘT dòng `<p>` ngắn (ví dụ `data-testid="metrics-demo-note"`) ngay dưới đoạn `<p className="muted">…TL34 B.5…</p>` hiện có: nói rõ số đang xem tính từ **dữ liệu demo mô phỏng**, KHÔNG phải số đo M0-1 với bác sĩ thật. TỐI THIỂU: chỉ thêm dòng text, KHÔNG đổi `usePoll(() => api.metrics…)` hay cách lấy dữ liệu (nhánh sửa lỗi "Mất mạng" sẽ đổi chỗ đó sang `client.call`; giữ nhỏ để không xung đột).
      Files: `apps/clinic-web/src/components/Metrics.tsx`
      Verify: `pnpm --filter @phongmach/clinic-web typecheck` qua.

- [ ] 2. Thêm dòng M0-1 vào mảng `MISSING` của `apps/clinic-web/src/components/Scope.tsx`.
      Thêm đúng một mục nói: M0-1 (đo thời gian mở hồ sơ đến in đơn với 3 bác sĩ thật, mỗi người ≥10 lượt) **chưa đo**. Đặt text sao cho bài e2e match được (xem bước 3). Giữ các dòng MISSING cũ nguyên vẹn.
      Files: `apps/clinic-web/src/components/Scope.tsx`
      Verify: `pnpm --filter @phongmach/clinic-web typecheck` qua.

- [ ] 3. Thêm bước kiểm e2e cho nhãn (bước 1) và dòng (bước 2) vào phần trang "Phạm vi" của `apps/clinic-web/e2e/visit.mjs` (quanh dòng 387-421, sau khối `scopeBlock`/`missing`).
      Hai assert: (a) `page.getByTestId('metrics-demo-note')` hiện và chứa chữ "mô phỏng"/"demo" khi mở tab Thời gian khám (tab-metrics); (b) mảng `missing` của trang Phạm vi có đúng một dòng khớp `/M0-1/` và `/chưa đo/`. Dùng `getByTestId`/`eventually`, KHÔNG `page.waitForFunction` với hàm async.
      Files: `apps/clinic-web/e2e/visit.mjs`
      Verify (bề mặt A): dựng bản build từ worktree rồi chạy bài — `pnpm --filter @phongmach/clinic-web build` rồi `pnpm --filter @phongmach/clinic-web preview` (cổng 4173; nếu bận đặt `PREVIEW_PORT`), rồi `E2E_URL=http://127.0.0.1:4173 pnpm --filter @phongmach/clinic-web e2e:visit`. Bài qua, hai assert mới xanh. Cần stack Medplum + seed đang chạy.

- [ ] 4. Phép thử ngược (chứng minh bước kiểm có hiệu lực).
      Tạm bỏ dòng nhãn ở Metrics.tsx (và riêng lượt khác, bỏ dòng M0-1 ở Scope.tsx), dựng lại, chạy `e2e:visit`, xác nhận bài ĐỎ ĐÚNG ở bước 3 (nêu tên assert hỏng). Khôi phục cả hai dòng, dựng lại, bài xanh. Ghi kết quả đỏ→xanh vào `findings` của review.
      Files: không commit thay đổi tạm (chỉ chứng minh).
      Verify: lần bỏ nhãn → `e2e:visit` thoát mã khác 0 ở đúng assert; lần khôi phục → xanh.

- [ ] 5. Viết bài diễn tập tự động `apps/clinic-web/e2e/demo-rehearsal.mjs` theo khuôn `trial-rehearsal.mjs`.
      Dùng `chromiumPath()` từ `./browser.mjs`; `BASE = process.env.E2E_URL ?? 'http://localhost:8081'`; helper `eventually(() => page.evaluate(async () => …))` (KHÔNG `waitForFunction` async); mỗi nhịp một `ok(msg)` kèm thời lượng; bắt `console`/`pageerror`; in tổng thời gian; khi hỏng nêu TÊN nhịp hỏng + chụp màn hình.
      Đăng nhập: `page.goto`, click `login-<userId>` (hoặc POST `/api/session {tenant,userId}` cho các assert chỉ-API). Danh sách tenant/user: `GET /api/session/demo-users`.
      CHỈ ĐỌC + tự dọn: gọi `resetQueue()` (sao khuôn từ `visit.mjs:40`) ở ĐẦU và CUỐI. KHÔNG tạo/ký/cấp-số vào hai phòng khám demo (chỉ đăng nhập, mở màn, tìm, xem hàng chờ/Metrics/Audit — dữ liệu trộn trạng thái đã có sẵn để assert).
      Assert theo nhịp (dùng KỲ VỌNG đã đo): 2 tenant `noi-tong-quat`+`nhi` từ demo-users; hàng chờ hôm nay 6 ca/phòng trộn trạng thái (1 đang khám, 3 chờ, 2 xong) qua `GET /api/queue`; Metrics `GET /api/metrics/visits?days=1` phòng Nội ~12 lượt (p50~57s/p90~116s), Nhi ~13 lượt — assert mềm (số lượt > 0, có p50/p90, có dòng tổng), KHÔNG chốt cứng giá trị giây để tránh giòn; Audit `GET /api/audit?limit=N` Nội ~50 dòng/Nhi ~36 dòng (assert > 0 và là mảng); tìm "nguyen van" ra nhiều kết quả phân biệt được (search-status "N kết quả", N≥2); tìm 4 số cuối ra kết quả.
      Nhịp ngoại tuyến (nếu tự động hóa): `context.setOffline(true)` rồi `setOffline(false)`, KHÔNG `route.abort` (route.abort giữ Wi-Fi còn → ứng dụng kẹt "Mất mạng" không thoát; xem báo cáo điều tra). Chờ huy hiệu về `[data-testid="sync-status"][data-online="true"]` bằng `eventually`.
      Files: `apps/clinic-web/e2e/demo-rehearsal.mjs`
      Verify (bề mặt B): `E2E_URL=http://localhost:8081 node apps/clinic-web/e2e/demo-rehearsal.mjs` — mọi nhịp xanh, in tổng thời gian, hàng chờ demo không đổi thứ tự (resetQueue đầu+cuối).

- [ ] 6. Thêm script `demo:rehearsal`.
      Trong `package.json` gốc (worktree): `"demo:rehearsal": "E2E_URL=http://localhost:8081 node apps/clinic-web/e2e/demo-rehearsal.mjs"` (hoặc trỏ qua `pnpm --filter @phongmach/clinic-web` + script `e2e:demo` trong `apps/clinic-web/package.json`, theo đúng khuôn `e2e:trial`). Chọn một cách, nhất quán với các script trial sẵn có.
      Files: `package.json` (gốc), và/hoặc `apps/clinic-web/package.json`
      Verify: `pnpm demo:rehearsal` chạy đúng bài ở bước 5 với `:8081`.

- [ ] 7. Chế độ quay video dự phòng trong bài diễn tập.
      Thêm cờ (ví dụ biến môi trường `RECORD_VIDEO=1` hoặc tham số) để `browser.newContext({ recordVideo: { dir } })` quay bản chạy THẬT đi hết kịch bản; lưu file, IN đường dẫn file ra stdout. Nếu môi trường không quay được (chrome-headless-shell có thể không hỗ trợ ghi video), BẮT lỗi và ghi trung thực trong doc rằng cần quay tay bằng công cụ ngoài — KHÔNG giả vờ đã quay.
      Files: `apps/clinic-web/e2e/demo-rehearsal.mjs`
      Verify: `RECORD_VIDEO=1 pnpm demo:rehearsal` tạo file video và in đường dẫn, HOẶC in thông báo không quay được (ghi lại kết quả thực tế vào findings).

- [ ] 8. Viết kịch bản trình diễn `docs/kich-ban-trinh-dien.md` (tiếng Việt, ~10 phút, chia theo phút).
      Nền: README mục "Đi qua kịch bản trình diễn" (bước 1-5) + "Giới hạn". ĐỪNG viết lại từ đầu, bám README. Mỗi nhịp: ai nói gì / mở màn nào (tab nào) / bấm gì / số nào hiện ra (lấy từ KỲ VỌNG đã đo) / một câu trả lời sẵn cho câu hỏi nhà đầu tư dễ hỏi nhất ở nhịp đó.
      Luồng lõi: tiếp đón → hàng chờ → khám một trang → kê đơn có quy tắc (cảnh báo dị ứng/trùng hoạt chất, ghi lý do) → in A5 có QR → liên thông; CỘNG một nhịp ngoại tuyến và một nhịp "Thời gian khám / Nhật ký truy cập".
      BẮT BUỘC nêu rõ nhịp MÔ PHỎNG (chữ ký số, cổng đơn thuốc quốc gia, Zalo) kèm **câu nói nguyên văn** của người trình diễn để không ai hiểu nhầm là tích hợp thật.
      Nhịp "Thời gian khám": người trình diễn phải nói rõ **con số p50/p90 tính từ dữ liệu demo mô phỏng, M0-1 với 3 bác sĩ thật CHƯA ĐO** (khớp nhãn bước 1 và dòng Scope bước 2).
      Files: `docs/kich-ban-trinh-dien.md`
      Verify: doc tồn tại, có đủ các nhịp trên; chạy `pnpm demo:rehearsal` để xác nhận mọi nhịp doc nêu đều lái được trên demo.

- [ ] 9. Trong doc (mục con của bước 8): cách ngắt mạng ở nhịp ngoại tuyến + xử lý sự cố.
      Nêu RÕ: ngắt mạng CHỈ bằng **tắt Wi-Fi** hoặc **DevTools → Network → Offline** (hai cách này phát sự kiện offline/online của trình duyệt nên bật lại thoát bình thường, KHÔNG dính lỗi). TUYỆT ĐỐI KHÔNG ngắt bằng dừng container BFF/demo hay chặn cổng (giữ Wi-Fi còn, máy chủ mất, trình duyệt không phát sự kiện → kẹt "Mất mạng" không nút thoát — xem `.agents/tasks/dieu-tra-che-do-mat-mang.md` ở repo gốc).
      Mục xử lý sự cố: nếu màn trên kẹt "Mất mạng" dù mạng đã ổn (Wi-Fi hội trường chập một nhịp), cách thoát là **F5** (~5 ms); người trình diễn phải biết TRƯỚC. KHÔNG sửa lỗi này ở nhánh này (thuộc nhánh khác), chỉ né và ghi.
      Files: `docs/kich-ban-trinh-dien.md`
      Verify: doc chứa cả ba điều (tắt Wi-Fi/DevTools, cấm dừng container, F5 thoát).

- [ ] 10. Trong doc (mục con của bước 8): checklist máy dự phòng.
      Chuẩn bị trước, kiểm tra trước giờ diễn, quy trình chuyển sang máy dự phòng / dùng video. Liệt kê các sự cố ĐÃ xảy ra kèm cách xử lý: Medplum down (`docker start <id 3 container>`, TUYỆT ĐỐI KHÔNG `docker compose up/down`, không đụng volume — ghi 3 id `6bdd98a57bb8`/`396bce70e6ed`/`75c24bc8cbaf`); hạn mức đăng nhập Medplum 5 lần/phút theo IP (gặp 429 chờ 1 phút, không phải lỗi mã); cổng 5173 bận → web chạy 5183 → e2e cần `E2E_URL`; Docker Desktop chưa mở; thanh trên kẹt "Mất mạng" → F5. Dẫn chiếu đường dẫn video dự phòng (bước 7).
      Files: `docs/kich-ban-trinh-dien.md`
      Verify: doc chứa checklist với các sự cố trên.

## Kiểm chứng tổng khi xong

1. `pnpm --filter @phongmach/clinic-web typecheck` (hoặc `pnpm typecheck`) qua.
2. `pnpm --filter @phongmach/clinic-web test` qua (unit, không cần Medplum).
3. Bề mặt A: build worktree + preview + `E2E_URL=…preview… pnpm --filter @phongmach/clinic-web e2e:visit` qua, gồm hai assert nhãn mới; phép thử ngược (bước 4) đã chứng minh đỏ→xanh.
4. Bề mặt B: `pnpm demo:rehearsal` (demo `:8081` đang chạy) — mọi nhịp xanh, in tổng thời gian, hàng chờ demo không đổi.
5. `docs/kich-ban-trinh-dien.md` đủ 10 nhịp, nhãn mô phỏng, cách ngắt mạng, F5, checklist máy dự phòng, đường dẫn video (hoặc ghi trung thực nếu không quay được).

## Ghi chú môi trường (đọc trước khi chạy lệnh)

- Windows + Git Bash cho shell script; demo chạy bằng `docker compose -p phongmach-demo -f infra/demo/docker-compose.yml up -d --build` (phục vụ `:8081`). Với project `phongmach-demo` thì `up -d --build` ĐƯỢC; với `phongmach-medplum` chỉ `docker start`, không bao giờ `compose up/down`.
- cwd mặc định của lệnh là repo gốc, KHÔNG phải worktree — mọi lệnh phải nhắm đường dẫn tuyệt đối của worktree (dùng `cwd` hoặc `--filter` chạy từ worktree root).
- Chromium: chrome-headless-shell của Playwright qua `chromiumPath()`; đặt `CHROMIUM_PATH` nếu thiếu, cài bằng `pnpm --filter @phongmach/clinic-web exec playwright-core install chromium-headless-shell`.
- Không commit secrets (`.demo-tenants.json`, `infra/medplum/.env`). KHÔNG `pkill -f` theo mẫu chữ. KHÔNG `git reset --hard`/`push --force`.
- Bất biến: BFF là lớp duy nhất gọi Medplum; web không import `@medplum/*`. Mọi mô phỏng có nhãn + liệt kê ở Scope. Không PII trong log. Không `window.print()` thẳng.
