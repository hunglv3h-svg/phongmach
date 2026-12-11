# M0-6: diễn tập tự động trên bản build, kịch bản 10 phút và checklist máy dự phòng (vòng 2)

Nhánh `feat/m0-6-demo-rehearsal` (3 commit trên `main` = `2bd557f`, trùng `origin/main`) thêm `pnpm demo:rehearsal`: nạp một cặp phòng khám demo tạm, build giao diện, chạy BFF riêng (8114) và `vite preview` (4173), rồi đi hết 7 nhịp của mục 5.3 bằng Chromium thật. Thêm `docs/kich-ban-trinh-dien.md`, mục "Danh sách kiểm tra máy dự phòng" trong README, và hai dòng nhãn trung thực cho số "Thời gian khám" (M0-1 chưa đo). Cả bốn phát hiện của vòng 1 đã được xử lý: chú thích `RECORD_VIDEO`, bốn tệp `.agents/tasks/m0-6-*` cũ và dòng `.gitignore` về video không còn trong diff `main...HEAD`.

Watch for: (1) thân commit `13fdf83` còn mô tả thiết kế cũ (13 nhịp trên :8081, `RECORD_VIDEO`) — [confirmed], không chặn; (2) mục 11.2/11.3, `trang-thai-chuc-nang.md` và `md-to-docx.py` không có trên `main` nên bước tracker/.docx chưa làm — [confirmed], đã được ghi rõ ở `rebase.md` và `verification.md`.

**Verdict**: APPROVED

## High-level view

Nhánh đã dựa trên `main` hiện tại (`merge-base --is-ancestor main HEAD` = 0, `main` = `origin/main` = `2bd557f`), chưa đẩy, cây làm việc sạch, không có tệp bí mật trong diff.

Bài diễn tập nhắm đúng bản build: `infra/demo-rehearsal.mjs` chạy `vite preview` (không phải `vite` dev) ở 4173, bài e2e đi qua cả 7 nhịp của 5.3 và thoát mã 1 khi một bước ném lỗi; script bọc ngoài cũng `fail()` khi mã thoát khác 0. Bằng chứng hai lần xanh liên tiếp (25/25, exit 0) có trong `verification.md`, sau commit cuối, trên cây sạch.

Thay đổi chức năng chỉ gồm hai dòng nhãn (`Metrics.tsx`, `Scope.tsx`) làm nhãn mô phỏng rõ hơn, kèm hai assert trong `visit.mjs`. Không có thay đổi hành vi nào ngoài nhãn, script và tài liệu.

README có checklist máy dự phòng tiếng Việt đủ bốn nhóm (cài đặt, dữ liệu demo, tắt/bật mạng, máy in) và ghi "Video quay sẵn: chưa có". Xung đột đã giải theo quy tắc: nội dung `main` được giữ, phần nhánh được thêm.

<details>
<summary>Issues (4)</summary>

1. **Thân commit `13fdf83` lỗi thời (không chặn, confirmed)** — thân commit nói "13 nhịp ... trên demo :8081", "chế độ RECORD_VIDEO quay bản chạy thật", "Không sửa lỗi mode-loss"; thực tế là 7 nhịp/25 bước trên 4173, không quay video, và lỗi đó đã sửa ở `main`. Nhánh chưa đẩy nên có thể reword trước khi mở PR, hoặc squash khi merge; ít nhất mô tả PR phải ghi đúng.
2. **Chưa có bằng chứng ĐỎ cho assert nhãn ở bước 22/23 của `demo-rehearsal.mjs` (không chặn, confirmed)** — ghi vào mô tả PR theo 11.2 mục 4 như `verification.md` đã nêu; assert tương ứng ở `visit.mjs` được cho là đã thử đỏ ở vòng trước, nhưng bằng chứng đó không nằm trong gói này.
3. **Bước tracker và .docx chưa làm (không chặn, confirmed)** — 11.2 mục 7–8 cần mục 11, `trang-thai-chuc-nang.md`, `scripts/md-to-docx.py` mà `main` không có (chỉ ở `1a5ba3f`). Ghi vào mô tả PR để chủ dự án quyết định.
4. **Định dạng Markdown ở `docs/ke-hoach-trien-khai.md` (không chặn, likely)** — đoạn "**M0-6 (ổn định khi trình diễn)...**" được chèn ngay sau gạch đầu dòng "- **Chờ chủ dự án...**" không có dòng trống, nên trình dựng Markdown có thể coi nó là phần tiếp của mục danh sách. Thêm một dòng trống.

</details>

<details>
<summary>Details</summary>

### Bài diễn tập: bản build, độ phủ 5.3, mã thoát

`infra/demo-rehearsal.mjs` seed hai phòng khám vào `TENANTS_FILE` riêng trong `services/bff/.data/demo-rehearsal`, nên không đụng hai phòng khám demo dùng chung (phù hợp quy ước "không thăm dò trên phòng khám demo"). Script từ chối chạy khi cổng 4173 hoặc 8114 do tiến trình lạ giữ, và chỉ dừng các tiến trình do chính nó sinh ra, đúng quy ước của `dev-up.sh` (không `pkill -f`). Mọi lỗi (seed, build, BFF/web không lên, e2e đỏ) đều đi qua `fail()` → `process.exit(1)`.

Bài e2e có các khối cho nhịp 1–7 theo đúng thứ tự trong 5.3. Hai phần của nhịp 6 và 7 (chi phí hạ tầng theo số đo; thư cam kết, rủi ro, phương án B) không có màn hình trong ứng dụng nên không tự động hóa được; bài in ghi chú rõ điều này, và README/kịch bản cũng nói vậy thay vì giả vờ phủ.

Vệ sinh e2e: không có `waitForFunction`, `waitForTimeout`, `window.print()` hay `route.abort` trong hai tệp mới. Đồng bộ dùng `eventually`/`waitFor` và helper dùng chung `assertOneA5Page`, `lastPrintHtml`, `setOffline`. `setTimeout` duy nhất nằm ở vòng thăm dò sẵn sàng của `infra/demo-rehearsal.mjs`, không phải thời gian khẳng định. Ngắt mạng bằng `context.setOffline`, không dừng container. `resetDemoQueue` chạy ở đầu và trong `finally`.

Kết quả hai lần chạy (`verification.md`): 25/25 bước, exit 0 mỗi lần, ghi `vite preview` ở 4173, cổng giải phóng sau khi chạy. Typecheck và test cũng exit 0. Việc "thoát khác 0 khi hỏng" được kiểm ở vòng 1 và mã bài không đổi từ đó; đọc lại mã xác nhận đường `catch` đặt `process.exitCode = 1`.

### Phạm vi thay đổi chức năng và nhãn mô phỏng

Trong `apps/clinic-web/src` chỉ có hai thay đổi: một thẻ `<p data-testid="metrics-demo-note">` trong `Metrics.tsx` và một dòng trong mảng `MISSING` của `Scope.tsx`. Cả hai là nhãn. `package.json` chỉ thêm hai script. Nhãn mô phỏng của ký số, cổng đơn thuốc và Zalo không bị chạm; bài diễn tập còn khẳng định ba mục này ở khối "Mô phỏng" của trang "Phạm vi" và M0-1 ở khối "Chưa làm". Dòng "Ngoại tuyến, phần chưa có" của `main` trong `Scope.tsx` được giữ.

### Xung đột và nội dung của main

README: đoạn Giới hạn của `main` giữ nguyên, bỏ mô tả lỗi "Mất mạng không tự thoát" của nhánh vì `main` đã có dò `GET /api/health` (xác nhận ở `OfflineProvider.tsx` trên `main`). Bước 5 của walkthrough giữ câu của `main` và thêm câu về nhãn. Kế hoạch: bảng 5.9 lấy dòng M0-6 mới của nhánh (đúng bản chất việc), giữ dòng T6 xanh 100/100 của `main`. Kịch bản `docs/kich-ban-trinh-dien.md` đã cập nhật theo `main` (dò health, nút "Thử kết nối lại", F5 chỉ là dự phòng), không còn nhắc `dieu-tra-che-do-mat-mang` hay `mode-loss`.

### Checklist máy dự phòng và video

README mục "Danh sách kiểm tra máy dự phòng" có bốn nhóm đúng yêu cầu, dạng checkbox, bằng tiếng Việt, khớp ràng buộc môi trường (Git Bash, Node ≥ 22, pnpm 12.8.1, Docker Desktop, `chrome-headless-shell`, 429 theo IP, cổng 5173/5183, không `docker compose down -v`, không `window.print()` trực tiếp). Câu "Video quay sẵn: chưa có" xuất hiện ở README (dòng 138), kịch bản (dòng 119–121, 130) và dòng M0-6 trong kế hoạch. Phần máy in nói rõ bài tự động không kiểm máy in thật.

### Bí mật, đẩy nhánh, commit

Diff không chứa `.env`, `.demo-tenants.json` hay `infra/medplum/config`; ảnh chụp e2e nằm trong thư mục bị `.gitignore`. `.agents/tasks/m0-6-*` và dòng `.gitignore` về video không còn trong `main...HEAD` (thêm rồi gỡ, kết quả ròng bằng không). Không có nhánh `m0-6` trên remote, không có dấu hiệu đẩy hay force. Reflog cho thấy một `commit --amend` trên commit cục bộ chưa đẩy của chính nhánh này, không ảnh hưởng ai. Mục 11.2 không có trên `main`; `rebase.md` đã lấy nội dung từ `1a5ba3f` và áp dụng được những gì áp dụng được (nhánh `feat/<mã>`, không đẩy theo chỉ dẫn, nêu rõ phần chưa làm). Tiền tố commit `feat:`/`chore:` theo phong cách của kho.

</details>

## File map

<details>
<summary>Files changed</summary>

- `infra/demo-rehearsal.mjs` — lệnh `pnpm demo:rehearsal`: seed tạm, build, BFF 8114, `vite preview` 4173, chạy bài e2e, dọn.
- `apps/clinic-web/e2e/demo-rehearsal.mjs` — bài e2e 25 bước đi hết 7 nhịp của 5.3.
- `apps/clinic-web/e2e/visit.mjs` — hai assert khóa nhãn M0-1.
- `apps/clinic-web/src/components/Metrics.tsx`, `Scope.tsx` — nhãn "dữ liệu demo mô phỏng", dòng M0-1 ở "Chưa làm".
- `package.json`, `apps/clinic-web/package.json` — script `demo:rehearsal`, `e2e:demo`.
- `docs/kich-ban-trinh-dien.md` — kịch bản 10 phút, ngắt mạng an toàn, sự cố, checklist.
- `docs/ke-hoach-trien-khai.md` — dòng T-TELE, dòng M0-6, đoạn M0-6.
- `README.md` — danh sách kiểm tra máy dự phòng, lệnh `demo:rehearsal`, nhãn Thời gian khám.

Diff đầy đủ: `git -C .worktrees/m0-6-demo-rehearsal diff main...HEAD`.

</details>
