# M0-6 rebase

- Worktree: `D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\m0-6-demo-rehearsal`, nhánh `feat/m0-6-demo-rehearsal`.
- Trước rebase: `main` cục bộ (3c86045) tụt sau `origin/main` (2bd557f) 8 commit (T-IDP, seed, AUTH_MODE=demo cho Docker demo). Đã `git merge --ff-only origin/main` cho `main` (không mất gì). Rebase lên main = 2bd557f.
- Kết quả: `merge-base --is-ancestor main HEAD` OK. `git log main..HEAD`: `13fdf83 feat: M0-6 ổn định khi trình diễn`. Ba commit seed của nhánh (6efb0a3, e957a73, ff28ea9) đã tương đương nội dung trên main nên git bỏ qua khi rebase.
- Xung đột (1 commit, 5 tệp) và cách giải:
  - `.gitignore`: giữ cả hai (main: `.worktrees/`, `package-lock.json`; nhánh: `apps/clinic-web/e2e/video/`).
  - `apps/clinic-web/package.json`: giữ script `e2e:a11y` của main, thêm `e2e:demo`.
  - `Scope.tsx`: giữ dòng "Ngoại tuyến, phần chưa có" của main (bản mới hơn), thêm dòng M0-1 của nhánh.
  - `README.md` (mục Giới hạn): giữ nguyên khối của main. BỎ đoạn lỗi đã biết của nhánh vì đã cũ (OFF-8, "Mất mạng không tự thoát"; main đã có dò `/api/health` mỗi ~12 giây). Các phần không xung đột của nhánh (con trỏ tới `docs/kich-ban-trinh-dien.md`, lệnh `pnpm demo:rehearsal`, dòng M0-1 chưa đo) vẫn có.
  - `docs/ke-hoach-trien-khai.md` (bảng 5.9): dòng M0-6 lấy của nhánh ("Xong phần code"), dòng T6 giữ của main (đã xanh 100/100).
- Cần xem lại ở bước sau: `docs/kich-ban-trinh-dien.md`, đoạn "M0-6" trong kế hoạch và `.agents/tasks/m0-6-*` vẫn nhắc lỗi "Mất mạng không tự thoát", cách né bằng F5 và `dieu-tra-che-do-mat-mang.md`. Có thể đã lạc hậu so với main; kiểm bằng cách chạy. `demo-rehearsal.mjs` chạy trên demo Docker `:8081`; đề bài yêu cầu chạy trên bản build.
- Chưa chạy typecheck/test/e2e ở bước này. Chưa đẩy nhánh.

## 11.2: lấy ở đâu
Mục 11 KHÔNG có trong `docs/ke-hoach-trien-khai.md` của `main`/`origin/main` (tài liệu dừng ở mục 10). Mục 11 chỉ có ở commit `1a5ba3f` (nhánh `claude/workflow-review-app-roadmap-78129f`, `origin/...` cùng tên), chưa vào main. Đọc bằng `git show 1a5ba3f:docs/ke-hoach-trien-khai.md`. Báo chủ dự án.

## 11.2 có yêu cầu đẩy không?
Không nêu "đẩy" nhánh một cách rõ ràng, nhưng mục 3 trong 11.1 và quy tắc 8, 10 đòi mở PR. Theo chỉ dẫn của bước này: không đẩy, để cục bộ.

## Quy tắc 11.2 bước sau phải theo
1. Nhánh từ `origin/main`, tên `feat/<mã-việc>`; xem worktree `.worktrees/` có nhánh chưa đẩy sửa cùng tệp.
2. Thiếu "Đầu vào cần có trước": dừng, không bịa.
3. Chức năng mới: unit cho hàm thuần, integration cho đường qua BFF, một e2e cho luồng chính. Sửa lỗi: bài tái hiện ĐỎ trên main trước.
4. Đột biến: mỗi chốt an toàn dữ liệu có ≥1 bài ĐỎ khi gỡ; ghi danh sách vào mô tả PR.
5. Bất biến: web không import `@medplum/*`; tenant từ phiên; nhật ký ghi trước, không PII; ghi nhiều bản ghi chạy lại được, không dựa transaction (F11); mô phỏng có nhãn và đúng nhóm ở trang "Phạm vi".
6. Xanh: `pnpm typecheck`, `pnpm test`, `pnpm --filter @phongmach/bff test:integration`, `pnpm e2e` (với `E2E_URL` từ `infra/dev-up.sh`); đụng ngoại tuyến thì thêm `pnpm e2e:cycles` và ghi hạt giống. Dùng Git Bash.
7. Tài liệu: cập nhật `trang-thai-chuc-nang.md` (dòng tương ứng), kế hoạch, `README.md` nếu đổi cách chạy.
8. Tracker (bảng 11.3): đổi M0-6 thành `🔍 Chờ duyệt` + số PR, KHÔNG đánh `✅ DONE`; chạy `python scripts/md-to-docx.py docs/ke-hoach-trien-khai.md trang-thai-chuc-nang.md` và commit hai .docx. (Hai bước này cần mục 11 và `scripts/md-to-docx.py`, hiện chưa có trên main.)
9. Dừng và hỏi khi: đổi lược đồ IndexedDB, đổi nghĩa `clientUuid`, thêm phụ thuộc đáng kể, thiết kế không khớp mã.
10. Mô tả PR tiếng Việt: đã làm gì, đầu ra ĐỎ, đột biến, lệnh đã chạy + kết quả, việc chưa làm/khác prompt.
Tiêu chí xong của M0-6: `pnpm demo:rehearsal` xanh 2 lần liên tiếp trên bản build; README có checklist máy dự phòng (cài đặt, dữ liệu demo, tắt/bật mạng, máy in); video: ghi "chưa có". Không đổi chức năng.
