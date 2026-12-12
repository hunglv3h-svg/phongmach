# Chẩn đoán: vì sao "bật lại cổng thì đơn tự gửi" đôi khi mất 40–60+ giây (12/12/2026)

Nhánh `fix/outbox-resend-slow` (worktree `.worktrees/fix-outbox-resend`, đầu `589d535` = `main` `bac09f9` + commit rỗng).
Chỉ chẩn đoán, chưa sửa mã. Số dòng mã trong tài liệu này là của `bac09f9`.

Ảnh chụp, nhật ký và script nêu ở đây **không có trong kho**. Chúng chỉ nằm ở thư mục chạy cục bộ
`.worktrees/_runs/phongmach-outbox-resend-2026-12-12/` (tính từ gốc kho, nằm ngoài git). Ảnh chụp có thể tải lại từ artifact CI ở §2.

## 1. Kết luận ngắn

- **Việc gửi lại không chậm.** Đơn của chính bài thử được gửi lại trong vòng vài giây như mọi lần.
- Thứ làm bài thử phải chờ là **một đơn khác, do `pnpm seed` tạo ra, có giờ ký nằm ở tương lai**. Bài thử chờ danh sách
  "Đơn chưa gửi được" **trống hẳn** (`pending-empty`), nên phải chờ tới khi đơn của seed đến hạn gửi.
- Đơn đó có giờ ký ở tương lai vì phép "kẹp giờ" của seed cho lượt khám "đã xong hôm nay" (`seed-demo.ts:1739–1748`).
  Chỉ xảy ra khi seed chạy trong khoảng **00:00 – khoảng 00:06 giờ Việt Nam**. Ngoài khoảng đó thì không bao giờ xảy ra.
- Lỗi nằm ở dữ liệu demo dùng chung, **có trên `main`**. PR #34 không gây ra nó. Hai lần chậm rơi vào PR #34 chỉ vì PR #34
  được chạy lại đúng lúc nửa đêm giờ Việt Nam.
- Mã gửi lại của BFF (vòng gửi 2 giây, thử lại có giãn cách, cổng mô phỏng) và mã đồng bộ của giao diện không phải nguyên nhân.

## 2. Bằng chứng trực tiếp: ảnh chụp màn hình của CI

Tải từ artifact `e2e-screenshots` của run [48820670499](https://github.com/hunglv3h-svg/phongmach/actions/runs/48820670499)
(lần 9: artifact 16549845613, lần 8: artifact 16547284389). Đã giải nén vào `shots-a9/` và `shots-a8/` của thư mục chạy cục bộ (không có trong kho; tải lại bằng
`gh run download 48820670499 -n e2e-screenshots` hoặc theo số artifact ở trên).

**Lần 9, `shots-a9/16-pending.png`** (chụp ở bước 19 của `e2e:visit`, ngay trước khi bấm "Cổng đang chạy", khoảng 17:06:12Z):

| Mã đơn | Bệnh nhân | Ký lúc | Trạng thái |
|---|---|---|---|
| PM-261212-2JXTMB | Trần Thị Bình | 17:06:09 11/12/2026 | Chờ gửi lại, đã thử 1 lần (đơn của chính bài thử) |
| PM-261212-G39WSQ | Nguyễn Văn An | **17:06:50** 11/12/2026 | **Đã ký**, chưa thử lần nào |

Lúc chụp ảnh là khoảng 17:06:12, nhưng đơn thứ hai ghi "ký lúc 17:06:50", tức **38 giây trong tương lai**. Bước 19 xanh lúc
**17:06:52.45**. Vòng gửi chạy mỗi 2 giây, giao diện hỏi danh sách mỗi 2 giây, nên đơn đến hạn lúc 17:06:50 thì sớm nhất là
17:06:50–17:06:52 danh sách mới trống. Con số này khớp với số đo.

**Lần 8, `shots-a8/demo-FAILED.png`** (bài diễn tập, nhịp 14, chụp lúc hết 60 giây chờ, 17:01:56Z):

- Cổng mô phỏng "đang chạy", "cổng đã nhận 38 đơn". Đơn của chính bài diễn tập đã gửi xong và không còn trong danh sách.
- Danh sách chỉ còn **một** dòng: PM-261212-G39WSQ, Nguyễn Văn An, **ký lúc 17:02:22** 11/12/2026, **Đã ký**.
- Đơn này chỉ đến hạn lúc 17:02:22, tức 26 giây sau khi bài thử đã bỏ cuộc (60 giây kể từ 17:00:56).

Hai ảnh cho cùng một kết luận: đơn còn lại trong danh sách là của seed (bệnh nhân số 0 của phòng Nội, Nguyễn Văn An), giờ ký
ở tương lai. Đơn của bài thử đã được gửi lại bình thường.

## 3. Cơ chế (theo mã, khớp với số đo)

1. `seedClinical` dựng "sân khấu hôm nay" (`services/bff/scripts/seed-demo.ts:1734–1786`). Với mỗi lượt, giờ đến là
   `at = clamp(now − minutesAgo, sàn 00:05 VN, trần now)`.
2. Lượt "đã xong" được ký bằng `runFullVisit`, với giờ ký `now: at + seconds` (`seed-demo.ts:1548`). Không có gì kẹp giờ ký
   này lại ≤ giờ thật.
3. `planCompletion` tạo Task gửi cổng bằng `buildSendTask({ now })` (`packages/clinical/src/visit.ts:196`), nên
   `nextAttempt` = giờ ký. `isDue` (`packages/clinical/src/outbox.ts:49–52`) chỉ cho gửi khi `nextAttempt ≤ giờ thật`.
   Vì vậy vòng gửi bỏ qua Task này cho tới giờ ký.
4. `pendingPrescriptions` (`services/bff/src/medplum.ts:507`) vẫn liệt kê mọi Task `requested` (hiện "Đã ký"), kể cả Task chưa
   đến hạn. `visit.mjs:385` và `demo-rehearsal.mjs:286` chờ `pending-empty`, tức chờ cả danh sách trống.

Lượt "đã xong" thứ hai của phòng Nội (`seed-demo.ts:881`): bệnh nhân 0 (Nguyễn Văn An), `minutesAgo: 40`, `seconds: 110`.

- **Lần 9**: seed chính chạy lúc 17:05:08Z = **00:05:08** giờ VN ngày 12/12. `now − 40 phút` rơi sang hôm trước nên bị kẹp lên sàn
  00:05:00. Giờ ký = 00:05:00 + 110 giây = **00:06:50 VN = 17:06:50Z**. Khớp ảnh chụp.
- **Lần 8**: seed của bài diễn tập chạy lúc 17:00:32Z = **00:00:32** giờ VN. Lúc này sàn 00:05 còn ở tương lai, nên trần `now` thắng:
  `at = now`. Giờ ký = 17:00:32 + 110 giây = **17:02:22Z**. Khớp ảnh chụp.

Lời chú thích cạnh phép kẹp đã biết sàn có thể nằm ở tương lai ("nếu seed chạy lúc 00:02 thì sàn lại ở tương lai"). Phép kẹp giữ
được giờ **đến** ≤ now, nhưng không giữ được giờ **ký** (`at + seconds`) ≤ now. Bộ kiểm tra kịch bản `validateScenario`
(`seed-demo.ts:1409`) có chặn "giờ ký sẽ ở tương lai", nhưng nó chỉ xét `minutesAgo` khai báo, không xét giờ sau khi kẹp.

## 4. Khi nào thì chậm (dự đoán, khớp với toàn bộ lịch sử CI)

Gọi S là giờ VN lúc seed bắt đầu phòng Nội.

- `e2e:visit` bước 19 bắt đầu khoảng S + 63 giây. Bước này chậm khi giờ ký 110 giây ở trên muộn hơn mốc đó:
  - S trong [00:00, 00:05): giờ ký = S + 110 giây, chậm khoảng 45 giây.
  - S trong [00:05, khoảng 00:05:47]: giờ ký = 00:06:50, chậm 00:06:50 − (S + 63 giây).
  - S sau khoảng 00:05:47: không chậm.
- Bài diễn tập, nhịp 14, bắt đầu khoảng S + 24 giây và chờ tối đa 60 giây. Nhịp này **đỏ** khi S trong [00:00, khoảng 00:05:26].
  Nó chậm nhưng vẫn xanh khi S nằm tới khoảng 00:06:26.

Đối chiếu bằng `seed-clock.ps1` (đọc giờ seed và số đo trong 129 nhật ký job e2e của `logs/` và của thư mục chạy cục bộ
`.worktrees/_runs/phongmach-off8-flaky-2026-12-11/`). Kết quả nằm ở `seed-clock.txt`. Cả hai script, nhật ký và kết quả chỉ có ở
thư mục chạy cục bộ, không có trong kho:

| Job | Giờ seed (VN) | Tự gửi `e2e:visit` | Nhịp 14 diễn tập |
|---|---|---|---|
| Run 48820670499, lần 8 | chính 23:57:39 · diễn tập **00:00:32** | 2,5 s | **> 60 s (đỏ)** |
| Run 48820670499, lần 9 | chính **00:05:08** | **40,6 s** | không chạy tới |
| 07/12, bốn job | chính 00:08:47 – 00:13:56 | 2,5 s | không có |
| Mọi job còn lại (≈ 120) | ngoài 00:00–00:07 | 2,4–4,5 s | 2,4–4,4 s |

Chỉ có đúng hai lần seed rơi vào khoảng nguy hiểm, và cả hai lần đều chậm. Mọi lần seed khác đều nhanh, kể cả bốn job lúc
00:08–00:14 giờ VN ngày 07/12. Lúc đó giờ ký bị kẹp là 00:06:50 nên đã nằm trong quá khứ. Điều này giải thích vì sao
`confirm-on-main.md` §3 thấy "giờ chạy" là manh mối mà chưa đủ.

Mười lần chạy trên PR nháp #40 (`main`) rơi vào 16:33–18:11 giờ VN, không lần nào nằm trong khoảng nguy hiểm. Vì vậy không
lần nào chậm.

## 5. Lần 9 hỏng ở bước 22 cũng do lỗi này

`visit.mjs:408` đòi bảng nhật ký 50 dòng mới nhất có "Cho vào hàng chờ". Mỗi lần giao diện hỏi `GET /api/prescriptions/pending`
thì BFF ghi một dòng nhật ký `prescription-read` (`services/bff/src/routes/clinical.ts:448–452`). Đuôi nhật ký BFF của lần 9
có khoảng 20 lần hỏi danh sách này trong 17:06:13–17:06:52 (mỗi 2 giây). Chừng đó dòng thừa đủ đẩy "Cho vào hàng chờ" ra khỏi
50 dòng. [Cần kiểm chứng: chưa đếm từng dòng trong bảng nhật ký của lần này; kết luận suy ra từ mã và số lần hỏi.]
Khi bước 19 hết chờ 40 giây thì bước 22 cũng hết lý do để hỏng.

## 6. Các giả thuyết đã soát

| Giả thuyết | Kết luận | Căn cứ |
|---|---|---|
| Sự kiện `online` / bộ máy đồng bộ của giao diện (`useLocalStore`, `sync.ts`) | Không liên quan | Danh sách "Đơn chưa gửi được" là trạng thái Task trên máy chủ. Gửi lên cổng do vòng gửi của BFF làm, giao diện không tham gia. Trong bước 16–19 giao diện vẫn có mạng: `GET /api/prescriptions/pending` trả 200 mỗi 2 giây, khoảng 7 ms mỗi lần (đuôi nhật ký lần 9). |
| Khóa đồng bộ (Web Locks) tranh nhau, PR #34 | Không liên quan | PR #34 chỉ đổi mã giao diện. Ảnh lần 8 cho thấy đơn của bài thử đã gửi xong. |
| Khoảng thăm dò 2 giây của vòng gửi | Không phải nguyên nhân | Đơn của bài thử gửi được trong vài giây (ảnh lần 8: "cổng đã nhận 38 đơn", đơn đó không còn trong danh sách). |
| Thử lại giãn cách (0,5 / 1 / 2 / 2 s, trần 2 s) | Không phải nguyên nhân | Cổng chỉ "mất kết nối" khoảng 3 giây. Ảnh lần 9 cho thấy "đã thử 1 lần, thử lại sau 0 giây". |
| Hết 6 lần thử nên Task sang `failed` | Không xảy ra ở hai lần này | Nếu xảy ra thì đơn không bao giờ tự gửi, nhưng lần 9 tự hết. Ảnh hai lần cho thấy đơn còn lại ở "Đã ký", không phải "Lỗi". |
| Task kẹt `in-progress` chờ hết hạn nhận 60 giây | **Cần kiểm chứng** (không giải thích hai lần này) | Không có dòng `level` 50 "hộp thư đi lỗi" trong 17:06:13–17:06:52. Mốc 17:06:52 khớp giờ ký của seed, không khớp "nhận + 60 giây". Đường này vẫn có thể xảy ra ở lần khác. CI không lưu nhật ký `claim`/`fail`, nên chưa thể nói nó không bao giờ xảy ra. |
| Thăm dò `/api/health` của giao diện | Không liên quan | Chỉ dùng để giao diện biết có mạng hay không. Không chạm Task gửi cổng. |
| 429 đăng nhập Medplum (5 lần/phút/IP) | **Cần kiểm chứng** (không giải thích hai lần này) | BFF đăng nhập tài khoản máy một lần cho mỗi phòng khám rồi giữ lại (`MedplumTenants.client`). Nếu lỗi thì vòng gửi ghi `level` 50, và trong đuôi nhật ký không có dòng nào như vậy. Đoạn trước 17:06:13 nằm ngoài 100 dòng đuôi. |
| Làm mới token của tài khoản máy | **Cần kiểm chứng** (không giải thích hai lần này) | Cùng căn cứ: không có lỗi trong đoạn nhật ký xem được. Hai mốc chậm khớp đúng giờ ký của seed. |
| Cửa sổ quét `dueSends` (60 Task, cũ nhất trước) | Không phải nguyên nhân lần này | Phòng Nội chỉ có khoảng 40 Task (37 của seed + vài đơn của bài thử), ít hơn 60. Đường này có thể thành vấn đề khi dữ liệu lớn: **cần kiểm chứng riêng**, ngoài phạm vi. |

## 7. Hướng sửa (chi tiết ở `plan.md`)

Sửa seed cho đúng, không đổi bài e2e:

- Lượt "đã xong hôm nay" phải có **giờ ký ≤ giờ seed** và **giờ đến trong cùng ngày VN**. Nếu không xếp vừa (seed chạy ngay sau
  0 giờ), thì dời giờ đến về sớm hơn nhưng không qua 00:00. Phiên khám rút ngắn đúng bằng phần thời gian còn có trong ngày.
- Đưa phép tính này ra một hàm thuần có bài unit (quét mọi giây quanh nửa đêm), kèm phép thử đột biến.
- Thêm một hàng rào khi chạy: seed dừng với thông báo rõ nếu định ký một lượt ở tương lai.
- Không nới thời gian chờ, không đổi `pending-empty` thành "chỉ đơn của bài thử". Khẳng định "danh sách trống" vẫn đúng: sau khi
  sửa, mọi đơn của seed đến hạn ngay và được gửi trước khi bài thử chèn lỗi cổng.

## 8. Tệp liên quan

Trong kho (`.agents/tasks/phongmach-outbox-resend-2026-12-12/`):

- `diagnosis.md`: tệp này. `plan.md`: kế hoạch sửa.

Chỉ ở thư mục chạy cục bộ `.worktrees/_runs/phongmach-outbox-resend-2026-12-12/` (ngoài git):

- `seed-clock.ps1`, `seed-clock.txt`: đối chiếu giờ seed (giờ VN) với số đo tự gửi của từng job.
- `shots-a8/`, `shots-a9/` (và `shots-a8.zip`, `shots-a9.zip`): ảnh chụp CI của lần 8 và lần 9.

Không đổi mã, không commit, không push. Không đọc hay in `infra/medplum/.env`.
