# Kiểm chứng: đặt lịch/nhắc giờ sau khi gộp vào main

## Chạy sau rebase/trên origin/main

Mã kiểm: nhánh `test/dat-lich-e2e-s1` = `origin/main` `8053a29` (đã gồm PR #35 `feat/dat-lich-nhac-gio`, merge `a18d568`) + 1 commit tài liệu (`bd159f1`, chỉ `env-plan.md`). Ngày chạy 11/12/2026, Windows, Node 22, pnpm 12.8.1.

Môi trường riêng theo `env-plan.md`: Medplum `phongmach-medplum-e2es1` ở `localhost:8303` (hạn mức đăng nhập mặc định 5 lần/phút/IP), BFF `127.0.0.1:8130` (`AUTH_MODE=demo`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`), seed `SEED_PATIENTS=5`. Không đụng stack `phongmach-medplum` (8103) hay các stack khác.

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

### Lỗi đỏ trên Vite dev: `offline-conflict.mjs` bước 13 (OFF-8, 401 đúng lúc ký)

Triệu chứng: sau khi bài kiểm chặn `POST /api/visits/*/complete` bằng 401, máy bác sĩ về màn hình đăng nhập ("Phiên đã hết hạn: đăng nhập lại để đồng bộ 1 mục"), nhưng KHÔNG có iframe in (`print-frame`) và không có màn hình kết quả ký trong 30 giây. Tái hiện 2/2 lần trên Vite dev, 0/2 lần trên bản build. Ảnh: `logs/FAILED-conflict-2.png` (máy bác sĩ D ở màn hình đăng nhập). Không có lỗi console nào được ghi.

Nguyên nhân gốc (suy từ mã, khớp với triệu chứng; chưa gắn log thời điểm vào ứng dụng để đo):
1. `api.ts` gọi `onUnauthorized()` ngay khi nhận 401. `App.tsx` đặt `auth = undefined`, `useLocalStore` chạy hàm dọn và `close()` kho IndexedDB.
2. Cùng lúc, `SyncEngine.runOnce` (`local/sync.ts`) nhận `paused`, rồi `settleFocus` gọi `promote` = `offlinePart()` (`local/client.ts`): đọc kho mã hóa, `aliases`, `localPrescriptionCode`, rồi commit. Đây là bước chuyển mục sang dạng ký khi mất mạng.
3. Nếu kho bị đóng TRƯỚC khi commit này xong, `promote` ném lỗi, `run()` nuốt lỗi, `outcome()` thấy `promoted = false` và `ops()` ném lỗi, nên `complete()` không in. Nhánh cứu ở `outcome()` (bất biến K) chỉ phủ trường hợp kho đóng SAU khi đã chuyển xong.
4. Bản dev của React (StrictMode, mã không gộp, chậm hơn) làm bước 2 chậm hơn bước 1, nên thua cuộc đua. Bản build nhanh hơn nên thắng, vì vậy CI (dùng `preview`) xanh: lần chạy CI `48814052245` trên `8053a29` có `e2e:conflict` xanh.

Không do PR #35: `git diff a18d568^1 8053a29` không đổi `local/client.ts`, `local/sync.ts`, `print.ts`, `useLocalStore.ts`, `offline-conflict.mjs`; `api.ts` chỉ thêm kiểu và lời gọi mới, `App.tsx` chỉ thêm prop `mode` cho `Shell`. Đây là cuộc đua có sẵn trong đường ký khi hết phiên (OFF-8), nằm ngoài phạm vi đặt lịch/nhắc giờ. Chưa sửa, chưa nới bài kiểm; chờ quyết định.

### Stack đang chạy (để bước S1 dùng tiếp)

| Thành phần | Địa chỉ | PID / tên |
|---|---|---|
| Medplum | `http://localhost:8303` | compose project `phongmach-medplum-e2es1` |
| BFF | `http://127.0.0.1:8130` | PID 24404 (node) |
| Web Vite dev | `http://127.0.0.1:5390` | PID 18144 (node), vỏ pwsh 30944 |
| Web bản build (preview) | `http://127.0.0.1:5391` | PID 43848 (node), vỏ pwsh 39804 |

Tắt (chỉ của phiên này, theo PID, không theo tên tiến trình):

```powershell
Stop-Process -Id 24404, 18144, 30944, 43848, 39804
docker compose -p phongmach-medplum-e2es1 --project-directory infra/medplum/.stack-e2es1 -f infra/medplum/docker-compose.yml down        # giữ volume
# Xóa hẳn khi xong việc:
docker compose -p phongmach-medplum-e2es1 --project-directory infra/medplum/.stack-e2es1 -f infra/medplum/docker-compose.yml down -v; Remove-Item -Recurse infra/medplum/.stack-e2es1
```

Ghi chú: `bff.log`, `web.log`, `preview.log` là bản chụp lúc commit; tiến trình vẫn ghi tiếp vào tệp gốc. Log ghi qua `*>` của PowerShell nên chữ tiếng Việt bị lỗi mã hóa (mojibake), số liệu và đường dẫn vẫn đọc được.
