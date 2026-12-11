# M0-6 — bằng chứng kiểm chứng (vòng 2, sau review CHANGES_REQUESTED)
Worktree: `D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\m0-6-demo-rehearsal`, nhánh `feat/m0-6-demo-rehearsal` (chưa đẩy). Windows, Node v22.23.2, pnpm 12.8.1, Medplum 5.2.0 trong Docker Desktop (dùng chung, đang chạy sẵn). Lệnh chạy qua Git Bash (`C:\Program Files\Git\bin\bash.exe`).

## Đã sửa theo review.json
1. `infra/demo-rehearsal.mjs`: xóa dòng chú thích `RECORD_VIDEO=1 pnpm demo:rehearsal ... quay video`. `grep RECORD_VIDEO|recordVideo|.webm` trong `infra/`, `apps/clinic-web/e2e/`, `README.md`, `docs/kich-ban-trinh-dien.md` không còn kết quả.
2. `git rm` bốn tệp `.agents/tasks/m0-6-{plan,review,verification}.md` và `m0-6-review.json` (thiết kế cũ trên :8081, 13 nhịp, `RECORD_VIDEO`, `APPROVED` cũ). Dùng commit mới, không sửa commit cũ.
3. `.gitignore`: bỏ dòng `apps/clinic-web/e2e/video/`. Thư mục này chỉ chứa 3 tệp `.webm` do bài cũ sinh ra (không theo dõi bởi git), đã xóa khỏi worktree.
4. (không chặn) Bằng chứng ĐỎ riêng cho assert nhãn ở bước 22/23 của `e2e/demo-rehearsal.mjs`: **chưa làm**. Các assert nhãn tương ứng ở `visit.mjs` đã có phép thử đỏ ở vòng làm trước. Cần ghi điều này trong mô tả PR theo 11.2 mục 4.

Commit sửa: `76c2aec` (một lần `--amend` trên chính commit này, trước khi có bất kỳ lần đẩy nào, để gộp thêm hai tệp chưa được stage).

## Lệnh đã chạy
```
pnpm typecheck        -> exit 0
pnpm test             -> exit 0
pnpm demo:rehearsal   -> exit 0   (lần 1, sau commit 76c2aec)
pnpm demo:rehearsal   -> exit 0   (lần 2, liền sau lần 1)
git -C <worktree> log --oneline main..HEAD
git -C <worktree> merge-base --is-ancestor main HEAD   -> exit 0
```
Mọi lệnh chạy sau commit `76c2aec` trên cây làm việc sạch (`git status --short` rỗng).

## Nhắm vào bản build, không phải bản dev
- `package.json` gốc: `"demo:rehearsal": "node infra/demo-rehearsal.mjs"`. Script build bằng `tsc -p tsconfig.json && vite build`, rồi chạy `vite preview` ở cổng 4173 (phục vụ `dist/`) cùng BFF riêng ở 8114.
- Log cả hai lần in: `▶ build giao diện: ...`, `▶ BFF http://127.0.0.1:8114 và bản build http://127.0.0.1:4173 (vite preview) sẵn sàng`, và cuối cùng `Đạt 25/25 bước (đủ 7 nhịp của kịch bản 5.3) trên http://127.0.0.1:4173`.
- Sau hai lần chạy, `netstat` không còn cổng 4173/8114 ở trạng thái LISTENING.
- Bài thoát khác 0 khi một bước hỏng: đã kiểm ở vòng trước (chạy `e2e/demo-rehearsal.mjs` với `E2E_URL=http://127.0.0.1:4999` không có máy chủ -> exit 1). Không chạy lại ở vòng này vì mã bài không đổi.

## typecheck và test
- `pnpm typecheck`: exit 0.
- `pnpm test`: exit 0. Số kiểm thử đạt theo từng gói: 54, 16, 28, 83, 4, 13, 245, 168 (không có kiểm thử đỏ).

## `pnpm demo:rehearsal` lần 1 (exit 0), phần cuối
```
✓ 15. có mạng: cấp số 9; máy đã nạp trước hàng chờ và hồ sơ vào bộ đệm mã hóa  (581 ms)
✓ 16. ngắt mạng: thanh trên đổi "Mất mạng"; tìm trong bộ đệm trên máy, vẫn thấy dị ứng Penicillin  (324 ms)
✓ 17. mất mạng: tạo "Zq Diễn Tập w7e9s" và cấp số 010 (tạm)  (417 ms)
✓ 18. mất mạng: khám và ký ngay trên máy, mã đơn PM-261111-Q8KPBD, in A5 có nhãn "KÝ KHI MẤT MẠNG" và mã QR, PDF đúng 1 trang  (956 ms)
✓ 19. bật mạng: tự đồng bộ hết; máy chủ có đúng 1 bệnh nhân, 1 lượt khám, 1 đơn mã PM-261111-Q8KPBD, giữ số 10 (không mất, không trùng)  (989 ms)
✓ 20. nhật ký truy cập của phòng Nội cho biết ai đã mở hồ sơ, ký, in, gửi cổng; không chứa tên bệnh nhân, thuốc, chẩn đoán  (578 ms)
✓ 21. đăng nhập phòng Nhi: hàng chờ riêng 6 ca, không thấy bệnh nhân của phòng Nội (giao diện và tìm kiếm); cổng mô phỏng độc lập  (701 ms)
✓ 22. Thời gian khám phòng Nội (14 ngày): 24 lượt, p50 57s / p90 116s, kèm nhãn "dữ liệu demo mô phỏng, M0-1 với bác sĩ thật chưa đo"  (450 ms)
✓ 23. trang "Phạm vi" và dải nhãn: ký số, cổng đơn thuốc, Zalo ở "Mô phỏng"; M0-1 (3 bác sĩ thật) ở "Chưa làm"  (151 ms)
✓ 24. gói bằng chứng: bảng tiêu chí T1–T10 có trong docs/ke-hoach-trien-khai.md  (3 ms)
✓ 25. không có lỗi nào trong console của trình duyệt (ngoài lỗi tải do cố ý ngắt mạng)  (181 ms)
Đạt 25/25 bước (đủ 7 nhịp của kịch bản 5.3) trên http://127.0.0.1:4173. Tổng thời lượng: 22605 ms (22.6 giây).
▶ bài diễn tập: 23.4 giây; cả lần chạy: 187.1 giây
```

## `pnpm demo:rehearsal` lần 2 liền sau (exit 0), phần cuối
```
✓ 15. có mạng: cấp số 9; máy đã nạp trước hàng chờ và hồ sơ vào bộ đệm mã hóa  (599 ms)
✓ 16. ngắt mạng: thanh trên đổi "Mất mạng"; tìm trong bộ đệm trên máy, vẫn thấy dị ứng Penicillin  (309 ms)
✓ 17. mất mạng: tạo "Zq Diễn Tập 36yh5" và cấp số 010 (tạm)  (400 ms)
✓ 18. mất mạng: khám và ký ngay trên máy, mã đơn PM-261111-592G66, in A5 có nhãn "KÝ KHI MẤT MẠNG" và mã QR, PDF đúng 1 trang  (889 ms)
✓ 19. bật mạng: tự đồng bộ hết; máy chủ có đúng 1 bệnh nhân, 1 lượt khám, 1 đơn mã PM-261111-592G66, giữ số 10 (không mất, không trùng)  (1002 ms)
✓ 20. nhật ký truy cập của phòng Nội cho biết ai đã mở hồ sơ, ký, in, gửi cổng; không chứa tên bệnh nhân, thuốc, chẩn đoán  (549 ms)
✓ 21. đăng nhập phòng Nhi: hàng chờ riêng 6 ca, không thấy bệnh nhân của phòng Nội (giao diện và tìm kiếm); cổng mô phỏng độc lập  (656 ms)
✓ 22. Thời gian khám phòng Nội (14 ngày): 24 lượt, p50 57s / p90 116s, kèm nhãn "dữ liệu demo mô phỏng, M0-1 với bác sĩ thật chưa đo"  (358 ms)
✓ 23. trang "Phạm vi" và dải nhãn: ký số, cổng đơn thuốc, Zalo ở "Mô phỏng"; M0-1 (3 bác sĩ thật) ở "Chưa làm"  (147 ms)
✓ 24. gói bằng chứng: bảng tiêu chí T1–T10 có trong docs/ke-hoach-trien-khai.md  (3 ms)
✓ 25. không có lỗi nào trong console của trình duyệt (ngoài lỗi tải do cố ý ngắt mạng)  (162 ms)
Đạt 25/25 bước (đủ 7 nhịp của kịch bản 5.3) trên http://127.0.0.1:4173. Tổng thời lượng: 21735 ms (21.7 giây).
▶ bài diễn tập: 22.7 giây; cả lần chạy: 193.5 giây
```

## `git log --oneline main..HEAD`
```
76c2aec chore: M0-6 gỡ chú thích RECORD_VIDEO, dòng ignore video và tệp tác vụ cũ đã bị thay thế
d18b2b3 feat: M0-6 diễn tập tự động trên bản build, checklist máy dự phòng
13fdf83 feat: M0-6 ổn định khi trình diễn
```
`git merge-base --is-ancestor main HEAD`: exit 0 (`main` = `2bd557f`).

## Điều chưa kiểm chứng được
- **Video quay sẵn: chưa có.** Việc của người; README và `docs/kich-ban-trinh-dien.md` ghi rõ "chưa có".
- **Máy in thật:** bài chỉ kiểm tờ đơn xuất PDF đúng một trang A5; không có máy in vật lý ở môi trường này.
- **Chi phí hạ tầng mỗi phòng khám, thư cam kết, rủi ro, phương án B** (nhịp 6, 7): không có màn hình trong ứng dụng; bài chỉ kiểm bảng T1–T10 có trong kế hoạch.
- **Máy dự phòng thật** chưa được dựng; chưa ai chạy checklist trên máy thứ hai.
- `pnpm e2e`, `test:integration`, `e2e:cycles` không chạy (không đổi chức năng). CI chưa chạy vì nhánh chưa đẩy.
- Mục 11.2/11.3, `scripts/md-to-docx.py`, `trang-thai-chuc-nang.md` không có trên `main` (chỉ ở commit `1a5ba3f`). Bước đổi tracker thành `🔍 Chờ duyệt` và sinh `.docx` chưa làm.
- Mutation testing (11.2 mục 4): bài này không thêm chốt an toàn dữ liệu; chưa chứng minh đỏ riêng cho assert nhãn ở `demo-rehearsal.mjs` (xem mục 4 ở trên).
- Mỗi lần chạy `pnpm demo:rehearsal` tạo thêm hai Project demo trong Medplum dùng chung và mất khoảng 3 phút (nạp dữ liệu ~2,5 phút do hạn mức FHIR 429, seed tự thử lại).
