# T-EGR-2 (kiểm soát egress, phần Medplum): bằng chứng (18/12/2026)

## Host Medplum 5.2.0 tự gọi ra (đọc mã trong image `medplum/medplum-server:5.2.0`, Node 24.18.1)

| Host | Khi nào | Xử lý |
|---|---|---|
| `api.pwnedpasswords.com` (thư viện `hibp` 14.1.3, F2) | `setPassword` (setpassword, changepassword, super/setpassword), `createUser` (newuser); không có công tắc | Cho phép qua proxy |
| `meta.medplum.com/releases/latest.json?a=server&c=<phiên bản>&base=<baseUrl>` (F7, `warnIfNewerVersionAvailable` trong `initApp`) | mỗi lần khởi động, trừ `NODE_ENV=test` | Chặn: server log `Failed to check for newer version: fetch failed`, chạy tiếp |
| AWS SES | `emailProvider ||= smtp ? 'smtp' : 'awsses'` | Chặn; `setup.mjs` đặt `emailProvider: 'none'` |
| reCAPTCHA, Google, OpenAI, Lambda, S3, Fission | chỉ khi cấu hình | Chặn (đang tắt) |
| URL người dùng đặt (Subscription rest-hook, IdP ngoài, `jwksUri`) | `safeFetch` với `dispatcher: safeAgent` riêng | Không theo proxy toàn cục, mạng internal chặn hẳn |

## Thay đổi

- `infra/medplum/docker-compose.yml`: mạng `default` của project là `internal: true`; `egress-proxy` (squid
  `ubuntu/squid:6.13-25.04_beta`) và `medplum-ingress` (socat `alpine/socat:1.8.0.3`, mang cổng `MEDPLUM_PORT`) có thêm mạng
  `outside`; medplum-server có `NODE_USE_ENV_PROXY=1`, `HTTPS_PROXY`/`HTTP_PROXY=http://egress-proxy:3128`, `NO_PROXY`.
- `infra/medplum/egress/squid.conf` (chỉ `CONNECT` 443 tới allowlist, còn lại `deny all`), `egress/allowlist.txt`
  (`api.pwnedpasswords.com` kèm lý do). Đường dẫn qua `MEDPLUM_EGRESS_DIR` (mặc định `./egress`) cho stack dùng
  `--project-directory` khác (`experiments/stack-do.mjs` đặt sẵn).
- `infra/medplum/check-egress.mjs` (mới, thêm vào CI job integration sau `check-security.mjs`).
- `setup.mjs`: `emailProvider: 'none'`.
- `apps/clinic-web/e2e/visit.mjs` bước 22: xem mục "e2e" dưới đây.

## Bằng chứng (stack riêng `phongmach-medplum-egr2`, cổng 8603, `stack.ps1`; không đụng 8103)

| Tệp | Nội dung | Kết quả |
|---|---|---|
| `check-egress.txt` | 8 mục: HIBP 200 qua proxy; example.com, meta.medplum.com bị proxy chặn; gọi thẳng (tắt proxy) `EAI_AGAIN`; log squid có TCP_DENIED/TCP_TUNNEL | 8/8 PASS, exit 0 |
| `proxy-log.txt` | access.log squid + log Medplum | `TCP_DENIED/403 CONNECT meta.medplum.com:443` lúc Medplum khởi động; `TCP_DENIED example.com`; `TCP_TUNNEL/200 api.pwnedpasswords.com`; Medplum `Failed to check for newer version: fetch failed` |
| `hibp-probe.txt` | Kiểm tra mật khẩu lộ của chính Medplum (`/admin/super/setpassword`) | mật khẩu ngẫu nhiên 200; `"password"` 400 `Password found in breach database` (HIBP thật đã chạy qua proxy) |
| `mutations.txt` (`mutations.sh`) | 4 đột biến, mỗi cái dựng lại stack | xem bảng dưới |
| `integration.txt` | `pnpm --filter @phongmach/bff test:integration` trên 8603 | 6 tệp, 106 bài xanh |
| `seed-8603.txt` | `pnpm seed` (SEED_PATIENTS=5) | exit 0 |
| `typecheck-test.txt` | `pnpm typecheck && pnpm test` | exit 0 |
| `e2e-egr2-fix-1.txt`, `e2e-egr2-fix-2.txt` | `pnpm e2e` (`e2e-dev.ps1`: BFF 8630, Vite 5690, Medplum 8603 có egress) | 13/13, 30/30, 18/18, 14/14, hai lần |

Đột biến (`mutations.txt`):

| Đột biến | Đỏ |
|---|---|
| 1. mạng mặc định `internal: false` | check-egress: 2 mục "gọi thẳng không qua proxy" HTTP 200, exit 1 |
| 2. squid `http_access allow all` | check-egress: example.com và meta.medplum.com HTTP 200, exit 1 |
| 3. bỏ `NODE_USE_ENV_PROXY` | check-egress: HIBP `EAI_AGAIN`, exit 1; hibp-probe: setpassword 500, exit 1 |
| 4. allowlist bỏ `api.pwnedpasswords.com` | check-egress: HIBP bị chặn, exit 1; hibp-probe: setpassword 500, exit 1 |
| Bản đúng (khôi phục) | check-egress exit 0, hibp-probe exit 0 |

## e2e: bước 22 của `visit.mjs`

Với compose mới, `pnpm e2e` hỏng ở `visit.mjs` bước 22 hai lần liên tiếp: `thiếu "Cho vào hàng chờ" trong nhật ký`
(`e2e-egr2-1.txt`, `e2e-egr2-rerun-1.txt`). Cùng stack, cùng dữ liệu nhưng dựng bằng compose của `origin/main` thì xanh
(`e2e-main-compose-1.txt`). Nguyên nhân: màn "Nhật ký truy cập" lấy 50 dòng mới nhất (`AuditLog.tsx`). Trong lần xanh, lượt
check-in của bài nằm ở dòng 43/90 của phòng khám Nội, tức chỉ còn cách mép cửa sổ 2 dòng. Trong lần đỏ, giao diện kịp hỏi lại
trạng thái cổng và gửi lại đơn thêm 3 lần (lúc chèn lỗi cổng ở bước 16), đẩy dòng đó ra ngoài. Số lần hỏi lại phụ thuộc thời
gian, nên chặng socat thêm vào là đủ làm lệch. Sửa ở test, không sửa sản phẩm: năm nhãn còn lại vẫn kiểm trên màn; riêng
`check-in` kiểm qua `GET /api/audit?limit=200` bằng phiên của chủ phòng khám. Gỡ bản sửa = test cũ, đã đỏ ở hai tệp trên.

## Chưa làm / ngoài phạm vi

- `infra/dev-up.sh` dựng hoặc dùng stack dùng chung 8103, nên không chạy ở đây. CI chạy cùng các bước
  (`setup.mjs` + `docker compose up -d` + seed + e2e) trên compose mới.
- Stack dùng chung 8103 (`phongmach-medplum`, dựng từ checkout gốc) vẫn chạy cấu hình cũ cho tới khi chủ dự án chạy lại
  `docker compose -f infra/medplum/docker-compose.yml up -d` ở đó (tạo lại container và mạng, giữ volume). Phiên này không làm.
- Chỗ hở `quotaAsBusy` của PR #53 (429 có thân không phải OperationOutcome từ proxy) không liên quan: cổng vào là socat
  chuyển nguyên TCP, không tự trả 429.
- Trên hạ tầng thật (cloud): T-IAC.

## Sửa theo review (/code-review medium trên PR #54)

| Lỗi | Sửa | Bằng chứng |
|---|---|---|
| 1. `check-egress` đọc log squid bằng `docker logs`, có thể chưa thấy dòng vừa ghi (entrypoint chép access.log ra stdout bằng `tail -F`) | Đọc thẳng `/var/log/squid/access.log` bằng `docker exec … cat`, thử lại tối đa ~10 giây | `review-fix-log-race.txt`: ngay sau khi gọi một host mới bị chặn, `docker logs` có lúc chưa có dòng (iana.org, mozilla.org: 0) còn access.log đã có (1). `check-egress-review-fix.txt`: 8/8, exit 0 |
| 2. Stack dựng theo mẫu `--project-directory` không đặt `MEDPLUM_EGRESS_DIR` thì squid không mount được tệp | `.agents/tasks/q-row-2026-12-17/stack.ps1` đặt `MEDPLUM_EGRESS_DIR`. Compose: healthcheck `squid -k check` + medplum-server `depends_on: egress-proxy (service_healthy)` | `review-fix-egress-dir.txt`: với Compose 5.7 cả bản cũ lẫn bản sửa đều dừng `up` (exit 1) và không khởi động Medplum, nên kịch bản "Medplum chạy, HIBP hỏng lặng lẽ" của review KHÔNG tái hiện được khi dựng mới. `depends_on` vẫn giữ để Medplum chỉ khởi động khi proxy đã sẵn sàng (kiểm tra phiên bản và HIBP đầu tiên đi qua proxy) |
| 3. `infra/dev-up.sh` ở checkout có `.env` luôn `docker compose up -d`, sau merge sẽ tạo lại stack dùng chung 8103 | Medplum đang healthy thì dùng lại nguyên trạng, không `up -d` (kể cả khi có `.env`) | `dev-up-reuse.test.sh` + `review-fix-dev-up.txt`: bản sửa PASS (docker chỉ được gọi `info`); `dev-up.sh` của origin/main FAIL (gọi `compose … up -d`) |

Stack riêng 8603 dựng lại với compose sửa: egress-proxy healthy trước, Medplum khởi động sau, `/healthcheck` 200.
