# Lỗi "bật lại cổng thì đơn tự gửi" bị chậm có trên `main` không? (12/12/2026)

## Kết luận: CHƯA RÕ

- Chạy lại 10 lần trên mã y hệt `main`, **không lần nào chậm**. Đơn luôn tự gửi trong 2,4–2,5 giây.
- Lịch sử 100 run CI gần nhất cũng **không có lần chậm nào** ngoài hai lần đã biết của PR #34.
- Nhưng phần mã gây chậm (hộp thư đi của BFF, cổng mô phỏng, các bài e2e, cấu hình CI) **giống hệt nhau** giữa `main` và PR #34.
  PR #34 chỉ đổi mã giao diện (`apps/clinic-web/src/App.tsx`, `src/local/sync.ts`, `src/local/useLocalStore.ts`, một bài unit) và tài liệu.
  Nếu có lỗi thì lỗi nằm ở mã chung, không nằm trong phần PR #34 đổi. Có điều tôi chưa làm lỗi hiện lại được trên `main`.

Vậy: chưa chứng minh được đây là lỗi chung trên `main`. Cũng không có bằng chứng nào cho thấy PR #34 gây ra nó.

## 1. Chạy lại trên `main` (PR nháp #40)

- PR nháp: [#40](https://github.com/hunglv3h-svg/phongmach/pull/40), nhánh `fix/outbox-resend-slow`, đầu nhánh `589d535`.
  Đây là **một commit rỗng** trên `main` (`bac09f9`). Không đổi mã nào. Phải có commit rỗng vì GitHub không cho mở PR khi hai nhánh trùng nhau.
- `ci.yml` không có `workflow_dispatch`, nên tôi không chạy tay được mà phải dùng PR. Tôi không sửa `ci.yml`.
- Run: [48958185245](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245). Lần 1 chạy do push. Tôi tự bấm chạy lại lần 2–10,
  chỉ chạy lại job "Giao diện đầu-cuối (Chromium) trên Medplum thật". Không ai khác bấm chạy lại run này.
- Cách đo:
  - `e2e:visit`: khoảng thời gian từ bước 18 ("cổng mất kết nối… Chờ gửi lại") tới bước 19 ("bật lại cổng thì đơn TỰ gửi").
  - Bài diễn tập: số ms in ở cuối dòng nhịp 14 ("bật lại cổng: đơn chờ TỰ gửi").

| Lần | Job | Kết quả | Bắt đầu (UTC) | `e2e:visit` tự gửi (giây) | Diễn tập nhịp 14 (ms) | Chỗ hỏng |
|---|---|---|---|---|---|---|
| 1 | [150580992229](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150580992229) | xanh | 09:32 | 2,5 | 2440 | |
| 2 | [150582543648](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150582543648) | xanh | 09:37 | 2,5 | 2424 | |
| 3 | [150584219004](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150584219004) | xanh | 09:43 | 2,5 | 2410 | |
| 4 | [150599776220](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150599776220) | **đỏ** | 10:36 | 2,5 | (không chạy tới) | `e2e:conflict` bước 13, `offline-conflict.mjs:340` (lỗi OFF-8-R3, PR #34 sửa đúng lỗi này) |
| 5 | [150601086801](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150601086801) | **đỏ** | 10:41 | 2,4 | (không chạy tới) | diễn tập nhịp 9, `demo-rehearsal.mjs:233` ("đồng hồ phiên khám do máy chủ đo", đã biết trên `main`) |
| 6 | [150602383378](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150602383378) | xanh | 10:46 | 2,5 | 2411 | |
| 7 | [150603848693](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150603848693) | xanh | 10:51 | 2,5 | 2404 | |
| 8 | [150605297837](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150605297837) | xanh | 10:56 | 2,5 | 2407 | |
| 9 | [150606789294](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150606789294) | xanh | 11:01 | 2,5 | 2407 | |
| 10 | [150608306008](https://github.com/hunglv3h-svg/phongmach/actions/runs/48958185245/job/150608306008) | xanh | 11:06 | 2,5 | 2400 | |

Đo được 10/10 lần ở `e2e:visit` và 8/8 lần ở nhịp 14. Không lần nào quá 2,5 giây.
Khoảng nghỉ giữa lần 3 và lần 4 (09:47 → 10:36) là do vòng chạy lại phía máy tôi bị đứng. Mã và cách chạy không đổi.

Hai lần đỏ ở đây không liên quan tới gửi lại:

- Lần 4 là lỗi đua OFF-8-R3 trên `main`. Nó cho thấy `main` vẫn còn lỗi mà PR #34 sửa.
- Lần 5 là chỗ chập chờn thứ hai của bài diễn tập, đã ghi ở `.worktrees/_runs/phongmach-off8-flaky-2026-12-11/diagnosis.md` §7
  (thư mục chạy cục bộ, không có trong kho).
  Chỗ này cũng có thể làm gãy chuỗi 10 lần xanh của PR #34 sau này. Nó không thuộc phạm vi lỗi gửi lại.

## 2. Lịch sử CI (100 run gần nhất, mọi lần chạy lại)

Tôi lấy danh sách bằng `gh run list --workflow ci.yml --limit 100` và tải nhật ký job e2e của từng lần chạy (119 job).
Bảng đầy đủ ở `resend-timings.csv` (chỉ có ở thư mục chạy cục bộ, xem §4).

| Nhóm | `e2e:visit` đo được | Thời gian tự gửi | Diễn tập nhịp 14 đo được | Thời gian |
|---|---|---|---|---|
| Mọi nhánh trừ PR #34 (gồm `main`) | 101 lần | 2,4–4,5 giây, không lần nào quá 5 giây | 7 lần | 2,4–4,4 giây |
| Riêng các lần push lên `main` | 26 lần | 2,4–4,4 giây | 1 lần | 2,4 giây |
| PR #34, run [48820670499](https://github.com/hunglv3h-svg/phongmach/actions/runs/48820670499) | 9 lần | 2,4–2,5 giây, riêng **lần 9: 40,6 giây** | 7 lần | 2,4–2,5 giây; **lần 8 quá 60 giây** (hỏng) |

- Một vài lần mất 4,4–4,5 giây (run [48747443621](https://github.com/hunglv3h-svg/phongmach/actions/runs/48747443621),
  [41801679155](https://github.com/hunglv3h-svg/phongmach/actions/runs/41801679155), `main` [38252273087](https://github.com/hunglv3h-svg/phongmach/actions/runs/38252273087)).
  Con số này khớp với một lần thử lại thêm của vòng gửi 2 giây. Đó là bình thường, không phải lỗi.
- Không có run nào khác hỏng ở `demo-rehearsal.mjs:286` hay ở `visit.mjs:408` ("thiếu Cho vào hàng chờ").
- Các lần đỏ khác trong lịch sử là lỗi đã biết, không dính tới gửi lại: OFF-8-R3 (`offline-conflict.mjs:340`), diễn tập nhịp 9,
  `visit.mjs` bước 24 của `feat/dat-lich-nhac-gio`, và các lỗi tháng 10 đã sửa.

Tính cả 10 lần chạy ở §1, trên mã không phải PR #34 có 111 lần đo ở `e2e:visit` và 15 lần đo ở nhịp 14, không lần nào chậm. Hai lần chậm duy nhất là lần 8 và lần 9
của PR #34, chạy liền nhau.

## 3. Manh mối cho bước sửa (chưa đo)

- **Giờ chạy.** Hai lần chậm rơi vào 00:00–00:06 giờ Việt Nam ngày 12/12 (17:00–17:06 UTC). Lần 1–7 và phần `e2e:visit` của lần 8
  chạy trước 0 giờ và đều nhanh. Có những chỗ trong mã tính theo ngày giờ Việt Nam, ví dụ dữ liệu demo (`seed-demo.ts`, mốc
  `00:05+07:00`) và `vnDay`. Tuy vậy, bốn run lúc 00:09–00:14 giờ Việt Nam ngày 07/12 vẫn nhanh (2,5 giây). Vì vậy giờ chạy chưa đủ
  giải thích. Muốn thử giả thuyết này thì phải chạy lại quanh 16:50–17:15 UTC.
- **Cửa sổ quét của hộp thư đi.** `dueSends` (`services/bff/src/medplum.ts:544`) chỉ lấy 60 Task chưa xong, cũ nhất trước
  (`_sort: '_lastUpdated'`, `_count = batch × 3`). Nếu có nhiều Task cũ không bao giờ đến hạn (ví dụ của lượt khám chưa đóng),
  Task mới có thể nằm ngoài cửa sổ cho tới khi các Task cũ được ghi lại. Ngoài ra, Task kẹt ở `in-progress` phải chờ hết hạn nhận
  60 giây (`leaseMs`). `.worktrees/_runs/phongmach-off8-flaky-2026-12-11/stability-failure.md` §2 (thư mục chạy cục bộ, không có
  trong kho) đã nêu đường này.
- CI hiện không lưu nhật ký từng lần `claim`/`fail` của vòng gửi. Muốn biết chắc thì cần bật nhật ký đó, rồi chạy lại vào đúng khung giờ trên.

## 4. Đã làm và chưa làm

- Đã mở PR nháp [#40](https://github.com/hunglv3h-svg/phongmach/pull/40) với một commit rỗng `589d535`. PR vẫn mở để dùng cho bản sửa sau này.
- Không đổi mã, không sửa `ci.yml`, không đụng PR #34. Không đọc hay in `infra/medplum/.env`.
- Các tệp đo dưới đây **không có trong kho**. Chúng chỉ nằm ở thư mục chạy cục bộ `.worktrees/_runs/phongmach-outbox-resend-2026-12-12/`
  (tính từ gốc kho, nằm ngoài git). Nhật ký job e2e thì có thể tải lại từ các run CI có đường dẫn ở §1 và §2.
  - `runs-100.json`: danh sách run.
  - `resend-timings.csv`: số đo lịch sử.
  - `draft-pr-attempts.csv`: 10 lần chạy trên PR #40.
  - `progress.txt`: tiến trình chạy lại.
  - `logs/`: nhật ký từng job e2e.
  - `harvest.ps1`, `rerun-loop.ps1`: các lệnh đã dùng để đo.
