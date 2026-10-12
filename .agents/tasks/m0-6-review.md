# M0-6 "Ổn định khi trình diễn" — semantic review

Kịch bản trình diễn 10 phút, bài diễn tập tự động trên demo `:8081`, và nhãn trung thực cho số "Thời gian khám". Thay đổi gọn (8 file tracked, 2 file mới), đúng phạm vi M0-6: không sửa lỗi mode-loss "Mất mạng" (thuộc nhánh khác), không đổi cách `Metrics.tsx` lấy dữ liệu, không đụng ba worktree bị cấm.

Watch for: không có finding chặn. Đã kiểm sáu deliverable, nguyên tắc trình diễn trung thực (ba chỗ nhãn), và các bất biến (0 import `@medplum/*` ở web, không `window.print()` thẳng, không `waitForFunction` async trong driver mới, không secret sắp commit, hàng chờ demo tự dọn đầu+cuối). Bằng chứng xác minh của coder (`m0-6-verification.md`) đầy đủ và nhất quán với diff; đã trust theo yêu cầu bước, chỉ spot-check một mục (`chromiumPath` export) để giải nghi ngờ cụ thể.

**Verdict**: APPROVED

## High-level view

Kịch bản `docs/kich-ban-trinh-dien.md` bám README, chia theo phút, phủ đủ luồng lõi (tiếp đón → hàng chờ → khám → kê đơn có quy tắc → in A5+QR → liên thông) cộng nhịp ngoại tuyến và nhịp Thời gian khám/Nhật ký. Ba phần mô phỏng (ký số, cổng quốc gia, Zalo) có câu nói nguyên văn của người trình diễn. Mục "Ngắt mạng an toàn" cấm dừng container, chỉ cho tắt Wi-Fi/DevTools Offline, và ghi F5 là lối thoát khi kẹt — đúng với báo cáo điều tra mode-loss.

Nhãn trung thực xuất hiện đủ ba chỗ: `Metrics.tsx` thêm một dòng `<p data-testid="metrics-demo-note">` và vẫn giữ `usePoll(() => api.metrics…)` nguyên vẹn (không bị viết lại sang `client.call`); `Scope.tsx` thêm đúng một dòng M0-1-chưa-đo vào mảng `MISSING`; doc nói câu đó ở nhịp Thời gian khám. Hai assert mới trong `visit.mjs` khóa cả hai, và phép thử ngược của coder chứng minh chúng ĐỎ đúng vị trí khi gỡ nhãn.

Driver `demo-rehearsal.mjs` khẳng định từng nhịp (không chỉ chạy), in thời lượng mỗi nhịp + tổng, nêu tên nhịp khi hỏng, dùng `context.setOffline` cho nhịp ngoại tuyến (không `route.abort`), `resetQueue()` đầu+cuối và so dấu vân tay hàng chờ để chứng minh không làm hỏng dữ liệu demo. Nhãn Metrics được assert MỀM ở đây (demo `:8081` là bản build cũ không có nhãn) — đúng, vì bề mặt A (`visit.mjs`) mới là nơi kiểm cứng nhãn.

Chế độ `RECORD_VIDEO=1` quay được `.webm` thật trong môi trường này; thư mục `e2e/video/` đã vào `.gitignore` nên không commit nhị phân. Doc ghi trung thực đường dẫn là chỗ điền tay trước buổi, không giả vờ đã có file cố định.

Tài liệu hiện trạng cập nhật đồng bộ: README (Giới hạn + walkthrough bước 5 + bảng Kiểm thử + dòng mode-loss), ke-hoach-trien-khai mục 5.7 (T-TELE) và 5.9 (dòng M0-6 "Xong phần code" + đoạn narrative M0-6).

<details>
<summary>Issues (0 chặn)</summary>

Không có finding chặn. Một ghi chú không chặn ở phần chi tiết (số liệu kỳ vọng trong doc là dải mềm, khác số cứng trong driver — có chủ đích, chống giòn).

</details>

<details>
<summary>Details</summary>

### Deliverable 1 — Kịch bản 10 phút

`docs/kich-ban-trinh-dien.md` tồn tại, tiếng Việt, chia theo phút từ 0:00 đến 10:00. Mỗi nhịp ghi ai nói gì / mở tab nào / bấm gì / số nào hiện (lấy từ bảng "Số liệu kỳ vọng" đã đo) / một câu hỏi nhà đầu tư kèm câu trả lời sẵn. Luồng lõi đủ: tiếp đón+hàng chờ (0:40–2:30), khám một trang + kê đơn có quy tắc với cảnh báo dị ứng/trùng hoạt chất và lý do bắt buộc (2:30–5:00), in A5+QR (5:00–5:40), liên thông (5:40–6:40), ngoại tuyến (6:40–7:40), Thời gian khám + Nhật ký (7:40–9:00), Phạm vi + cách ly đa tenant (9:00–9:40). Ba phần mô phỏng có câu nói nguyên văn in đậm: chữ ký số và Zalo ở nhịp 5:00–5:40, cổng quốc gia ở nhịp 5:40–6:40. Checklist máy dự phòng liệt kê đủ sự cố đã xảy ra: Medplum down với ba container id và lệnh `docker start` (cấm `docker compose up/down`), 429 hạn mức đăng nhập, cổng 5173 bận → 5183 → `E2E_URL`, Docker Desktop chưa mở, kẹt "Mất mạng" → F5.

### Deliverable 2 — Ngắt mạng an toàn + F5

Mục "Ngắt mạng an toàn" nêu đúng cơ chế lỗi (cờ online là AND của `browserOnline` và `sync.online`; hết mục chờ thì không hẹn lượt chạy) và dẫn chiếu `.agents/tasks/dieu-tra-che-do-mat-mang.md`. Chỉ cho ngắt bằng tắt Wi-Fi hoặc DevTools → Network → Offline; TUYỆT ĐỐI KHÔNG dừng container/chặn cổng; kẹt thì F5 (~5 ms). Ghi rõ lỗi KHÔNG sửa ở nhánh này. Khớp đúng ràng buộc đề bài.

### Deliverable 3 — Nhãn trung thực ba chỗ + e2e đỏ-khi-gỡ

`Metrics.tsx` (dòng 31 của diff): thêm `<p className="muted" data-testid="metrics-demo-note">…dữ liệu demo mô phỏng…Mốc nghiệm thu M0-1 (3 bác sĩ thật, mỗi người ≥10 lượt) chưa đo.</p>` ngay dưới đoạn muted hiện có. Diff chỉ `+1` dòng, đoạn `usePoll(() => api.metrics…)` không đổi — đúng ràng buộc "giữ tối thiểu để không xung đột với nhánh sửa mode-loss". Không bị viết lại sang `client.call`.

`Scope.tsx`: thêm đúng một mục đầu mảng `MISSING`: `'M0-1 (đo thời gian mở hồ sơ đến in đơn với 3 bác sĩ thật, mỗi người ≥10 lượt) chưa đo: …'`. Các dòng MISSING cũ giữ nguyên.

`visit.mjs` thêm hai assert: tại khối metrics (`metrics-demo-note.innerText` khớp `/mô phỏng/` và `/M0-1/`) và tại khối scope (`missing.filter(/M0-1/ && /chưa đo/).length === 1`). Dùng `getByTestId`, không `waitForFunction`. Phép thử ngược của coder (ghi trong verification): bỏ nhãn Metrics → ĐỎ tại `visit.mjs:363` (timeout chờ `metrics-demo-note`); bỏ dòng Scope → ĐỎ tại `visit.mjs:401` (`actual 0, expected 1`); khôi phục → 25/25 xanh. Mutation test có hiệu lực, chứng minh được.

Doc nhịp 7:40–9:00 có câu bắt buộc in đậm nói số p50/p90 là từ dữ liệu demo mô phỏng, M0-1 với bác sĩ thật CHƯA ĐO. Ba chỗ nhất quán.

### Deliverable 4 — Driver diễn tập tự động

`demo-rehearsal.mjs`: `BASE = process.env.E2E_URL ?? process.env.BASE ?? 'http://localhost:8081'`. Mỗi nhịp đóng bằng `ok(msg)` in thời lượng `(… ms)`; cuối in tổng `Tổng thời lượng: … ms`. Khối `catch` in `✗ Hỏng ở nhịp N` + lỗi + ảnh chụp — nêu tên/thứ tự nhịp hỏng. `resetQueue()` gọi ở đầu và cuối; `queueFingerprint()` so `before`/`after` để assert hàng chờ demo không đổi. Nhịp ngoại tuyến dùng `context.setOffline(true)`/`setOffline(false)` rồi chờ `sync-status[data-online="true"]` bằng `eventually` — KHÔNG `route.abort`. `chromiumPath()` import từ `./browser.mjs` (đã spot-check: hàm được export ở `browser.mjs:25`). `eventually` dùng vòng lặp polling + `page.evaluate`/getter đồng bộ, không `page.waitForFunction` async. Script `demo:rehearsal` ở `package.json` gốc ủy quyền qua `pnpm --filter @phongmach/clinic-web e2e:demo` (không prefix `E2E_URL=` kiểu bash → an toàn trên PowerShell/Windows), và `e2e:demo` ở `apps/clinic-web/package.json`. resetQueue chỉ dọn `in-exam` của `noi-doctor` có `local.pending` — không đụng dữ liệu demo gốc; bài không tạo/ký/cấp số.

Coder báo 13/13 nhịp xanh trên `:8081`, tổng ~3,3 giây, hàng chờ không đổi (trust theo yêu cầu bước; selector `offline-badge`/`sim-state`/`sim-panel`/`metrics-row`/`scope`/`audit-table` được xác nhận gián tiếp qua lần chạy xanh này).

### Deliverable 5 — Video dự phòng

`RECORD_VIDEO=1` bật `recordVideo` trong `newContext`, đóng context để Playwright flush rồi in đường dẫn `.webm`; nếu không lấy được path thì in cảnh báo trung thực là cần quay tay. Coder xác nhận quay được file thật (~610 KB) trong môi trường này. `.gitignore` thêm `apps/clinic-web/e2e/video/` nên nhị phân không commit. Doc ghi đường dẫn là chỗ điền tay trước buổi — trung thực, không claim giả.

### Deliverable 6 — Tài liệu hiện trạng

README: Giới hạn thêm dòng "Thời gian khám (M0-1) chưa đo", walkthrough bước 5 thêm câu nói rõ số là demo mô phỏng, bảng Kiểm thử thêm dòng `pnpm demo:rehearsal`, dòng lỗi đã-biết thêm cách né mode-loss + F5. ke-hoach-trien-khai: 5.7 (T-TELE) ghi đã có nhãn trung thực + e2e đỏ-khi-gỡ; 5.9 đổi dòng M0-6 từ "Chưa" sang "Xong phần code" và thêm đoạn narrative M0-6 bốn gạch đầu dòng. DemoBanner.tsx cố ý không đổi (tránh phá assert dải nhãn trong visit.mjs) — hợp lý vì nhãn M0-1 đã đủ ở Metrics + Scope.

### Bất biến

0 import `@medplum/*` trong file web thay đổi (Metrics/Scope chỉ import type/api nội bộ). Không `window.print()` thẳng trong driver. Không `page.waitForFunction` async trong `demo-rehearsal.mjs`. Secret (`.demo-tenants.json`, `infra/medplum/.env`) không trong git status; video/screenshot đã gitignore. Hàng chờ demo tự dọn đầu+cuối và assert không đổi. Ba worktree cấm không bị đụng.

### Ghi chú không chặn

Bảng "Số liệu kỳ vọng" trong doc dùng dải mềm (~20 lượt, p50 ~58s) trong khi driver assert mềm (visits > 0, có p50/p90) — có chủ đích chống giòn khi dữ liệu demo seed lại, phù hợp hướng dẫn plan. Không cần sửa.

</details>

<details>
<summary>File map</summary>

- `docs/kich-ban-trinh-dien.md` (mới) — kịch bản 10 phút, ngắt mạng an toàn, checklist máy dự phòng.
- `apps/clinic-web/e2e/demo-rehearsal.mjs` (mới) — driver diễn tập tự động, assert từng nhịp, quay video tùy chọn.
- `apps/clinic-web/src/components/Metrics.tsx` — +1 dòng nhãn `metrics-demo-note`.
- `apps/clinic-web/src/components/Scope.tsx` — +1 dòng M0-1 vào `MISSING`.
- `apps/clinic-web/e2e/visit.mjs` — +2 assert nhãn (metrics + scope).
- `apps/clinic-web/package.json` — script `e2e:demo`.
- `package.json` — script `demo:rehearsal`.
- `.gitignore` — ignore `e2e/video/`.
- `README.md`, `docs/ke-hoach-trien-khai.md` — cập nhật hiện trạng M0-6.

Diff đầy đủ: `git -C d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\m0-6-demo-rehearsal diff` + hai file untracked ở trên.

</details>
