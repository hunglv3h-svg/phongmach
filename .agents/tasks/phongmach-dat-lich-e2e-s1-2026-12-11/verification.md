# Kiểm chứng: đặt lịch/nhắc giờ sau khi gộp vào main

## Chạy sau rebase/trên origin/main

Mã kiểm (các lần chạy đầu): nhánh `test/dat-lich-e2e-s1` = `origin/main` `8053a29` (đã gồm PR #35 `feat/dat-lich-nhac-gio`, merge `a18d568`) + 1 commit tài liệu (`bd159f1`, chỉ `env-plan.md`). Lần chạy e2e cuối: HEAD `90a61a5` (thêm ca âm S1 `d514285` và gộp `origin/main` `bac09f9`, xem dưới). Ngày chạy 11/12/2026, Windows, Node 22, pnpm 12.8.1.

Môi trường riêng theo `env-plan.md`: Medplum `phongmach-medplum-e2es1` ở `localhost:8303` (hạn mức đăng nhập mặc định 5 lần/phút/IP), BFF `127.0.0.1:8130` (`AUTH_MODE=demo`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`), seed `SEED_PATIENTS=5`. Không đụng stack `phongmach-medplum` (8103) hay các stack khác.

**Kết quả e2e chính thức (lần chạy cuối, HEAD `90a61a5`, đã gồm ca âm S1): `pnpm e2e` trên bản build, 73 pass / 0 fail / 0 skip, exit 0** (smoke 13, visit 30, offline 16, conflict 14; cùng cách CI chạy: `vite build` + `preview`). Lần chạy đầu trên `8053a29`, trước khi thêm ca âm S1, được 72/0/0, exit 0. Lỗi bước 13 của `e2e:conflict` trên Vite dev là lỗi đã biết, có từ trước PR #35, đang được sửa ở PR #34 (xem dưới).

### Lần chạy cuối trên HEAD `90a61a5`

PR #37 (`docs/ke-hoach-tracker-sync`) đã vào `main` (`bac09f9`) trong lúc làm việc này và sửa đúng các dòng đặt lịch/nhắc giờ của `trang-thai-chuc-nang.md`. Để sửa tài liệu không xung đột, nhánh đã gộp `origin/main` (commit merge `90a61a5`, không xung đột). Giữa `8053a29` và `origin/main` không có thay đổi nào trong `apps/`, `services/`, `packages/`, `infra/` (`git diff --stat 8053a29 origin/main -- apps services packages infra` rỗng); PR #37 chỉ đổi tài liệu, `README.md`, `.github/workflows/ci.yml` và thêm `scripts/check-docx-sync.py`. Vì vậy kết quả typecheck/test/integration ở `8053a29` vẫn đúng cho mã chạy của HEAD. Riêng `pnpm e2e` được chạy lại đủ bộ trên HEAD để có một con số gồm cả ca âm S1:

```powershell
# BFF 8130 khởi động lại với AUDIT_FILE mới (23:28:17): logs/start-bff.ps1 -Tag final -> BFF_WRAPPER_PID=25496, /api/health 200
$env:E2E_URL = 'http://127.0.0.1:5391'   # bản build (preview), cùng Medplum riêng 8303
pnpm e2e *> logs/e2e-build-final.log      # E2E_EXIT=0
```

Kết quả từng bộ (dòng tổng kết trong `logs/e2e-build-final.log`): `Đạt 13/13` (smoke), `Đạt 30/30` (visit, bước 28 là ca âm S1), `Đạt 16/16` (offline), `Đạt 14/14` (conflict). Tổng 73 pass / 0 fail / 0 skip, exit 0. Không gặp HTTP 429.

### Bảng tổng hợp mọi lệnh đã chạy

| Lệnh | Exit | Pass | Fail | Skip | Log |
|---|---|---|---|---|---|
| `pnpm typecheck` | 0 | 8/8 gói | 0 | 0 | `logs/typecheck.log` |
| `pnpm test` | 0 | 719 (7 node:test + 712 vitest trong 8 gói) | 0 | 0 | `logs/test.log` |
| `pnpm --filter @phongmach/bff test:integration` (Medplum thật 8303) | 0 | 105 (6 tệp) | 0 | 0 | `logs/integration.log` |
| `pnpm e2e`, giao diện bản build (`vite build` + `preview` ở 5391, như CI) | 0 | 72 (smoke 13, visit 29, offline 16, conflict 14) | 0 | 0 | `logs/e2e-build.log` |
| `pnpm e2e`, giao diện Vite dev (5390, như `env-plan.md`) | 1 | 70 (smoke 13, visit 29, offline 16, conflict 12) | 1 (conflict bước 13) | 0 (bước 14 không chạy vì bước 13 hỏng) | `logs/e2e-dev-run1.log` |
| `e2e:conflict` chạy lại trên Vite dev sau 65 giây | 1 | 12 | 1 (bước 13, giống hệt) | 0 | `logs/e2e-conflict-dev-rerun1.log` |
| `e2e:conflict` riêng trên bản build | 0 | 14 | 0 | 0 | `logs/e2e-conflict-build.log` |
| **`pnpm e2e` trên HEAD `90a61a5`, bản build (5391), có ca âm S1** | **0** | **73** (smoke 13, visit 30, offline 16, conflict 14) | **0** | **0** | `logs/e2e-build-final.log` |
| `python scripts/check-docx-sync.py` sau khi sửa `trang-thai-chuc-nang.md` và chạy `python scripts/md-to-docx.py` | 0 | 2/2 tệp khớp | 0 | 0 | (in ra màn hình: `Khớp trang-thai-chuc-nang.docx: 156 mục, 15 tiêu đề, 13 bảng`) |

Các dòng đầu (typecheck, test, integration, e2e 72) chạy trên `8053a29`. Lệnh cụ thể và biến môi trường: `env-plan.md`, mục "Lệnh".

Dòng tổng kết trong log:
- `typecheck.log`: 8 gói `typecheck: Done` (`fhir-vn-model`, `catalogs`, `rules`, `clinical`, `print`, `trial`, `bff`, `clinic-web`).
- `test.log`: `# tests 7 / # pass 7 / # fail 0 / # skipped 0` (node:test), rồi vitest `Tests 54 passed`, `16 passed`, `28 passed`, `144 passed`, `4 passed`, `13 passed`, `250 passed` (19 tệp, `clinic-web`), `203 passed` (16 tệp, `bff`).
- `integration.log`: `Test Files 6 passed (6)`, `Tests 105 passed (105)`, `Duration 42.30s`.

Chi tiết `pnpm test`: 7 (`scripts`, `infra/medplum`) + 54 + 16 + 28 + 144 + 4 + 13 + 250 (`clinic-web`) + 203 (`bff`). Không gặp HTTP 429 lần nào (integration chạy một lượt; giữa các bước có chờ ≥ 65 giây).

### Lỗi đã biết trên Vite dev: `offline-conflict.mjs` bước 13 (OFF-8, 401 đúng lúc ký), sửa ở PR #34

Quyết định (người dùng, 11/12/2026): phương án A. Lấy lần chạy trên bản build (72/72) làm kết quả e2e chính thức, ghi lỗi này là lỗi đã biết, KHÔNG sửa ở nhánh này. Bản sửa nằm ở [PR #34](https://github.com/hunglv3h-svg/phongmach/pull/34) (`fix/off-8-r3`, "401 đúng lúc ký đóng kho trước khi kịp chuyển: đóng kho sau lượt đồng bộ"). Bài kiểm không bị tắt, bỏ qua hay nới.

Bằng chứng có từ trước PR #35 (chạy thật, không chỉ đọc mã): worktree tạm tách rời `.worktrees/pre35-dev` ở `cd12c7f` (origin/main ngay trước merge PR #35, `= a18d568^1`), BFF của chính bản đó ở `127.0.0.1:8131`, Vite dev ở `127.0.0.1:5392`, cùng Medplum riêng 8303 và cùng tệp phòng khám. Chạy `e2e:conflict` của chính bản `cd12c7f` 3 lần:

| Mã | Giao diện | Lần chạy | Kết quả bước 13 | Log |
|---|---|---|---|---|
| `cd12c7f` (trước PR #35) | Vite dev | 1 | xanh, 14/14 | `logs/e2e-conflict-pre35-dev-run1.log` |
| `cd12c7f` (trước PR #35) | Vite dev | 2 | ĐỎ, cùng lỗi "hết thời gian chờ: OFF-8: 401 lúc ký…" | `logs/e2e-conflict-pre35-dev-run2.log`, `logs/FAILED-conflict-2-pre35-run2.png` |
| `cd12c7f` (trước PR #35) | Vite dev | 3 | ĐỎ, cùng lỗi | `logs/e2e-conflict-pre35-dev-run3.log`, `logs/FAILED-conflict-2-pre35-run3.png` |
| `8053a29` (sau PR #35) | Vite dev | 2 | ĐỎ 2/2 | `logs/e2e-dev-run1.log`, `logs/e2e-conflict-dev-rerun1.log` |
| `8053a29` (sau PR #35) | bản build | 2 | xanh 2/2 | `logs/e2e-build.log`, `logs/e2e-conflict-build.log` |

Kết luận: bản trước PR #35 cũng hỏng ở đúng bước 13 với đúng thông điệp (2/3 lần), nên lỗi không do PR #35 gây ra. Đây là cuộc đua phụ thuộc thời gian: trên Vite dev, bản trước PR #35 hỏng 2/3 lần, bản sau PR #35 hỏng 2/2. Mẫu nhỏ như vậy không cho biết tỉ lệ hỏng có đổi hay không.

Triệu chứng: sau khi bài kiểm chặn `POST /api/visits/*/complete` bằng 401, máy bác sĩ về màn hình đăng nhập ("Phiên đã hết hạn: đăng nhập lại để đồng bộ 1 mục"), nhưng KHÔNG có iframe in (`print-frame`) và không có màn hình kết quả ký trong 30 giây. Tái hiện 2/2 lần trên Vite dev, 0/2 lần trên bản build. Ảnh: `logs/FAILED-conflict-2.png` (máy bác sĩ D ở màn hình đăng nhập). Không có lỗi console nào được ghi.

Nguyên nhân gốc (suy từ mã, khớp với triệu chứng; chưa gắn log thời điểm vào ứng dụng để đo):
1. `api.ts` gọi `onUnauthorized()` ngay khi nhận 401. `App.tsx` đặt `auth = undefined`, `useLocalStore` chạy hàm dọn và `close()` kho IndexedDB.
2. Cùng lúc, `SyncEngine.runOnce` (`local/sync.ts`) nhận `paused`, rồi `settleFocus` gọi `promote` = `offlinePart()` (`local/client.ts`): đọc kho mã hóa, `aliases`, `localPrescriptionCode`, rồi commit. Đây là bước chuyển mục sang dạng ký khi mất mạng.
3. Nếu kho bị đóng TRƯỚC khi commit này xong, `promote` ném lỗi, `run()` nuốt lỗi, `outcome()` thấy `promoted = false` và `ops()` ném lỗi, nên `complete()` không in. Nhánh cứu ở `outcome()` (bất biến K) chỉ phủ trường hợp kho đóng SAU khi đã chuyển xong.
4. Bản dev của React (StrictMode, mã không gộp, chậm hơn) làm bước 2 chậm hơn bước 1, nên thua cuộc đua. Bản build nhanh hơn nên thắng, vì vậy CI (dùng `preview`) xanh: lần chạy CI `48814052245` trên `8053a29` có `e2e:conflict` xanh.

Không do PR #35: `git diff a18d568^1 8053a29` không đổi `local/client.ts`, `local/sync.ts`, `print.ts`, `useLocalStore.ts`, `offline-conflict.mjs`; `api.ts` chỉ thêm kiểu và lời gọi mới, `App.tsx` chỉ thêm prop `mode` cho `Shell`. Đây là cuộc đua có sẵn trong đường ký khi hết phiên (OFF-8), nằm ngoài phạm vi đặt lịch/nhắc giờ. Lần chạy đối chứng ở `cd12c7f` phía trên đã xác nhận điều này.

## Ca âm S1: client không được tự đặt priority khi đăng ký từ xa

Bản sửa: commit `aa83069` (có trong main), `services/bff/src/routes/clinical.ts`, route `POST /api/queue`: `const priority = remote ? 'appointment' : body.priority;`. Trước bản sửa, route chỉ đặt `appointment` khi client KHÔNG gửi `priority` (`remote && !clientSentPriority ? 'appointment' : body.priority`), nên phụ tá gửi `remote: true, priority: 'urgent'` là chen được hàng.

| Lớp | Ca âm | Có sẵn / mới | Khẳng định |
|---|---|---|---|
| Integration (Medplum thật) | `services/bff/test/integration/remote.test.ts`, ca "đăng ký từ xa LUÔN là appointment: phụ tá gửi priority:urgent vẫn bị ép về appointment (chống chen hàng)" | có sẵn (thêm cùng `aa83069`) | 201, `status = planned-remote`, `item.priority = appointment`, và Encounter đọc thẳng từ Medplum có mã priority `appointment` |
| e2e (Chromium + BFF + Medplum thật) | `apps/clinic-web/e2e/visit.mjs`, bước 28 "ca âm S1: phụ tá đăng ký từ xa kèm priority:urgent -> server bỏ qua, lượt vẫn là appointment" | MỚI, commit `d514285` | phiên `noi-assistant` gọi `POST /api/queue` với `remote: true, priority: 'urgent'`: 201, `status = planned-remote`, `item.priority = appointment`, và `GET /api/queue` đọc lại cũng là `appointment` |

Trước bước này e2e không có ca nào gửi `priority` kèm `remote: true` (chỉ có `regRemote` không gửi priority), nên ca e2e là mới. `e2e:visit` giờ có 30 bước (trước là 29).

Chứng minh đỏ/xanh (11/12/2026, cùng stack riêng 8303/8130, e2e trên bản build 5391):

| Bước | Mã server | Integration `remote.test.ts` | e2e `e2e:visit` | Bằng chứng |
|---|---|---|---|---|
| ĐỎ | hunk của `aa83069` tạm hoàn tác trong `clinical.ts` (chưa commit), BFF khởi động lại | exit 1: 1 fail / 11 pass; `expected 'urgent' to be 'appointment'` ở `remote.test.ts:102` | exit 1: 27 pass, hỏng ở bước 28; `actual 'urgent'`, `expected 'appointment'` ở `visit.mjs:563` | `s1-red.txt` (có kèm `git diff` của hunk đã gỡ) |
| XANH | `git checkout -- services/bff/src/routes/clinical.ts`, BFF khởi động lại | exit 0: 12/12 pass | exit 0: 30/30 pass | `s1-green.txt` |

Sau khi khôi phục, `git diff --stat -- services/bff/src` rỗng (ghi trong `s1-green.txt`): mã server về đúng nguyên trạng. Không gặp HTTP 429 (giữa các lần chạy có chờ 65 giây). Lệnh integration dùng `pnpm --filter @phongmach/bff exec vitest run --config vitest.integration.config.ts test/integration/remote.test.ts` để chạy đúng tệp có ca S1. BFF khởi động lại bằng `logs/start-bff.ps1` (cùng biến môi trường như `env-plan.md`, log `logs/bff-s1-red.log`, `logs/bff-s1-green.log`).

## Nhắc giờ chờ (finding L1): đề xuất, chờ chủ dự án duyệt

`reminder-send` có trong union `AuditAction` (`services/bff/src/audit.ts:20`) nhưng không chỗ nào ghi action này; không có worker nhắc giờ, không có cờ bật/tắt, chỉ có route xem trước chạy thử (`GET /api/queue/:id/reminder-preview`, luôn `simulated: true`). Phân tích đủ ở `reminder-decision.md`.

- Phương án 1: nối worker T5 mô phỏng sau cờ `REMINDER_WORKER` (mặc định `0`). Khoảng 1–1,5 ngày công. Rủi ro chính: worker ghi chính Encounter mà lễ tân/bác sĩ đang thao tác bằng `If-Match`, nên check-in/no-show có thể nhận 409 giữa buổi trình diễn; thêm tải FHIR mỗi vòng; khách vẫn không nhận tin nào.
- Phương án 2: giữ mô phỏng, không worker, ghi rõ giới hạn. Dưới 1 giờ, không đổi hành vi.
- Khuyến nghị cho M0: **Phương án 2**. Trạng thái: **đề xuất, chờ chủ dự án duyệt**. Chưa sửa mã nguồn nào cho việc này (kể cả dòng chú thích ở `audit.ts:20` mà phương án 2 đề xuất). Đã ghi vào `trang-thai-chuc-nang.md` (dòng DAT-LICH ở bảng tiến độ và dòng "Nhắc giờ chờ qua SMS/Zalo").

## Tắt stack của phiên này (11/12/2026, sau lần chạy cuối)

Chỉ tắt những gì phiên này dựng, theo PID đã ghi khi khởi động và theo tên compose project, không theo tên tiến trình:

```powershell
taskkill /T /F /PID 25496   # BFF 8130 (logs/bff-final.pid), cả cây con: 9704, 39388, 38692, 42372, 12268 (node đang nghe 8130)
taskkill /T /F /PID 30944   # Vite dev 5390 (vỏ pwsh), cây con gồm 18144 (node đang nghe 5390)
taskkill /T /F /PID 39804   # preview 5391 (vỏ pwsh), cây con gồm 43848 (node đang nghe 5391)
docker compose -p phongmach-medplum-e2es1 --project-directory infra/medplum/.stack-e2es1 -f infra/medplum/docker-compose.yml down   # DOWN_EXIT=0
```

Chuỗi BFF trước đó (43024 ← … ← 18976, bước S1 xanh) đã tắt bằng `Stop-Process` theo PID trước khi khởi động BFF cho lần chạy cuối. Đối chứng `cd12c7f` (BFF 8131, Vite dev 5392) đã tắt theo PID và worktree tạm `.worktrees/pre35-dev` đã gỡ (`git worktree remove`) từ trước.

Kết quả kiểm sau khi tắt:
- `netstat -ano`: không còn tiến trình nghe ở 8130, 5390, 5391.
- `docker compose down` đã xóa 4 container `phongmach-medplum-e2es1-*` (medplum-server, init-data, postgres, redis) và mạng `phongmach-medplum-e2es1_default`; `docker ps -a --filter name=phongmach-medplum-e2es1` rỗng.
- Stack của phiên khác không bị đụng: 42 container khác (`phongmach-medplum-*` ở 8103, `ttchgis-demo-*`, `ttchgis-bn-anh-*`, `runner-*`) có mặt cả trước và sau, `Compare-Object` tên container không ra khác biệt. `phongmach-medplum-medplum-server-1` vẫn `Up 36 hours`, `http://localhost:8103/healthcheck` trả 200.
- Giữ lại volume `phongmach-medplum-e2es1_medplum-data`, `phongmach-medplum-e2es1_postgres-data` và thư mục `infra/medplum/.stack-e2es1/` (đã gitignore) để có thể chạy lại. Xóa hẳn khi không cần nữa:

```powershell
docker compose -p phongmach-medplum-e2es1 --project-directory infra/medplum/.stack-e2es1 -f infra/medplum/docker-compose.yml down -v; Remove-Item -Recurse infra/medplum/.stack-e2es1
```

Ghi chú: `.gitignore` của repo bỏ qua `*.log`, nên các log thô chỉ nằm trên đĩa trong `logs/` của worktree này, không có trong commit (ảnh `FAILED-*.png`, tệp `.pid` và script khởi động thì có). Các log ghi trước lần chạy cuối bị lỗi mã hóa chữ tiếng Việt (mojibake) vì ghi qua `*>` của PowerShell; số liệu và đường dẫn vẫn đọc được. `logs/e2e-build-final.log` đọc được bình thường.
