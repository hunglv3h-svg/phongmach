# Backend Medplum cho PHONGMACH

Lõi dữ liệu y tế (FHIR R4) của dự án, theo mục 5.1 của báo cáo "Quản lý Phòng mạch Việt Nam v2.0".
Thư mục này chỉ phục vụ **dev / thử nghiệm**. Kế hoạch đầy đủ: [`docs/ke-hoach-trien-khai.md`](../../docs/ke-hoach-trien-khai.md).

## Chạy

Cần Docker (có `docker compose`), Node >= 18 và `openssl`.

```bash
node infra/medplum/setup.mjs                                   # sinh .env + config/medplum.config.json (không commit)
docker compose -f infra/medplum/docker-compose.yml up -d       # postgres 16, redis 7, medplum-server 5.2.0, proxy egress, cổng vào
node infra/medplum/check-security.mjs                          # smoke test bảo mật (tài khoản mặc định, tự đăng ký)
node infra/medplum/check-egress.mjs                            # Medplum chỉ ra được host trong egress/allowlist.txt
node infra/medplum/smoke-test.mjs                              # kiểm tra đầy đủ
```

Lần khởi động đầu mất khoảng 1 phút (chạy ~100 migration). Server ở `http://localhost:8103`
(`/healthcheck`, `/fhir/R4/metadata`).

Dừng và xóa dữ liệu: `docker compose -f infra/medplum/docker-compose.yml down -v`.

## Kiểm soát egress (T-EGR-2)

Mạng mặc định của project compose là `internal: true`: postgres, redis và medplum-server không ra được Internet, kể cả
gọi thẳng theo IP. Chỉ hai container có thêm mạng `outside`:

- `egress-proxy` (squid, [`egress/squid.conf`](egress/squid.conf)): chặn mặc định, chỉ cho `CONNECT` cổng 443 tới host trong
  [`egress/allowlist.txt`](egress/allowlist.txt). Medplum đi qua nó nhờ `NODE_USE_ENV_PROXY=1` + `HTTPS_PROXY` (Node 24 của
  image). Log: `docker compose -f infra/medplum/docker-compose.yml logs egress-proxy` (`TCP_DENIED` = bị chặn).
- `medplum-ingress` (socat): Docker không mở cổng cho container chỉ nằm trên mạng internal, nên cổng `MEDPLUM_PORT` (8103)
  trên máy đi qua container này, chuyển nguyên TCP vào Medplum. Địa chỉ cho BFF, demo, CI không đổi.

Host Medplum 5.2.0 tự gọi (đọc mã trong image) và cách xử lý:

| Host | Khi nào | Xử lý |
|---|---|---|
| `api.pwnedpasswords.com` (HIBP, F2) | đặt / đổi mật khẩu, tạo user; không tắt được | **Cho phép**. Chỉ gửi 5 ký tự đầu của SHA-1. Chặn thì các thao tác đó lỗi 500 `fetch failed` |
| `meta.medplum.com/releases` (kiểm tra phiên bản, F7) | mỗi lần khởi động; gửi kèm `baseUrl` của server; không tắt được | **Chặn**. Server chỉ ghi `Failed to check for newer version` rồi chạy tiếp |
| AWS SES | gửi email khi không có `smtp` (mặc định `emailProvider: awsses`) | **Chặn**; `setup.mjs` đặt `emailProvider: 'none'` (stack dựng trước đó: thêm tay vào `config/medplum.config.json`) |
| reCAPTCHA, đăng nhập Google, OpenAI, AWS Lambda/S3 | chỉ khi cấu hình | Chặn (đang tắt) |
| URL người dùng đặt: Subscription rest-hook, IdP ngoài, `jwksUri` | khi có tài nguyên trỏ ra ngoài | Chặn hẳn: Medplum gọi bằng dispatcher riêng, không qua proxy, nên mạng internal chặn. Cần IdP ngoài (T-IDP) thì phải mở theo cách khác |

Thêm host = sửa `allowlist.txt` kèm lý do, rồi `docker compose ... restart egress-proxy`. Seed demo không cần Internet ngoài HIBP.
Stack dựng với `--project-directory` khác (stack riêng, `experiments/stack-do.mjs`): đặt `MEDPLUM_EGRESS_DIR` là đường dẫn tuyệt
đối tới `infra/medplum/egress`. Stack đang chạy từ bản cũ nhận cấu hình mới khi chạy lại `docker compose ... up -d` (tạo lại
container và mạng, giữ volume).

Thử nghiệm hiệu năng và vòng đời phòng khám: xem [`experiments/`](experiments/README.md) (cần `setup.mjs --no-rate-limits`).

## Điều cần biết

- **Medplum không có trên npm dưới dạng `@medplum/server`.** Server được phát hành dưới dạng image Docker
  `medplum/medplum-server` (hoặc build từ mã nguồn). Các gói `@medplum/core`, `@medplum/fhirtypes`… có trên npm
  và dùng cho client / lớp Việt Nam hóa. Phiên bản được ghim ở `5.2.0`.
- **Siêu quản trị (T-SEC0).** Bản cài Medplum mặc định có `admin@example.com` / `medplum_admin` (F1). `setup.mjs` đặt
  `defaultSuperAdminEmail` / `defaultSuperAdminPassword` trong cấu hình nên Medplum tạo siêu quản trị
  `superadmin@phongmach.local` với mật khẩu ngẫu nhiên ngay ở lần khởi động đầu; tài khoản mặc định không bao giờ có.
  Tài khoản nằm ở `.env` (`MEDPLUM_ADMIN_EMAIL`, `MEDPLUM_ADMIN_PASSWORD`, không commit). Script dev (seed, kiểm thử tích
  hợp, smoke test, thử nghiệm) đọc qua `admin-credentials.mjs`: biến môi trường nếu có, không thì `.env` của stack có
  `MEDPLUM_PORT` trùng cổng của `MEDPLUM_URL`, ở thư mục này hoặc ở checkout gốc (worktree dùng chung stack dev).
  Không còn mật khẩu mặc định trong mã.
- **Stack dựng trước T-SEC0** (volume đã có `admin@example.com`): `node infra/medplum/secure-admin.mjs` đổi email và mật
  khẩu của tài khoản đó, ghi tài khoản mới vào `.env` của stack, thu hồi các phiên còn hạn. `infra/dev-up.sh` tự chạy
  bước này (stack đã khóa thì chỉ kiểm, một lần đăng nhập). Sau khi khóa stack dùng chung, nhánh nào chưa có T-SEC0 sẽ
  đăng nhập siêu quản trị thất bại cho đến khi rebase lên `main`; demo Docker phải dựng lại với `--env-file` (README gốc).
  Stack dựng từ thư mục khác (không thấy `.env` ở đây lẫn ở checkout gốc): script chỉ kiểm được, bằng
  `MEDPLUM_ADMIN_EMAIL` / `MEDPLUM_ADMIN_PASSWORD` trong môi trường; muốn đổi thì chạy ở thư mục đã dựng stack, hoặc
  dùng `--out` như với staging (mục dưới).
- **Đổi mật khẩu siêu quản trị không cần HIBP:** `node infra/medplum/secure-admin.mjs --rotate` (định kỳ hoặc khi nghi
  lộ). Script băm bcrypt bằng chính image `medplum/medplum-server` đang ghim (`docker run`, mật khẩu qua biến môi trường)
  rồi siêu quản trị `PATCH` `User` của mình (`passwordHash`), thu hồi các `Login` trong 15 ngày gần nhất (refresh token
  sống 2 tuần) như Medplum tự làm khi đổi mật khẩu. Đã chạy thử khi chặn `api.pwnedpasswords.com` trong container
  (`extra_hosts` trỏ về 127.0.0.1): `/auth/changepassword` của Medplum trả 500 `fetch failed`, còn script đổi được và mật
  khẩu cũ bị từ chối. Cần Docker có image Medplum trên máy chạy script.
  Trong lúc đổi, `.env` giữ cả tài khoản cũ (`MEDPLUM_ADMIN_EMAIL_PREVIOUS`, `MEDPLUM_ADMIN_PASSWORD_PREVIOUS`) cho tới khi
  tài khoản mới đăng nhập được. PATCH báo lỗi thì script hỏi máy chủ bằng cả hai tài khoản: còn nhận tài khoản cũ thì
  trả lại `.env` cũ, nhận tài khoản mới thì đi tiếp, không rõ thì để nguyên cả hai và lần chạy sau thử cả hai.
  **Staging** (tài khoản nằm trong kho bí mật, không có `.env` ở thư mục chạy):
  `MEDPLUM_URL=https://… MEDPLUM_ADMIN_EMAIL=… MEDPLUM_ADMIN_PASSWORD=… node infra/medplum/secure-admin.mjs --rotate --out <tệp>`.
  Tài khoản mới ghi ra `<tệp>` (quyền 600, đặt ngoài kho mã); đưa vào kho bí mật rồi xóa tệp. Kho bí mật chưa kịp cập nhật
  mà chạy lại với cùng `--out` thì script tự thử cả tài khoản trong tệp đó.
- **Medplum gọi `api.pwnedpasswords.com` mỗi lần tạo user hoặc đặt mật khẩu**, không có công tắc cấu hình
  (quan sát trong mã nguồn server 5.2.0: `newuser`, `setpassword`, `changepassword`; thử thật với `newuser`). Mạng không ra được host đó thì các thao tác
  này lỗi `fetch failed`. Bản cấu hình ở đây tắt tự đăng ký (`registerEnabled: false`). Host này nằm trong allowlist egress
  (mục "Kiểm soát egress" ở trên).
- Hạn mức mặc định, đếm theo IP: đăng nhập (`/auth/login`) 5 lần/phút; lấy token (`/oauth2/*`, BFF dùng) 160 lần/phút
  (`defaultAuthRateLimit`). FHIR 50.000 điểm/phút/người dùng (đọc = 1, tìm = 20, ghi = 100,
  tức khoảng 500 lần ghi/phút), mỗi project gấp 10 lần. Nhập dữ liệu hàng loạt sẽ chạm hạn mức; `batch` vẫn trả
  HTTP 200 còn từng phần tử bên trong trả 429, nên phải kiểm tra từng phần tử.
- **Nâng hạn mức FHIR theo project (T-QUOTA).** Hạn mức FHIR của một project nâng được qua mảng
  `Project.systemSetting` với hai setting `valueInteger`: `userFhirQuota` (điểm/phút cho mỗi user của project) và
  `totalFhirQuota` (tổng điểm/phút của mọi user trong project; **mặc định = 10× hạn mức mỗi user**). Phòng khám thử
  của bài T6/e2e-cycles và phòng khám buổi-thử đặt **cả hai = 1.000.000 điểm/phút** trong
  `services/bff/scripts/{e2e-clinic,trial/clinic}.ts`, để chạy 100 chu kỳ ngắt/khôi phục mạng + đồng bộ 40 ca ≤ 60s
  không chạm trần. Vì phòng khám thử chỉ có MỘT tài khoản máy, trần tổng-project mặc định (500.000) bằng đúng trần
  mỗi-user cũ nên là nút thắt — phải nâng cả hai. Đây là bump **theo-project có chủ đích**, KHÔNG tắt hạn mức toàn
  cục; luồng đo hiệu năng riêng vẫn dùng `setup.mjs --no-rate-limits` (xem [`experiments/`](experiments/README.md)).
  *Nội dung về cơ chế hạn mức Medplum đã diễn giải lại cho tuân thủ giấy phép.*
- **Tài khoản nhập dữ liệu (T-QUOTA-2).** Hạn mức riêng cho một tài khoản đặt ở `UserConfiguration.option` id `fhirQuota`, gắn vào
  `ProjectMembership.userConfiguration`; nó thắng `userFhirQuota` nhưng vẫn chịu `totalFhirQuota` của project, nên phải cộng thêm
  vào trần tổng. `pnpm tenant import-account <slug>` làm cả hai.
- `saveAuditEvents: true` được bật. Đọc và ghi sinh `AuditEvent` được lưu; **tìm kiếm thì không**.
- `Project/{id}/$expunge` xóa dữ liệu của project (kể cả `AuditEvent`) nhưng **không xóa `Binary`** (ảnh, PDF) lẫn file trên đĩa.
  Export cấp project (`$export`) không có `Binary` hay `AuditEvent` và có file `ClientApplication` chứa `secret`.
- `PUT /fhir/R4/Patient/{id}` với id do client chọn trả 404; ghi lặp lại được bằng `If-None-Exist` theo identifier.

## Smoke test kiểm tra gì

`check-security.mjs` (chạy ở CI sau kiểm thử tích hợp, chỉ đọc): đăng nhập `admin@example.com` / `medplum_admin` bị
từ chối; `/auth/newuser` và `/auth/newproject` bị từ chối vì `registerEnabled: false`. Ba yêu cầu này cùng hạn mức đăng
nhập 5 lần/phút; gặp 429 thì script chờ một phút rồi thử lại.

`smoke-test.mjs`: server lên, FHIR R4, tạo 2 phòng khám (mỗi phòng khám một `Project` + một `ClientApplication`), tạo
Patient/Encounter/Condition/MedicationRequest, tìm theo số điện thoại và CCCD, cách ly dữ liệu giữa hai phòng
khám (đọc/tìm/sửa chéo đều bị chặn), `AuditEvent`, lịch sử phiên bản, và tài khoản mặc định.
Mã thoát 1 nếu có mục `FAIL`; `WARN` không làm hỏng kết quả.

## Trước khi đưa lên production (chưa làm)

Kho bí mật thật cho cấu hình Medplum (khóa ký JWT, mật khẩu CSDL đang nằm trong `config/medplum.config.json`, không
commit nhưng là tệp rõ; T-IAC); TLS và reverse proxy (không cần chuyển tiếp IP thật của nhân viên cho Medplum: chỉ BFF gọi Medplum, xem T-QUOTA-2);
Postgres có sao lưu liên tục (WAL/PITR) và bản sao; Redis bền vững; kiểm soát egress trên hạ tầng thật (bản Compose đã có, T-EGR-2; trên cloud để T-IAC); giám sát và cảnh báo; chạy nhiều bản server sau bộ cân bằng tải. Không hạng mục nào ở đây đã
được kiểm chứng.
