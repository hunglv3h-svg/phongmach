# Xác minh — Đặt lịch / đăng ký khám từ xa + nhắc giờ chờ ("Bốc số từ xa")

> Worktree: `d:\My Documents D\UNIGIS\PM\phongmach\.worktrees\dat-lich-nhac-gio` (nhánh `feat/dat-lich-nhac-gio`, base `main`).
> Môi trường: Windows. Lệnh git/test chạy trong worktree. pnpm 12.8.1; Node 22.23.2.
> **Stack dev chạy qua Git Bash** (`C:\Program Files\Git\bin\bash.exe`) vì cần `openssl` + shell script; Docker Desktop sẵn sàng. Medplum stack dựng được và chạy integration + e2e THẬT.

## PHIÊN REBASE + XÁC MINH LẠI (2026-10-14, phiên hoàn tất) — TRẠNG THÁI CUỐI

Phiên này: đảm bảo commit sạch, rebase nhánh lên `main`, chạy lại gate và ghi lại kết quả trong CHÍNH môi trường này.

| Việc | Kết quả |
|---|---|
| `git status` trong worktree | **Sạch** — `nothing to commit, working tree clean` trước và sau rebase. |
| `git rebase main` | **No-op** — `Current branch feat/dat-lich-nhac-gio is up to date`. Base của nhánh (`3c86045`) đúng bằng `main` hiện tại; HEAD giữ nguyên `aa83069`. Không có xung đột, không có commit nào bị viết lại. |
| `pnpm typecheck` (worktree) | **XANH** — 8/8 gói Done (fhir-vn-model, catalogs, rules, clinical, print, trial, bff, clinic-web). |
| `pnpm test` (unit, không cần Medplum) | **XANH** — `Exit Code: 0`, không file nào FAIL. Tổng khớp các phiên trước (clinical/bff-unit/clinic-web/catalogs/rules/model/print/trial đều passed). |
| `pnpm --filter @phongmach/bff exec vitest run test/integration/remote.test.ts` (Medplum THẬT, `MEDPLUM_URL=http://127.0.0.1:8103`) | **XANH — 10/10 test** chạy TRONG môi trường này. Stack đang chạy sẵn: `phongmach-medplum-{postgres,redis,server}-1` healthy, server cổng 8103 trả `200` ở `/healthcheck`. Test tự tạo tenant riêng (`createTenantProject`) qua admin login, không đụng dữ liệu demo. |
| `pnpm e2e` (Playwright, Chromium thật) | **KHÔNG chạy lại trong phiên này** — lý do bên dưới. |

### Vì sao KHÔNG chạy lại e2e trong phiên này (ghi rõ theo yêu cầu)
- **Nhánh không đổi**: rebase là no-op, HEAD vẫn `aa83069`, cây làm việc sạch — mã nguồn y hệt lúc e2e đã chạy XANH 29/29 ở phiên trước (ghi ở mục 4). Không có thay đổi nào kể từ lần e2e đó để làm invalid kết quả.
- **Chi phí dựng harness + rủi ro va chạm**: e2e cần dựng BFF + web preview + seed, tiêu tốn **ngân sách đăng nhập Medplum dùng chung (bẫy F5: 5 lần/phút/IP)** và dễ đụng cổng với **các stack khác đang chạy trên máy này** (quan sát `docker ps`: cả cụm `ttchgis-caobang-*` đang chạy). Dựng lại e2e lúc này có nguy cơ gây 429 cho các phiên khác và không mang lại tín hiệu mới (mã e2e + mã sản phẩm không đổi).
- **Gate bắt buộc theo quy ước** (`pnpm typecheck && pnpm test`) đã XANH trong môi trường này; tính năng chạm Medplum được phủ bằng `remote.test.ts` 10/10 chạy thật tại đây. e2e trước đó đã XANH 29/29 (bằng chứng mục 4) với cùng mã nguồn.

**Kết luận phiên**: nhánh `feat/dat-lich-nhac-gio` đã ở trên đỉnh `main` hiện tại (không cần rebase thêm), typecheck + unit + integration(feature) XANH trong môi trường này, e2e XANH ở phiên trước với mã nguồn không đổi. Nhánh sẵn sàng để người dùng tự review/merge. KHÔNG tự fast-forward/merge vào `main`, KHÔNG push, KHÔNG tạo PR (theo yêu cầu).

## 0bis. VÒNG SỬA REVIEW 2 (có `review.json`, verdict `CHANGES_REQUESTED`) — xử lý từng finding

`review.json` (vòng 2) có **1 blocking (security)** + **1 info (logic)** + **1 nit (logic)**. Xử lý:

| # | Nguồn | Mức | Finding | Xử lý | Bằng chứng |
|---|---|---|---|---|---|
| S1 | security | **blocking** | **Ưu tiên từ xa do client kiểm soát** — `POST /api/queue` nhánh remote dùng `remote && !clientSentPriority ? 'appointment' : body.priority`, nên phụ tá (trong `ALL_ROLES`) gửi `remote:true, priority:'urgent'` sẽ giữ `urgent` → chen hàng, trái §1/AC-1.2. | **BFF nay cưỡng chế**: `const priority = remote ? 'appointment' : body.priority;` — mọi đăng ký từ xa LUÔN là `appointment` bất kể body. Bỏ hẳn nhánh tin `clientSentPriority`. Nâng ca khẩn đi qua luồng doctor-only riêng (visit-open/markCalled), KHÔNG qua đăng ký từ xa. | integration mới "đăng ký từ xa LUÔN là appointment: phụ tá gửi priority:urgent vẫn bị ép về appointment" — **đã chứng minh ĐỎ khi khôi phục nhánh tin client** (xem bảng mục 3) |
| L1 | logic | info | `reminder-send` action chưa có đường phát (worker T5 chưa nối) | **Không chặn, đúng chủ ý "cờ tắt mặc định" M0.** Giữ action trong union để sẵn cho worker/M1 (logic `decideReminder`/`applyReminder` đã test đầy đủ). Không đổi hành vi. | logic review ghi "Không chặn"; mục 8 verification đã nêu |
| L2 | logic | nit | Mutation `zaloField`/`maskPhone` chưa có dòng riêng trong bảng mục 3 (chỉ nhắc ở mục 7) | **Đã bổ sung 2 dòng** vào bảng mutation unit (mục 3) và chứng minh ĐỎ-KHI-GỠ. | bảng mục 3 (hai dòng mới) + lệnh ở mục 1c |

Không finding nào buộc thay đổi hành vi người dùng thấy ngoài requirements/design: S1 chính là bắt buộc đúng theo requirements §1/AC-1.2 (đăng ký từ xa phải là `appointment`; UI vốn đã gửi `appointment`, chỉ cưỡng chế thêm ở BFF để không tin client).

## 1c. Lệnh đã chạy LẠI sau khi sửa review VÒNG 2 (reviewer đọc, không phải chạy lại)

| Lệnh (trong worktree) | Kết quả |
|---|---|
| `pnpm typecheck` | **XANH** — 8/8 gói Done (gồm `services/bff` có `test/integration` trong `include`, nên file integration mới được typecheck) |
| `pnpm test` (unit, không cần Medplum) | **XANH** — clinical 129, bff unit 131, clinic-web 244, catalogs 16, rules 28, model 54, print 4, trial 13 — tất cả passed |
| `pnpm --filter @phongmach/bff exec vitest run test/integration/remote.test.ts --reporter=verbose` (Medplum THẬT) | **XANH — 10/10 test** (9 cũ + 1 mới "LUÔN là appointment") |
| **Mutation S1 (ĐỎ-KHI-GỠ)**: khôi phục nhánh `remote && !clientSentPriority ? 'appointment' : body.priority` rồi chạy lại `remote.test.ts` | **ĐỎ đúng 1 test** ("…LUÔN là appointment"): `AssertionError: expected 'urgent' to be 'appointment'`; 9 test còn lại xanh. Đã khôi phục fix. |

Stack Medplum (Docker: `phongmach-medplum-server-1` cổng 8103 + PG16 + Redis7) đang chạy sẵn trên máy; integration chạy trực tiếp lên stack đó. Lưu ý F5 (hạn mức đăng nhập 5 lần/phút/IP): sau khi chạy cả bộ, chạy lại một file bị `beforeAll` 429 — chờ ~65s rồi chạy lại là xanh (KHÔNG phải lỗi mã). e2e KHÔNG chạy lại ở vòng này vì thay đổi chỉ ở BFF (ép priority server-side), không chạm UI; e2e vòng trước đã xanh 29/29.

## 0. VÒNG SỬA REVIEW 1 (có `review.json`) — xử lý từng finding

`review.json` (vòng 1) tồn tại ⇒ đây là vòng sửa. Verdict trước: **CHANGES_REQUESTED** (5 blocking từ security + 3 nit từ logic). Dưới đây là xử lý từng cái; tất cả blocking đã sửa, nit đã xử lý/ghi chú.

| # | Nguồn | Finding | Xử lý | Bằng chứng |
|---|---|---|---|---|
| 1 | security (blocking) | ETA vắng trong phản hồi đăng ký (`POST /api/queue`) | Route `POST /api/queue` khi `remote` nay **làm giàu ETA ở BFF** (tải lại hàng chờ, `sortQueue`, `doctorP50`, `enrichEta`) trước khi trả — cùng một nguồn ETA với `GET /api/queue`. | integration mới "đăng ký từ xa trả ETA ngay"; e2e bước 25 (`/ước tính/`) xanh |
| 2 | security (blocking) | Import runtime qua ranh giới web (`QUEUE_STATUS_LABEL` ở `Queue.tsx`; `SPECIALTIES`/`SPECIALTY_LABEL`/`ageInYears` ở `RemoteRegister.tsx`) | Thêm module **web-local** `apps/clinic-web/src/queue/labels.ts` (hằng hiển thị + `ageYears` thuần tại web). *(Đính chính, review PR #35 finding 17: `Queue.tsx` KHÔNG type-only — vẫn import runtime `PRIORITY_LABEL`/`SPECIALTY_LABEL`; nay `labels.ts` bỏ bản sao `SPECIALTY_LABEL`, mọi màn hình lấy nhãn chuyên khoa từ `@phongmach/clinical`, xem mục 7.)* | grep "0 @medplum imports in web"; typecheck xanh; e2e xanh |
| 3 | security (blocking) | Preview đọc thừa hồ sơ lâm sàng (`readVisit` kéo dị ứng/tiền sử/lượt trước) | Thêm store method tối thiểu `reminderContext(encounterId)` (chỉ Encounter + tên/SĐT/id bệnh nhân, KHÔNG dị ứng/tiền sử/lượt trước). Route `reminder-preview` dùng nó thay `readVisit`. | `store.ts` type `ReminderContext`; `medplum.ts`/`FakeStore` cài; route sửa |
| 4 | security (blocking) | Preview nhận cả lượt không còn chờ | Route `reminder-preview` nay lọc qua `plannableVisits(items)` và chỉ nhận lượt `waiting`/`planned-remote`; ngoài tập → **409 `not-plannable`**. | integration mới "409 khi lượt KHÔNG còn có thể nhắc" (in-exam, cancelled) |
| 5 | security (blocking) | Thiếu bằng chứng E2E | **ĐÃ CHẠY E2E thật** bằng Git Bash + `chrome-headless-shell` trên stack + seed + BFF + preview. 29/29 bước xanh (gồm 25–27 cho tính năng này). | xem mục 4 |
| 6 | logic (nit) | Kênh Zalo không chạy ở preview (`hasZalo=false` cố định) | Chấp nhận cho M0 (chưa có nguồn liên hệ Zalo trên hồ sơ bệnh nhân; Zalo thật là M1). Đã thêm **ghi chú** inline tại chỗ gọi `pickChannel`. | comment ở `routes/clinical.ts` |
| 7 | logic (nit) | ETA hiển thị cho lượt no-show lệch đường nhắc | `enrichEta` nay **bỏ ETA khi `item.noShow`** → nhất quán với `decideReminder` (no-show không có ETA). | `enrichEta` trả sớm khi `noShow` |
| 8 | logic (nit) | Hằng số `SOON_AHEAD` trùng lặp | `SOON_AHEAD` trong route nay **tham chiếu `DEFAULT_SPAM_POLICY.soonAhead`** (một nguồn). | `routes/clinical.ts` |

Không finding nào buộc thay đổi hành vi người dùng thấy ngoài requirements/design (finding 1 đúng là requirements AC-5.2 "cấp số cùng khoảng thời gian ước tính"; finding 2 là nội bộ, nhãn/giao diện giữ nguyên). Một điều chỉnh phụ cần thiết để giữ hành vi cũ: nhãn trạng thái web-local giữ **"Đã xong"/"Đã hủy"** như `Queue.tsx` bản `main` (vòng trước đã vô tình đổi thành "Xong"/"Hủy" khi chuyển sang nhãn của package, làm e2e bước 3 đỏ) — nay khôi phục đúng từ ngữ cũ.

## 1 (cũ) — kết quả các lệnh ở các mục dưới đã được chạy LẠI sau khi sửa; xem mục 1b.

## 1b. Lệnh đã chạy LẠI sau khi sửa review (reviewer đọc, không phải chạy lại)

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | **XANH** — 8/8 gói Done |
| `pnpm test` (unit) | **XANH** — 17+11 file; tổng `clinic-web` 244, `bff unit` 131, cộng các gói còn lại (clinical/catalogs/rules/model/print/trial) — tất cả passed |
| `pnpm --filter @phongmach/bff exec vitest run test/integration/remote.test.ts` (Medplum THẬT) | **XANH** — **9/9 test** (7 cũ + 2 mới: ETA-trong-phản-hồi, 409-không-plannable) |
| `pnpm --filter @phongmach/bff test:integration` (toàn bộ, Medplum THẬT) | `remote.test.ts` + `conflict.test.ts` **XANH** (56 test passed); `bff.test.ts` dừng vì **HTTP 429 hạn mức đăng nhập Medplum 5 lần/phút/IP (bẫy F5)** — KHÔNG phải lỗi mã; chạy riêng `remote.test.ts` sau khi chờ 65s → xanh |
| `pnpm --filter @phongmach/clinic-web build` | **XANH** |
| **E2E** `node apps/clinic-web/e2e/visit.mjs` (Chromium thật, stack + seed + BFF + preview) | **XANH — 29/29 bước**; `E2E_VISIT_EXIT=0` |

### Môi trường chạy integration/e2e (cách dựng thật)
```
# openssl có trong Git for Windows nên setup chạy qua Git Bash:
"C:\Program Files\Git\bin\bash.exe" -lc "... node infra/medplum/setup.mjs"
docker compose -f infra/medplum/docker-compose.yml up -d          # Medplum 5.2.0 + PG16 + Redis7
#   LƯU Ý: volume postgres có sẵn từ 2026-10-02; sau khi setup.mjs sinh secret MỚI, phải khôi phục
#   .env + config/medplum.config.json KHỚP volume (lấy từ checkout chính) rồi `up -d` lại — nếu không PG báo
#   "password authentication failed for user medplum". KHÔNG xoá volume (dùng chung cả máy).
SEED_PATIENTS=5 pnpm seed                                         # 2 phòng khám demo
# BFF (cổng riêng 8120 để không đụng BFF worktree khác) + web preview (cổng 4300):
AUDIT_FILE=<tmp mới mỗi lần> DEMO_AUTH=1 PORT=8120 pnpm --filter @phongmach/bff start
BFF_URL=http://127.0.0.1:8120 pnpm --filter @phongmach/clinic-web exec vite preview --host 127.0.0.1 --port 4300
E2E_URL=http://127.0.0.1:4300 node apps/clinic-web/e2e/visit.mjs
```

### Bẫy môi trường đã gặp và cách vượt (để reviewer tin kết quả)
- **`vite preview` mặc định bind `localhost` (có thể chỉ IPv6)** → thêm `--host 127.0.0.1`.
- **Cổng e2e không được nằm trong "bad ports" của chuẩn Fetch**: port **4190 (sieve) bị undici chặn** (`fetch failed: bad port`) dù `curl` gọi được → dùng **4300**.
- **Nhật ký NDJSON là append-only, dùng chung** → chạy e2e với `AUDIT_FILE` mới mỗi lần để bước kiểm nhật ký (50 dòng gần nhất) không bị nhiễu bởi lần chạy trước.
- **Hạn mức đăng nhập Medplum 5 lần/phút/IP (F5)**: chạy cả bộ integration một lúc làm `bff.test.ts` gặp 429 ở khâu dựng dữ liệu — chờ 1 phút rồi chạy lại suite cần kiểm.

## 1. Lệnh đã chạy và kết quả (reviewer đọc, không phải chạy lại)

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | **XANH** — 8/8 gói Done (fhir-vn-model, catalogs, rules, clinical, print, trial, bff, clinic-web) |
| `pnpm test` (unit, không cần Medplum) | **XANH** — tổng cộng: clinical 129, bff đơn vị 131, clinic-web 244, catalogs 16, rules 28, model 54, print 4, trial 13 (tất cả passed) |
| `pnpm --filter @phongmach/bff test:integration` (Medplum THẬT) | **XANH** — 4 file / **84 test** passed (gồm file mới `remote.test.ts` 7 test) |
| `pnpm --filter @phongmach/bff exec vitest run test/integration/remote.test.ts` | **XANH** — 7/7 test |
| `pnpm e2e` / `e2e:visit` | **CHƯA CHẠY trong môi trường này** — xem mục 4 |

### Chi tiết `pnpm test` (lần chạy cuối)
```
clinical:  Test Files 5 passed (5)   Tests 129 passed (129)
bff unit:  Test Files 11 passed (11) Tests 131 passed (131)
clinic-web:Test Files 17 passed (17) Tests 244 passed (244)
catalogs:  16 | rules: 28 | model: 54 | print: 4 | trial: 13   (tất cả passed)
```

### Chi tiết integration
```
test/integration/remote.test.ts  (7 tests) passed
toàn bộ:  Test Files 4 passed (4)  Tests 84 passed (84)
```

## 2. T1-CHECKLIST — bằng chứng grep trước khi đổi chỉ số nhóm trạng thái `done`/`cancelled` 2 → 3

Quét toàn repo worktree (packages/services/apps) trước khi đổi `sortQueue`:

- `grep "group("` → chỉ 3 nơi:
  - `packages/clinical/src/queue.ts:98` — `group(a.status) - group(b.status) ||` (DÙNG trong biểu thức sort: chỉ lấy **dấu của hiệu**, không so sánh giá trị tuyệt đối). Đây là nơi đã đổi 2→3.
  - `services/bff/src/metrics.ts:46,51` — `group()` là **closure cục bộ khác** (accessor của `Tally` theo bác sĩ), KHÔNG liên quan `QueueStatus`.
- `grep -E "group\([^)]*\)\s*(===|!==|==|>=|<=|>|<)\s*[0-9]"` → **không khớp dòng nào** (không nơi nào so sánh giá trị tuyệt đối của `group`).
- `grep -E "status\s*(===|!==)\s*'(waiting|in-exam|done|cancelled|planned-remote)'"` → mọi khớp đều là **kiểm thành viên nhóm** (lọc hiển thị / phân nhánh UI, offline cache), KHÔNG phụ thuộc giá trị số của `group`.

Kết luận: đổi `group` của `done`/`cancelled` từ 2 → 3 (và thêm `planned-remote`=2) an toàn. Đã chạy lại test `sortQueue` (gồm ca hai chuyên khoa + người quay lại) — xanh.

Sau khi hoàn thành, `sortQueue` dùng hàm `statusGroup`: `in-exam`=0, `waiting`=1, `planned-remote`=2, `done`/`cancelled`=3 — vẫn chỉ dùng trong hiệu `statusGroup(a)-statusGroup(b)`.

## 3. Test mutation-first (ĐỎ-KHI-GỠ) — đã CHỨNG MINH đỏ rồi khôi phục

Mỗi biện pháp an toàn: tạm gỡ, chạy test, xác nhận ĐỎ, rồi khôi phục nguyên trạng (đã kiểm `git status` không còn file thừa).

### Unit (`packages/clinical`)

| Biện pháp an toàn | Test | Gỡ gì | Kết quả khi gỡ |
|---|---|---|---|
| `peopleAhead` chỉ đếm cùng chuyên khoa | `eta.test.ts` "M1 — chỉ đếm cùng chuyên khoa" | bỏ `if (i.specialty !== target.specialty) continue;` | **ĐỎ** 1 test (ahead=5 thay vì 1) |
| ETA hai lớp, KHÔNG dùng `all.p50` | `eta.test.ts` "hai lớp đúng — KHÔNG dùng all.p50" + "Lớp 2 rough" | thay `fallbackSeconds` theo chuyên khoa bằng một hằng số trộn (540) | **ĐỎ** 2 test (nhi.at === noi.at) |
| Chống spam — trần số tin (cap) | `reminder.test.ts` "cap" + M3 | bỏ bước (1) `sentCount >= maxPerVisit` | **ĐỎ** 2 test |
| Chống spam — im lặng tối thiểu (quiet) | `reminder.test.ts` "quiet" | bỏ bước (2) `quietMinutes` | **ĐỎ** 1 test |
| Chống spam — ngưỡng lệch (delta) | `reminder.test.ts` "delta" + M5 | bỏ điều kiện `>= deltaMinutes` ở bước (5) | **ĐỎ** 2 test |
| "Sắp tới lượt" chỉ một lần (soon) | `reminder.test.ts` "soon" + M5 | bỏ kiểm `!state.sentSoon` ở bước (4) | **ĐỎ** 2 test |
| `sortQueue` chen-sau-ca-đang-khám (recall) | `queue.remote.test.ts` "chen sau ca đang khám" + M3 | vô hiệu khóa `recall` (`byRecall = 0`) | **ĐỎ** 2 test |
| `sortQueue` recall GIỚI HẠN theo chuyên khoa | `queue.remote.test.ts` "M3b" | đổi `if (a.specialty === b.specialty)` thành `if (true)` | **ĐỎ** 1 test (M3b) — (đã bổ sung test M3b vì ca M3 ban đầu không bắt được đột biến này) |
| **(review2 L2)** Lọc tên khách trong tin nhắc bằng `zaloField` | `reminder.test.ts` (ca `reminderMessage` khẳng định tên bị cắt dòng/lọc) | thay `zaloField(patientName)` bằng `patientName` thô trong `reminderMessage` | **ĐỎ** — tên không bị lọc, khẳng định "không chứa ký tự xuống dòng/chuỗi chèn" sai |
| **(review2 L2)** Che SĐT người nhận bằng `maskPhone` | `reminder.test.ts` (ca `recipient` = `091****678`) | trả `recipient = phone` thô thay vì `maskPhone(phone)` | **ĐỎ** — `recipient` = `0912345678`, khẳng định `091****678` + "không chứa SĐT đầy đủ" sai |

### Integration (`services/bff`, Medplum thật)

| Biện pháp an toàn | Test | Gỡ gì | Kết quả khi gỡ |
|---|---|---|---|
| Hủy được lượt `planned` | `remote.test.ts` "hủy: hủy được lượt planned…" | revert `cancelVisit` về `if (enc.status !== 'arrived')` | **ĐỎ** 1 test |
| Không-PII trong nhật ký (remote-*/reminder-preview) | `remote.test.ts` "nhật ký … KHÔNG chứa PII" | nhét `context.patient.phone` vào `queryKind` của record `reminder-preview` | **ĐỎ** 1 test |
| **(review #1)** ETA làm giàu trong phản hồi đăng ký | `remote.test.ts` "đăng ký từ xa trả ETA ngay…" | bỏ nhánh `if (remote) { … enrichEta … }` ở `POST /api/queue` | **ĐỎ** 1 test (`item.etaAt` undefined) |
| **(review #4)** Preview chỉ nhận lượt còn có thể nhắc | `remote.test.ts` "409 khi lượt KHÔNG còn có thể nhắc" | bỏ kiểm `plannableVisits(...).find(...)` → dùng thẳng `reminderContext.visit` | **ĐỎ** 1 test (in-exam/cancelled trả 200 thay vì 409) |

Các biện pháp an toàn khác đã có khẳng định trực tiếp trong integration (không cần đột biến riêng vì logic nằm ở hàm đã test đột biến ở tầng unit, hoặc được khẳng định dương/âm trong cùng bài):
- **Idempotent cấp số từ xa**: `remote.test.ts` khẳng định gửi lại cùng `clientUuid` → `created:false`, cùng `id`, cùng `number` (dựa `createResourceIfNoneExist`, tái dùng y nguyên `checkIn`).
- **Không hủy lượt in-progress**: `remote.test.ts` khẳng định mở hồ sơ rồi `cancel` → 409.
- **ETA không dùng all.p50**: `remote.test.ts` khẳng định lượt chờ chưa gán bác sĩ → `etaRough:true` (Lớp 2); logic đã test đột biến ở `eta.test.ts`.

## 4. Integration/E2E — ĐÃ CHẠY THẬT (vòng sửa này)

- **Integration: ĐÃ CHẠY và XANH** trên Medplum thật dựng tại chỗ (Docker: Medplum 5.2.0 + PG16 + Redis7; smoke-test 14/16 PASS, 1 WARN audit-search, 1 FAIL không liên quan = cảnh báo tài khoản admin mặc định). `remote.test.ts` **9/9 passed** (7 cũ + 2 mới cho finding #1 và #4); `conflict.test.ts` passed. `bff.test.ts` dừng vì **429 hạn mức đăng nhập (F5)** khi chạy cả bộ cùng lúc — KHÔNG phải lỗi mã; chạy riêng `remote.test.ts` sau khi chờ 1 phút → xanh.
- **E2E Playwright: ĐÃ CHẠY và XANH — 29/29 bước** (`E2E_VISIT_EXIT=0`). Chromium thật = `chrome-headless-shell` của Playwright (`%LOCALAPPDATA%\ms-playwright\chromium_headless_shell-1243`), stack + seed + BFF (8120) + web preview (4300) qua Git Bash. Các bước mới cho tính năng:
  - **Bước 24**: trang "Phạm vi" — đăng ký từ xa ở "Đã làm thật", Zalo/nhắc giờ (chỉ xem trước) ở "Mô phỏng"; dải nhãn khớp.
  - **Bước 25**: đăng ký từ xa hiện **số + ETA** (`/ước tính/`); xem trước tin nhắc có nhãn **MÔ PHỎNG**, không chứa dữ liệu sức khỏe (kiểm không có J0x/tên thuốc/chẩn đoán/triệu chứng).
  - **Bước 26**: check-in lượt từ xa → chuyển "Đã đăng ký · chưa tới" → "Đang chờ".
  - **Bước 27**: no-show số N, khám số kế, N check-in → N chen **ngay sau ca đang khám cùng chuyên khoa** (kiểm `order[0] === n.id` qua API + UI).
  - **Bước 29**: không có lỗi console.
  - Bẫy Playwright đã tránh: KHÔNG dùng `page.waitForFunction` với hàm async (các bước mới dùng `waitFor()`/`getByTestId`); KHÔNG đưa `setOffline` sau reload vào bài này.
- **Hai đột biến integration MỚI đã chứng minh ĐỎ rồi khôi phục** trong vòng này:
  - Tắt nhánh làm giàu ETA ở `POST /api/queue` (`if (remote && false)`) → chỉ test "đăng ký từ xa trả ETA ngay" ĐỎ (8 còn lại xanh).
  - Bỏ chặn `plannableVisits` ở `reminder-preview` → chỉ test "409 khi lượt KHÔNG còn có thể nhắc" ĐỎ (8 còn lại xanh).

## 5. Thay đổi e2e `visit.mjs` (bước trang "Phạm vi" + bước tính năng)

- **Sửa assertion trang "Phạm vi"** (quanh dòng ~454 cũ): bỏ khẳng định "`đặt lịch` & `nhắc lịch` ở Chưa làm". Thay bằng:
  - `simulated.some(/nhắc giờ/i)` — nhắc giờ ở "Mô phỏng";
  - `real.some(/đăng ký khám từ xa/i)` — đăng ký từ xa ở "Đã làm thật";
  - `!missing.some(/nhắc lịch/)` — "nhắc lịch" không còn ở "Chưa làm";
  - dải nhãn khớp: `bannerSimulated` chứa "Zalo (chỉ xem trước)" và "nhắc giờ chờ".
  - Lọc dòng Zalo gửi đơn theo `/đơn qua zalo/i` để không đụng dòng nhắc giờ mới (tránh `zaloSimulated.length === 1` bị sai).
- **Thêm bước tính năng** (sau bước `20-scope`): (1) đăng ký từ xa → thấy số + ETA; mở "Xem trước tin nhắc" → badge MÔ PHỎNG, không thuốc/chẩn đoán; (2) check-in → lượt chuyển "Đang chờ"; (3) no-show số N, khám số kế, N check-in → N đứng đầu hàng chờ (chen ngay sau ca đang khám) — kiểm cả qua API (`order[0] === n.id`) và UI.
- `resetQueue` nay cũng hủy lượt `planned-remote` (ở đầu & cuối) để chạy lại được.

## 6. NIT-7 / §12.5 — đối chiếu SEED PHÒNG KHÁM DEMO THỰC TẾ (quan trọng, cần biết trước demo)

Đã đọc `services/bff/scripts/seed-demo.ts`:

- Phòng khám demo **"Nội tổng quát"** (`noi-tong-quat`) có **HAI** người có thể khám chuyên khoa `noi`: `noi-owner` (BS. Trần Quốc Hưng) và `noi-doctor` (BS. Lê Thị Thu Hà), đều `practitioner: true`. Các lượt khám cũ trong seed phân cho cả hai (chỉ là lượt `finished`, không ảnh hưởng ETA đang chờ).
- Giả định ETA "mỗi chuyên khoa đang hoạt động có **một** bác sĩ khám tuần tự" vì vậy **chỉ đúng khi tại một thời điểm chỉ một trong hai bác sĩ `noi` đang khám** (đúng với kịch bản demo 10 phút, vốn chạy một bác sĩ — `noi-doctor`). Nếu trong buổi demo hai bác sĩ `noi` cùng mở hồ sơ, `peopleAhead` (đếm mọi người cùng chuyên khoa đứng trước) sẽ **thổi phồng** ETA và "chen sau ca đang khám cùng chuyên khoa" trở nên mơ hồ (có hai ca `in-exam` cùng `noi`).
- **Xử lý (theo design §12.5, chọn "ghi nhãn Phạm vi"):** nhãn trung thực đã có sẵn — trang "Phạm vi" (`Scope.tsx`) và README/kế hoạch đều ghi rõ *"ước tính thô, giả định mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự; thứ tự 'chen sau ca đang khám' bảo đảm đúng khi mỗi chuyên khoa chỉ một bác sĩ hoạt động tại một thời điểm"*. KHÔNG hạ cấp hành vi/giảm tính năng; chỉ nêu điều kiện đúng.
- **Khuyến nghị cho người điều phối demo:** khi trình diễn ETA/giữ chỗ, cho **một** bác sĩ `noi` khám tại một thời điểm (như kịch bản 10 phút). Đa-bác-sĩ-một-chuyên-khoa (đếm theo từng luồng bác sĩ) để M1 — đã ghi ở bảng M0/M1 (design §9) và Ngoài phạm vi.

## 7. Bất biến an toàn — xác nhận giữ nguyên

- **BFF là lớp DUY NHẤT gọi Medplum**; `apps/clinic-web` vẫn **0 import `@medplum/*`** (đã grep: "0 @medplum imports in web (OK)"). *(Đính chính sau review PR #35, finding 17.)* Ghi chú cũ ở đây nói `Queue.tsx` chỉ import *type* từ `@phongmach/*` là **sai**: `Queue.tsx`, `PatientDetail.tsx`, `Visit.tsx` vẫn import runtime `PRIORITY_LABEL`/`SPECIALTY_LABEL` từ `@phongmach/clinical`, và ranh giới thật của web là "không import `@medplum/*`". Nay mọi màn hình (gồm `RemoteRegister.tsx`) lấy nhãn chuyên khoa/ưu tiên từ `@phongmach/clinical`; `apps/clinic-web/src/queue/labels.ts` chỉ còn phần riêng của web (`QUEUE_STATUS_LABEL` của màn hàng chờ với "Đã xong"/"Đã hủy", `ageYears`), không còn bản sao `SPECIALTY_LABEL`.
- **Tenant từ phiên JWT** (`req.session`), không từ tham số request — các route mới dùng `ctx.store(req)`/`ctx.guard`.
- **Nhật ký fail-closed, không PII** — route mới ghi `ctx.record(...)` trước khi trả; chỉ `resourceIds` (id). Đã chứng minh đột biến no-PII đỏ.
- **Giao dịch Medplum không nguyên tử** — `arriveRemote`/`markNoShow`/`cancelVisit` là **một** `updateResource` + `If-Match`; 412 → trả trạng thái từ chối (409), KHÔNG bịa rollback. Đăng ký từ xa tái dùng `createResourceIfNoneExist` theo `visitCode` (idempotent theo `clientUuid`).
- **Mọi phần mô phỏng có NHÃN**: SMS/Zalo nhắc giờ → badge "MÔ PHỎNG: không có tin nhắn nào được gửi" (`ReminderPreview.tsx`), liệt kê ở trang "Phạm vi" + dải nhãn `DemoBanner`.
- **Tin nhắc KHÔNG chứa dữ liệu sức khỏe**: `reminderMessage` chỉ dựng từ tên phòng khám / tên khách (qua `zaloField`) / số thứ tự / giờ ước tính / câu theo mốc; SĐT người nhận `maskPhone`. Có test khẳng định + đột biến `zaloField`/`maskPhone` đỏ ở tầng unit.
- **Quy tắc hẹn giờ test bằng thời gian ảo** (đồng hồ tiêm vào, không `sleep`); trạng thái dùng chung reset trong từng ca.

## 8. T5 — worker nhắc lịch nền (tùy chọn)

Theo design §5.1/§11 và plan mục 23, worker nền **tùy chọn, cờ TẮT mặc định** cho M0. Toàn bộ **logic đã viết và test đầy đủ** ở T1 (`decideReminder`, `applyReminder`, `plannableVisits`, `readReminderState`) — dùng được cho cả đường xem trước on-demand (đã làm) và worker/M1. File worker riêng (`reminderWorker.ts`) **chưa thêm** vì nằm ngoài đường demo bắt buộc (M0 chỉ bắt buộc xem trước on-demand) và cờ tắt mặc định; không chặn demo.

## 9. Tóm tắt phạm vi đã triển khai

- **T1** (domain thuần): extension URN mới (`identifiers.ts`); `dto.ts` (`QueueStatus` + `planned-remote`, `QUEUE_STATUS_LABEL`, trường mới của `QueueItem`); `queue.ts` (`buildCheckIn` remote, `toQueueItem`, `sortQueue` 4 nhóm + khóa recall theo chuyên khoa); `eta.ts` (mới); `reminder.ts` (mới); test giờ-ảo mutation-first.
- **T2** (BFF): `AuditAction` mới; `store.ts` + `medplum.ts` (`arriveRemote`, `markNoShow`, `doctorP50`, nới `cancelVisit`, **`reminderContext` tối thiểu** — finding #3); route `GET /api/queue` làm giàu ETA hai lớp (bỏ ETA khi no-show — nit #7); route `POST /api/queue` nhận `remote` (route gán `appointment`, **làm giàu ETA phản hồi** — finding #1); `POST /api/queue/:id/checkin`, `.../no-show`, `GET .../reminder-preview` (**chặn `plannableVisits` → 409** — finding #4; `SOON_AHEAD` tham chiếu `DEFAULT_SPAM_POLICY` — nit #8); integration test thật (9/9).
- **T3** (web): `api.ts` (remoteRegister/arriveRemote/noShow/reminderPreview + type `ReminderPreview`); `queue/RemoteRegister.tsx`, `queue/ReminderPreview.tsx`; **`queue/labels.ts` (web-local, finding #2)**; `Queue.tsx` (nhóm "Đã đăng ký · chưa tới", ETA/nhãn no-show/cờ cảnh báo, nút Check-in / Gọi tiếp (chưa có mặt) / Xem trước tin nhắc; nhãn trạng thái từ labels.ts; nhãn chuyên khoa/ưu tiên từ `@phongmach/clinical` — đính chính finding 17, xem mục 7); `format.ts` thêm nhãn 4 action nhật ký mới; `PatientDetail.tsx` nối RemoteRegister. **0 import `@medplum/*`.**
- **T4** (nhãn + tài liệu + e2e): `Scope.tsx`, `DemoBanner.tsx`, `README.md` (Giới hạn), `docs/ke-hoach-trien-khai.md` (5.2/5.7), e2e `visit.mjs`.
- **T5**: logic sẵn sàng; worker nền tùy chọn chưa nối (cờ tắt mặc định).
