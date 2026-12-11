## T-IDP — Xác thực nhân viên thật (thay DEMO_AUTH=1)

Phương án đã chốt với chủ dự án: **B — IdP riêng UNIGIS**, M0 là IdP tối giản **nhúng trong BFF** theo ranh giới OIDC-ready (M1 có thể tách IdP riêng mà giữ nguyên interface). Người tạo nhân viên = chủ phòng khám (owner/admin); hạ tầng `node:sqlite` chấp nhận cho pilot.

Mở PR để review trước khi merge.

### Phạm vi

- Đăng nhập thật bằng mật khẩu (Argon2id), MFA/TOTP (RFC 6238, forced-enrollment cho owner/doctor), vòng đời phiên: access token ~15′ + refresh opaque một-lần qua kho thu hồi được; logout/thu hồi `sid`.
- Bỏ `DEMO_AUTH=1` khỏi đường chạy thật. Thay bằng `AUTH_MODE` (enum, **không mặc định**); `real` và `demo` **loại trừ nhau** (route demo không đăng ký ở mode real). Chế độ demo giữ lại có nhãn cho diễn tập.
- Web: `Login.tsx` form mật khẩu + bước MFA/enroll + chọn tenant; `api.ts` thêm `login/mfa/select-tenant/refresh/logout`; `Scope.tsx` chuyển xác thực sang **REAL** (SMS-OTP vẫn **SIMULATED** có nhãn); `DemoBanner.tsx` bỏ "Chưa có xác thực thật" khỏi đường thật.

### Thành phần mới (BFF)

- `services/bff/src/identity/*` — Argon2id, TOTP (AES-256-GCM mã hóa bí mật), rate-limit, connector SMS-OTP mô phỏng-có-nhãn, `IdentityStore` + `StaffClaim` (ranh giới OIDC-ready).
- `services/bff/src/sessionStore.ts` — kho phiên/refresh `node:sqlite` thu hồi được: create/consume/revoke, consume nguyên tử một-lần + phát hiện replay ⇒ thu hồi `sid`.
- `session.ts` — access/refresh/mfa/pre-tenant token; `verify` kiểm exp + `typ` + thu hồi `sid`. `config.ts`/`server.ts` — hợp đồng cấu hình (khóa bắt buộc ở real, cấm sinh ngẫu nhiên, `REFRESH_SECRET ≠ SESSION_SECRET`), fail-fast trước khi listen.

### Bất biến bắt buộc — tái chứng minh bằng mutation testing (RED proof)

- **Tenant chỉ từ JWT đã ký, không từ tham số request** — B2 (đơn vị + integration real + demo), B2b (pre-tenant/allow).
- **Audit login/denied fail-closed TRƯỚC khi trả dữ liệu, không PII** — B3.
- **BFF là lớp duy nhất gọi Medplum; web 0 import `@medplum/*`** — B0.
- Thêm: B4 (forced-enrollment TOTP), B5 (refresh một-lần + replay ⇒ thu hồi), B6 (AUTH_MODE không default, hai mode loại trừ), B7 (danh tính người ký chốt lúc tạo mục, không lấy từ phiên sống — integration trên Medplum thật).

Mỗi chốt có bài test được xác nhận **ĐỎ khi gỡ chốt** rồi khôi phục xanh (chi tiết trong `.agents/tasks/phongmach-t-idp-staff-auth/verification.md`). Thiết kế đã REVIEW: `review.json` = **APPROVED**.

### Verify (báo kết quả từng lệnh)

| Lệnh | Kết quả |
|---|---|
| `pnpm typecheck` | PASS — 7 package + bff + web |
| `pnpm test` | PASS — bff 168, web 234, clinical 83, print 4, trial 13 |
| `pnpm --filter @phongmach/bff test:integration` | PASS — 4 file, 81 bài trên Medplum thật (gồm B2 + B7) |
| `pnpm --filter @phongmach/clinic-web build` | PASS — vite + PWA |
| `pnpm --filter @phongmach/clinic-web e2e:visit` | PASS — 26/26 trên bản build preview |

Lưu ý F5 (hạn mức đăng nhập Medplum 5/phút/IP): một số `429` ở khâu seed là tương tác môi trường, không phải lỗi mã.
