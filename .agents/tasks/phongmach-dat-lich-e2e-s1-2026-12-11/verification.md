# Kiểm chứng: đặt lịch/nhắc giờ sau khi gộp vào main

## Chạy sau rebase/trên origin/main

Mã kiểm: nhánh `test/dat-lich-e2e-s1` = `origin/main` `8053a29` (đã gồm PR #35 `feat/dat-lich-nhac-gio`, merge `a18d568`) + 1 commit tài liệu (`bd159f1`, chỉ `env-plan.md`). Ngày chạy 11/12/2026, Windows, Node 22, pnpm 12.8.1.

Môi trường riêng theo `env-plan.md`: Medplum `phongmach-medplum-e2es1` ở `localhost:8303` (hạn mức đăng nhập mặc định 5 lần/phút/IP), BFF `127.0.0.1:8130` (`AUTH_MODE=demo`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`), seed `SEED_PATIENTS=5`. Không đụng stack `phongmach-medplum` (8103) hay các stack khác.

**Kết quả e2e chính thức: `pnpm e2e` trên bản build, 72 pass / 0 fail / 0 skip, exit 0** (cùng cách CI chạy: `vite build` + `preview`). Lỗi bước 13 của `e2e:conflict` trên Vite dev là lỗi đã biết, có từ trước PR #35, đang được sửa ở PR #34 (xem dưới).

| Lệnh | Exit | Pass | Fail | Skip | Log |
|---|---|---|---|---|---|
| `pnpm typecheck` | 0 | 8/8 gói | 0 | 0 | `logs/typecheck.log` |
| `pnpm test` | 0 | 719 (7 node:test + 712 vitest trong 8 gói) | 0 | 0 | `logs/test.log` |
| `pnpm --filter @phongmach/bff test:integration` (Medplum thật 8303) | 0 | 105 (6 tệp) | 0 | 0 | `logs/integration.log` |
| `pnpm e2e`, giao diện bản build (`vite build` + `preview` ở 5391, như CI) | 0 | 72 (smoke 13, visit 29, offline 16, conflict 14) | 0 | 0 | `logs/e2e-build.log` |
| `pnpm e2e`, giao diện Vite dev (5390, như `env-plan.md`) | 1 | 70 (smoke 13, visit 29, offline 16, conflict 12) | 1 (conflict bước 13) | 0 (bước 14 không chạy vì bước 13 hỏng) | `logs/e2e-dev-run1.log` |
| `e2e:conflict` chạy lại trên Vite dev sau 65 giây | 1 | 12 | 1 (bước 13, giống hệt) | 0 | `logs/e2e-conflict-dev-rerun1.log` |
| `e2e:conflict` riêng trên bản build | 0 | 14 | 0 | 0 | `logs/e2e-conflict-build.log` |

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

### Stack đang chạy (để bước S1 dùng tiếp)

| Thành phần | Địa chỉ | PID / tên |
|---|---|---|
| Medplum | `http://localhost:8303` | compose project `phongmach-medplum-e2es1` |
| BFF | `http://127.0.0.1:8130` | PID 24404 (node) |
| Web Vite dev | `http://127.0.0.1:5390` | PID 18144 (node), vỏ pwsh 30944 |
| Web bản build (preview) | `http://127.0.0.1:5391` | PID 43848 (node), vỏ pwsh 39804 |
Đối chứng `cd12c7f` (BFF 8131, Vite dev 5392) đã tắt theo PID và worktree tạm `.worktrees/pre35-dev` đã gỡ (`git worktree remove`) sau khi chạy xong.

Tắt (chỉ của phiên này, theo PID, không theo tên tiến trình):

```powershell
Stop-Process -Id 24404, 18144, 30944, 43848, 39804
docker compose -p phongmach-medplum-e2es1 --project-directory infra/medplum/.stack-e2es1 -f infra/medplum/docker-compose.yml down        # giữ volume
# Xóa hẳn khi xong việc:
docker compose -p phongmach-medplum-e2es1 --project-directory infra/medplum/.stack-e2es1 -f infra/medplum/docker-compose.yml down -v; Remove-Item -Recurse infra/medplum/.stack-e2es1
```

Ghi chú: `.gitignore` của repo bỏ qua `*.log`, nên các log thô chỉ nằm trên đĩa trong `logs/` của worktree này, không có trong commit (ảnh `FAILED-*.png`, tệp `.pid` và script khởi động thì có). `bff.log`, `web.log`, `preview.log` vẫn đang được tiến trình ghi tiếp. Log ghi qua `*>` của PowerShell nên chữ tiếng Việt bị lỗi mã hóa (mojibake), số liệu và đường dẫn vẫn đọc được.
