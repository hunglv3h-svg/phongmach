# PHONGMACH

Phần mềm quản lý phòng mạch tư nhân (Việt Nam). Kế hoạch triển khai: [`docs/ke-hoach-trien-khai.md`](docs/ke-hoach-trien-khai.md).
Trạng thái ngày 17/10/2026 (`main` = `ae1f908`, CI xanh): **chức năng M0 đã đủ** — tiếp đón, hàng chờ, khám một trang, kê đơn có quy tắc, in A5 có QR, liên thông mô phỏng, ngoại tuyến trên từng máy (mất mạng vẫn tiếp đón, khám, ký, in; có mạng lại thì tự đồng bộ, không mất, không trùng), cách ly phòng khám và nhật ký truy cập. Ký số, cổng đơn thuốc quốc gia và nút "Gửi đơn qua Zalo" là **mô phỏng có nhãn**. Đã có **xác thực nhân viên thật** (mật khẩu + TOTP, `AUTH_MODE=real`; T-IDP) bên cạnh chế độ demo. Bài 20 chu kỳ ngắt mạng (M0-2) và bản 100 chu kỳ (T6) đã chạy xanh. Phiên thử với 3 bác sĩ (tiêu chí M0-1) đã chuẩn bị xong, **chưa đo**: xem [`docs/phien-thu-bac-si.md`](docs/phien-thu-bac-si.md). Hai lỗi đã biết cuối cùng của hàng đợi đồng bộ đã được làm lại (M0-S3.5c, PR #30). Còn lại tới M0: buổi thử thật với bác sĩ, và diễn tập trình diễn với máy dự phòng (M0-6: phần code đã có, còn quay video và diễn tập với người). Việc theo từng phiên: [`docs/prompts/README.md`](docs/prompts/README.md); bảng chức năng: [`trang-thai-chuc-nang.md`](trang-thai-chuc-nang.md). MVP trình nhà đầu tư dự kiến 13/11/2026.

## Cấu trúc

| Thư mục | Nội dung |
|---|---|
| `apps/clinic-web` | Ứng dụng phòng khám (PWA React + TypeScript + Vite): tiếp đón, hàng chờ, màn hình chờ, khám một trang, kê đơn, in, liên thông, thời gian khám, nhật ký truy cập. Ngoại tuyến nằm ở `src/local`: kho mã hóa trên máy (IndexedDB), hàng đợi đồng bộ, bộ đệm hồ sơ, chỉ báo mạng và danh sách "Chờ đồng bộ". Bài e2e ở `e2e/` |
| `services/bff` | BFF / Domain API (Fastify): lớp duy nhất gọi Medplum; tenant lấy từ phiên; hộp thư đi (outbox) và cổng đơn thuốc mô phỏng; in A5 có QR (mẫu ở `packages/print`); nhận thao tác làm lúc mất mạng (giờ máy khách, số tạm, nạp trước hàng chờ, ghi nhận lần in) |
| `packages/fhir-vn-model` | Mô hình dữ liệu Việt Nam trên FHIR: chuẩn hóa tên không dấu, số điện thoại, CCCD, dựng `Patient`, khóa tìm chính xác (từng từ của tên, 4 số cuối) và xếp hạng kết quả tìm |
| `packages/catalogs` | Danh mục **minh họa** (chưa duyệt y khoa): ICD-10, thuốc, đơn mẫu; tìm không dấu; sinh cách dùng và số lượng |
| `packages/rules` | Quy tắc kê đơn (hàm thuần, dùng chung giao diện và BFF): trùng hoạt chất, dị ứng, số ngày tối đa, thiếu CCCD, trẻ em, "chưa rõ dị ứng" khi mở hồ sơ lúc mất mạng |
| `packages/clinical` | Hàng chờ, sinh hiệu, dị ứng/tiền sử, đơn thuốc, outbox trên FHIR R4; gói hoàn tất lượt khám chạy lại được; đo thời gian phiên khám theo giờ máy chủ hoặc giờ máy khách (lượt làm lúc mất mạng) |
| `packages/print` | Mẫu in đơn A5 có mã QR, dùng chung cho BFF (in khi có mạng) và trình duyệt (in từ dữ liệu trên máy khi mất mạng) |
| `packages/trial` | Bộ ca khám mô phỏng và phiếu ca của phiên thử với bác sĩ (M0-1): 12 ca nội, 12 ca nhi, 3 + 3 ca làm quen. **Minh họa, chưa duyệt y khoa**; không vào giao diện, chỉ script và kiểm thử dùng |
| `infra` | `dev-up.sh` (dựng và chạy môi trường dev), `e2e-cycles.mjs` (bài 20 chu kỳ ngắt và khôi phục mạng trên phòng khám thử riêng), `trial.mjs` (chạy BFF và giao diện riêng cho phiên thử với bác sĩ, và bài diễn tập của nó) |
| `infra/medplum` | Backend Medplum (Docker Compose), smoke test, thử nghiệm hiệu năng và vòng đời phòng khám |
| `docs` | Kế hoạch triển khai; `phien-thu-bac-si.md` (cách chạy buổi thử M0-1, phiếu phản hồi, phiếu quan sát, mẫu biên bản); `phien-thu/ca-mo-phong.md` (bộ ca) |

## Chạy thử cục bộ

Cần Node >= 22, pnpm 12, Docker (có `docker compose`). Cách nhanh nhất, chạy lại nhiều lần được (cài pnpm nếu thiếu, bật dockerd trong sandbox, dựng Medplum, nạp dữ liệu demo lần đầu, chạy BFF và giao diện):

```bash
infra/dev-up.sh               # --stop để dừng BFF và giao diện; log ở /tmp/phongmach-dev/
```

Script in ra địa chỉ giao diện và dòng `E2E_URL=…` để chạy e2e. Giao diện mặc định ở cổng 5173; nếu cổng đó đang do tiến trình khác giữ (dự án khác trên cùng máy) thì script không đụng tới nó mà tự chọn cổng trống đầu tiên từ 5183. Muốn cố định cổng: `WEB_PORT=5190 infra/dev-up.sh`. Trên Windows xem thêm mục [Chạy trên Windows](#chạy-trên-windows).

Hoặc từng bước:

```bash
pnpm install
pnpm stack:up                 # PostgreSQL 16, Redis 7, Medplum 5.2.0; lần đầu mất khoảng 1 phút
node infra/medplum/secure-admin.mjs   # chỉ cần với stack dựng trước T-SEC0: khóa admin@example.com (dev-up.sh tự chạy)
pnpm seed                     # 2 phòng khám demo (cấp như `pnpm tenant create`), mỗi phòng 400 bệnh nhân giả (mất vài phút),
                              # kèm dị ứng, tiền sử và vài lượt khám cũ có đơn; SEED_PATIENTS=5 để nạp nhanh
AUTH_MODE=demo pnpm dev:bff   # BFF ở http://127.0.0.1:8110 (chế độ demo, có nhãn; cổng đơn thuốc MÔ PHỎNG, hộp thư đi chạy nền)
pnpm dev:web                  # giao diện ở http://127.0.0.1:5173
```

Để trình diễn, dùng bản build thay cho bản dev (bản dev của React gọi mọi hiệu ứng hai lần nên nhật ký truy cập có dòng "Mở hồ sơ" đôi):

```bash
pnpm --filter @phongmach/clinic-web build && pnpm --filter @phongmach/clinic-web preview   # http://127.0.0.1:4173
```

## Cấp phòng khám (T-TEN)

Một lệnh tạo phòng khám: Project riêng trên Medplum có `Project.link` tới project danh mục dùng chung, hạn mức FHIR riêng (1.000.000 điểm/phút), AccessPolicy `phongmach-bff` gắn vào tài khoản máy của BFF (chỉ những loại tài nguyên BFF dùng), tài khoản máy, và chủ phòng khám đầu tiên. Kết quả ghi vào sổ phòng khám `TENANTS_FILE` (mặc định `services/bff/.demo-tenants.json`; chứa bí mật tài khoản máy, không commit). BFF đang chạy đọc lại sổ khi tệp đổi: phòng khám mới dùng được ngay, tạm khóa có hiệu lực ngay, không cần khởi động lại.

```bash
pnpm tenant create an-binh Phòng khám An Bình   # chạy lại được: cập nhật cho khớp, không tạo trùng
pnpm tenant suspend an-binh                     # BFF từ chối mọi yêu cầu của phòng khám, kể cả phiên đang mở (403 tenant-suspended)
pnpm tenant reopen an-binh                      # dùng tiếp; phiên cũ còn hạn vẫn dùng được
pnpm tenant list                                # không in bí mật
```

- Chế độ demo (không đặt `STAFF_FILE`): chủ phòng khám là người dùng demo `<slug>-owner` trong sổ.
- Chế độ thật: đặt `STAFF_FILE` (cùng tệp BFF dùng) và `OWNER_LOGIN` (mã đăng nhập, thường là số điện thoại), tùy chọn `OWNER_NAME`. Lệnh in mật khẩu ban đầu **một lần**; lần đăng nhập đầu chủ phòng khám phải đăng ký TOTP.
- Chỉ `create` cần tài khoản siêu quản trị Medplum (`MEDPLUM_ADMIN_EMAIL`, `MEDPLUM_ADMIN_PASSWORD`), vì Medplum chỉ cho siêu quản trị tạo Project. Tạm khóa và mở lại chỉ sửa sổ, không gọi Medplum. BFF khi chạy không cầm quyền siêu quản trị.
- `pnpm tenant delete` chưa làm: xóa phòng khám thuộc T-OFFB.
- BFF dùng thêm loại tài nguyên FHIR mới: thêm vào `CLINIC_TYPES` trong `services/bff/scripts/medplum-admin.ts`, rồi chạy lại `pnpm tenant create <slug> <tên>` cho từng phòng khám để cập nhật AccessPolicy. Thiếu bước này thì Medplum trả 403 cho loại mới.
- `pnpm seed`, kiểm thử tích hợp, `pnpm e2e:cycles` và phiên thử cấp phòng khám qua cùng đường này.

## Chạy trên Windows

Đã chạy được trên Windows 11 với Git Bash (Git for Windows), Docker Desktop đang mở và Node 22. Gõ lệnh trong Git Bash, không phải PowerShell hay cmd:

```bash
infra/dev-up.sh                                 # dựng và chạy như trên Linux; in ra địa chỉ giao diện và E2E_URL
pnpm test
pnpm --filter @phongmach/bff test:integration
E2E_URL=http://127.0.0.1:5183 pnpm e2e          # dùng đúng E2E_URL mà dev-up.sh vừa in ra
infra/dev-up.sh --stop
```

- **Cổng.** Script không bao giờ dừng tiến trình không phải do nó chạy. Cổng 5173 đang do dự án khác giữ thì giao diện chạy ở cổng mới (từ 5183), nên e2e cần `E2E_URL`. Cổng 8110 (BFF) bị giữ thì script dừng và báo.
- **Chromium cho e2e.** `e2e/browser.mjs` tự tìm `chrome-headless-shell` của Playwright trong `%LOCALAPPDATA%\ms-playwright`, và không bao giờ dùng Chrome của hệ thống (nó mở vào phiên Chrome đang dùng). Chưa có thì cài: `pnpm --filter @phongmach/clinic-web exec playwright-core install chromium-headless-shell`. Muốn chỉ định tệp khác: đặt `CHROMIUM_PATH`.
- **Log và tệp PID** nằm ở `/tmp/phongmach-dev` của Git Bash, tức `%TEMP%\phongmach-dev`. BFF và giao diện chạy tiếp sau khi đóng cửa sổ Git Bash; dừng bằng `infra/dev-up.sh --stop` từ cửa sổ Git Bash nào cũng được.
- **Medplum dùng chung cho cả máy**, còn bí mật của nó (`infra/medplum/.env`, `config/`) nằm trong thư mục đã dựng stack và không commit. Chạy `dev-up.sh` ở thư mục khác (ví dụ một git worktree mới) thì script dùng lại stack đang chạy, không sinh mật khẩu mới. Nếu stack đang dừng, script báo cách bật lại; không xóa volume khi chưa hỏi chủ dự án.
- Thư mục chưa có `services/bff/.demo-tenants.json` thì `dev-up.sh` nạp thêm một cặp phòng khám demo mới vào Medplum. Muốn dùng lại cặp đã có, chép tệp đó từ thư mục cũ sang trước khi chạy.
- Tự gõ `pnpm` lần đầu mà Corepack hỏi xác nhận tải: `export COREPACK_ENABLE_DOWNLOAD_PROMPT=0` (`dev-up.sh` đã tự đặt).

## Demo bằng Docker

Dành cho buổi trình diễn với khách hàng: dựng giao diện và BFF trong Docker, **tái dùng** stack Medplum đang chạy sẵn trên máy (`phongmach-medplum`), **không** dựng lại backend. Cần Docker Desktop đang mở, Medplum đang chạy (`docker compose ls` thấy `phongmach-medplum running(5)`, hoặc `running(3)` nếu dựng trước T-EGR-2) và máy ra được Internet. Từ T-EGR-2, Medplum chỉ ra được `api.pwnedpasswords.com` qua proxy egress; kiểm tra phiên bản bị chặn, không ảnh hưởng seed (`infra/medplum/README.md`, mục "Kiểm soát egress"). Một dòng:

```bash
docker compose -p phongmach-demo --env-file "<thư mục đã dựng stack Medplum>/infra/medplum/.env" -f infra/demo/docker-compose.yml up -d --build
```

`--env-file` đưa tài khoản siêu quản trị của stack Medplum (`MEDPLUM_ADMIN_EMAIL`, `MEDPLUM_ADMIN_PASSWORD`) vào bước seed; tệp compose không chứa bí mật nào (T-SEC0). Trên máy dev này stack dùng chung dựng từ checkout gốc, nên là `infra/medplum/.env` ở đó. Stack còn tài khoản mặc định thì chạy `node infra/medplum/secure-admin.mjs` trước. Khóa ký phiên của BFF trong container không cố định: khởi động lại container thì đăng nhập lại; muốn giữ phiên thì đặt `SESSION_SECRET` (>= 32 ký tự) trong môi trường khi chạy lệnh trên. Sau mỗi lần đổi mật khẩu siêu quản trị (`secure-admin.mjs`), chạy lại lệnh trên để container `seed` nhận tài khoản mới (Docker khởi động lại thì `seed` chạy lại với tài khoản lưu lúc tạo container).

Lệnh này dựng hai thứ trong project **riêng** `phongmach-demo`:

- `seed`: nạp dữ liệu demo rồi thoát (chạy một lần, `restart: no`). Mặc định 300 bệnh nhân mỗi phòng khám, kèm lượt khám cũ và hàng chờ của hôm nay (mỗi phòng 6 ca: đang khám, đang chờ, đã xong); đặt `SEED_PATIENTS=50` trước lệnh để dựng nhanh. Chạy lại được: tạo có điều kiện theo UUID xác định nên không trùng. Ghi `/demo/.demo-tenants.json` vào named volume dùng chung `demo-tenants`.
- `web`: nginx phục vụ giao diện tĩnh **gộp** cả BFF (chạy trong cùng container, nghe `127.0.0.1:8110`), đọc `.demo-tenants.json` từ cùng volume. Web chỉ chạy sau khi `seed` xong (`depends_on … service_completed_successfully`).

Giao diện ở **http://localhost:8081** (dùng cổng **8081** vì 8080 trên máy đang bận). Mở trang này để trình diễn; đi qua kịch bản ở mục ["Đi qua kịch bản trình diễn"](#đi-qua-kịch-bản-trình-diễn).

Tài khoản/phòng khám demo (chọn phòng khám rồi chọn người dùng; chế độ demo `AUTH_MODE=demo` không có mật khẩu). Đường THẬT (`AUTH_MODE=real`) đăng nhập bằng mật khẩu + TOTP, xem mục "Xác thực nhân viên" dưới đây:

| Phòng khám (tenant) | Người dùng |
|---|---|
| `noi-tong-quat` (Nội tổng quát) | `noi-owner` (chủ), `noi-doctor` (bác sĩ), `noi-assistant` (phụ tá) |
| `nhi` (Nhi) | `nhi-owner` (chủ), `nhi-assistant` (phụ tá) |

Ví dụ nhanh: đăng nhập `noi-tong-quat` / `noi-doctor`, tìm `nguyen van an` để thấy bệnh nhân demo.

Xem log, dừng và dọn:

```bash
docker compose -p phongmach-demo -f infra/demo/docker-compose.yml logs -f          # theo dõi log (log seed có đường dẫn .demo-tenants.json + danh sách user demo)
docker compose -p phongmach-demo -f infra/demo/docker-compose.yml down              # DỪNG CHỈ web + seed; Medplum KHÔNG bị đụng
docker compose -p phongmach-demo -f infra/demo/docker-compose.yml down -v           # thêm xóa volume demo-tenants (lần sau seed lại)
```

> **Cảnh báo:** chỉ dùng `down`/`down -v` cho project `phongmach-demo`. **TUYỆT ĐỐI KHÔNG** chạy `down -v` (hay `down`) trên project `phongmach-medplum`: sẽ mất dữ liệu seed của backend đang chạy. Lệnh demo ở trên không recreate và không đụng tới các container Medplum.

Dữ liệu demo (`.demo-tenants.json`, chứa bí mật tài khoản máy Medplum) do `seed` tự sinh vào volume `demo-tenants` tại `/demo/.demo-tenants.json`; không nằm trên máy chủ host và không commit. Nhật ký truy cập của bản demo nằm cùng volume (`/demo/audit.ndjson`) nên còn nguyên qua các lần `up --build`.

**Nối Medplum.** Mặc định các container demo nối tới Medplum đang chạy qua `host.docker.internal:8103` (đã truyền `extra_hosts: host.docker.internal:host-gateway`). Đã kiểm chứng seed và BFF đăng nhập được qua địa chỉ này (dù Medplum đặt issuer/audience là `localhost`). Nếu trên máy khác việc đăng nhập qua `host.docker.internal` không chạy, phương án dự phòng: gắn compose demo vào network external của Medplum và trỏ `MEDPLUM_URL` tới tên service nội bộ — **chỉ** dùng network có sẵn, **không** định nghĩa lại service Medplum (để không recreate backend). Thêm vào `infra/demo/docker-compose.yml`:

```yaml
# ở từng service (seed, web): bỏ extra_hosts, thêm network của Medplum
    networks: [medplum]
    environment:
      MEDPLUM_URL: http://medplum-server:8103   # tên service trong project phongmach-medplum
# cuối file:
networks:
  medplum:
    external: true
    name: phongmach-medplum_default
```

## Đi qua kịch bản trình diễn

1. Đăng nhập **Phụ tá Nguyễn Thị Lan** (phòng khám Nội) → Tiếp đón → gõ `nguyen van an` → thấy dị ứng Penicillin → "Cấp số". Mở "Trần Thị Bình", đặt "Lịch hẹn" hôm nay rồi "Cấp số": hệ thống tự gắn "Đã hẹn", Bình được gọi trước. Mở "Màn hình chờ".
2. Đăng xuất, đăng nhập **BS. Lê Thị Thu Hà** → Hàng chờ → "Gọi vào khám" → nhập sinh hiệu, gõ tắt `viem hong` → chọn đơn mẫu "Viêm họng cấp có chỉ định kháng sinh". Hệ thống cảnh báo **dị ứng** (amoxicillin) và, nếu thêm paracetamol hai dạng, **trùng hoạt chất**; phải ghi lý do mới ký được. "Ký & In" mở hộp thoại in đơn A5 có mã QR. Ở màn hình kết quả, "Gửi đơn qua Zalo" (MÔ PHỎNG) chỉ mở bản xem trước tin nhắn: số điện thoại đã che, không có thuốc hay chẩn đoán.
3. "Liên thông": bấm "Mất kết nối cổng", kê tiếp cho Bình bằng nút "Kê lại đơn này". Đơn đã ký hiện "Chờ gửi lại" kèm lý do. Bật lại cổng: đơn tự gửi được, không mất.
4. **Ngắt mạng trên một máy.** Ngoại tuyến tính theo từng máy (hai máy không thấy nhau khi mất Internet), nên cả đoạn này làm trên máy bác sĩ, bác sĩ tự tiếp đón người mới đến. Vẫn là BS. Hà:
   - Lúc còn mạng, cấp số cho một bệnh nhân rồi mở "Hàng chờ" một lần: máy nạp trước hồ sơ và dị ứng của người đang chờ.
   - Ngắt mạng của trình duyệt: DevTools (F12) → Network → "Offline" (mọi thứ chạy trên localhost nên rút dây mạng không có tác dụng). Thanh trên đổi từ "Có mạng" sang "Mất mạng".
   - "Tiếp đón" → gõ tên người đang chờ: ô tìm ghi "Mất mạng: chỉ tìm trong N hồ sơ trên máy này", vẫn thấy dị ứng đã nạp. Tạo một bệnh nhân mới → "Cấp số": số có nhãn "(tạm)", hiện cả ở "Màn hình chờ".
   - "Hàng chờ" → "Gọi vào khám" người vừa tạo: máy chưa có dữ liệu dị ứng của người này nên đòi bác sĩ hỏi bệnh nhân và ghi lý do. "Ký & In": đơn A5 in từ dữ liệu trên máy, có nhãn "KÝ KHI MẤT MẠNG", mã đơn sinh ngay trên máy. Thanh trên ghi số mục chờ đồng bộ.
   - Ở màn hình kết quả ký, "Gửi đơn qua Zalo" vẫn mở được bản xem trước tin nhắn (nhãn "MÔ PHỎNG: không có tin nhắn nào được gửi"): chỉ dựng từ dữ liệu trên màn hình, không gọi mạng.
   - Bỏ "Offline": các mục tự gửi, thanh trên về "Đã đồng bộ hết". Máy chủ có đúng một bệnh nhân, một lượt khám, một đơn trùng mã đã in, và giữ số tạm nếu chưa ai lấy số đó.
   - Làm đoạn này trên bản build (`preview`, xem trên): chỉ bản build có service worker giữ vỏ ứng dụng, nên tải lại trang trong lúc mất mạng vẫn mở được ứng dụng.
5. Đăng nhập chủ phòng khám → "Thời gian khám" (đo ở máy chủ; lượt làm lúc mất mạng đo bằng đồng hồ máy khám và đếm riêng; so với mục tiêu 60/120 giây) và "Nhật ký truy cập". **Nói rõ khi mở "Thời gian khám": số p50/p90 đang xem tính từ dữ liệu demo mô phỏng, không phải số đo M0-1 với bác sĩ thật (M0-1 chưa đo)** — màn hình có nhãn và trang "Phạm vi" liệt kê ở mục "Chưa làm". Trang "Phạm vi" nêu rõ cái gì thật, cái gì mô phỏng, cái gì chưa làm.

Kịch bản trình diễn 10 phút theo phút, cách ngắt mạng an toàn, và checklist máy dự phòng ở [`docs/kich-ban-trinh-dien.md`](docs/kich-ban-trinh-dien.md); bài diễn tập tự động đi hết 7 nhịp của kịch bản (kế hoạch, mục 5.3) trên bản build là `pnpm demo:rehearsal` (M0-6); danh sách kiểm tra máy dự phòng ở mục ngay dưới.

## Danh sách kiểm tra máy dự phòng
Máy dự phòng phải chạy được toàn bộ kịch bản 10 phút khi máy chính hỏng (quy trình chuyển máy và các sự cố đã gặp: [`docs/kich-ban-trinh-dien.md`](docs/kich-ban-trinh-dien.md)). Đánh dấu từng mục trên **chính máy dự phòng**, không suy từ máy chính.

**Video quay sẵn: chưa có.** Phương án cuối nếu cả hai máy hỏng là một video quay màn hình bản chạy thật, nhưng video này **chưa được quay**; quay là việc của người (bài diễn tập tự động không thay thế nó). Khi quay xong, ghi đường dẫn thật vào `docs/kich-ban-trinh-dien.md` và cất file ngoài kho (USB hoặc đám mây), không commit.

### 1. Cài đặt
- [ ] Windows có **Git Bash** (Git for Windows). Chạy lệnh trong Git Bash, không dùng PowerShell hay cmd.
- [ ] **Node >= 22** (`node -v`).
- [ ] **pnpm 12.8.1** (`pnpm -v`); cài trực tiếp, không dựa vào shim Corepack. Đặt `COREPACK_ENABLE_DOWNLOAD_PROMPT=0`.
- [ ] **Docker Desktop đang mở** và đã sẵn sàng (`docker info` không báo lỗi daemon). Medplum 5.2.0 chạy trong Docker; không `docker compose down -v` khi chưa hỏi chủ dự án.
- [ ] `pnpm install` đã chạy trong kho.
- [ ] **Chromium của Playwright** (`chrome-headless-shell`): `pnpm --filter @phongmach/clinic-web exec playwright-core install chromium-headless-shell` nếu `%LOCALAPPDATA%\ms-playwright` chưa có. Chỉ cần cho bài diễn tập tự động; không dùng Chrome của hệ thống cho bài đó.
- [ ] Stack Medplum chạy: `pnpm stack:up`, rồi `http://localhost:8103/healthcheck` trả `{"ok":true}`.
- [ ] **Tài khoản siêu quản trị Medplum** của stack trên máy này (bước nạp dữ liệu tạo Project, chỉ siêu quản trị làm được): `infra/medplum/.env` có `MEDPLUM_ADMIN_EMAIL` và `MEDPLUM_ADMIN_PASSWORD`, hoặc đặt hai biến môi trường đó. Stack dựng bằng `infra/medplum/setup.mjs` từ T-SEC0 đã có; stack dựng trước T-SEC0 thì chạy `node infra/medplum/secure-admin.mjs` một lần. Không in, không commit mật khẩu.

### 2. Dữ liệu demo
- [ ] Có **hai phòng khám demo** (Nội tổng quát `noi-tong-quat` và Nhi `nhi`). **Cách mặc định: nạp mới ngay trên máy dự phòng** bằng `infra/dev-up.sh` (nạp khi chưa có `services/bff/.demo-tenants.json`; `SEED_PATIENTS=5` để nạp nhanh, mặc định 400 mất vài phút); cách này không mang khóa nào qua máy khác. Chỉ khi buộc phải dùng đúng cặp phòng khám của máy chính và hai máy dùng chung một stack Medplum: chép `.demo-tenants.json` bằng USB (tệp chứa `clientId`/`secret` của từng phòng khám, **không commit**), rồi **xóa tệp khỏi USB ngay sau khi chép** (và đổ thùng rác nếu có).
- [ ] Đăng nhập được các người dùng của kịch bản: `noi-assistant`, `noi-doctor`, `noi-owner`, `nhi-owner` (màn hình đăng nhập có đủ hai phòng khám).
- [ ] Hàng chờ Nội hôm nay có sẵn 6 ca (1 đang khám, 3 chờ, 2 xong); tìm `nguyen van an` ra bệnh nhân có dị ứng Penicillin.
- [ ] Mở bản **build**, không phải bản dev (bản dev ghi đôi dòng "Mở hồ sơ"): `pnpm --filter @phongmach/clinic-web build && pnpm --filter @phongmach/clinic-web preview` rồi mở `http://127.0.0.1:4173` (cần BFF ở cổng 8110, do `infra/dev-up.sh` chạy).
- [ ] Chạy **`pnpm demo:rehearsal`** trên máy này và thấy `Đạt 25/25 bước` (đủ 7 nhịp). Bài tự nạp cặp phòng khám tạm riêng, nên không làm lệch số thứ tự của hai phòng khám demo.
- [ ] Lỗi 429 khi đăng nhập Medplum (5 lần/phút theo IP): chờ 1 phút rồi chạy lại, không phải lỗi mã.
- [ ] Cổng 5173 bận (dự án khác): giao diện dev tự chạy ở 5183, e2e cần `E2E_URL`; `infra/dev-up.sh` không dừng tiến trình lạ.

### 3. Tắt/bật mạng (nhịp ngoại tuyến)
- [ ] Ngắt mạng **chỉ** bằng tắt Wi-Fi của máy hoặc DevTools (F12) → Network → "Offline". **Không** dừng container Medplum/BFF và không chặn cổng.
- [ ] Làm nhịp này trên bản **build** (có service worker giữ vỏ ứng dụng) để tải lại trang lúc mất mạng vẫn mở được.
- [ ] Thử một vòng trên máy dự phòng: có mạng, cấp số cho một bệnh nhân và mở "Hàng chờ" (máy nạp trước hồ sơ) → ngắt → thanh trên đổi "Mất mạng" → tạo bệnh nhân, cấp số có nhãn "(tạm)", khám, "Ký & In" ra tờ có nhãn "KÝ KHI MẤT MẠNG" → bật lại → thanh trên về "Đã đồng bộ hết".
- [ ] Nếu thanh trên kẹt "Mất mạng" dù mạng đã ổn: bấm "Thử kết nối lại" hoặc F5. Ứng dụng cũng tự dò `GET /api/health` mỗi ~12 giây.
- [ ] Sau buổi thử, hàng chờ còn người chờ thì dọn (hủy lượt chờ, kết thúc lượt đang khám) để số thứ tự về trạng thái đã biết.

### 4. Máy in (đơn A5)
- [ ] Máy in kết nối với **máy dự phòng** và là máy in mặc định của trình duyệt dùng để trình diễn; có sẵn **giấy A5** (hoặc khay giấy chọn được A5).
- [ ] **In thử một đơn thật**: "Ký & In" cho một bệnh nhân demo → hộp thoại in của trình duyệt → chọn đúng máy in và khổ **A5** → in. Đơn phải vừa **một trang A5**, có mã QR đọc được và nhãn "BẢN MÔ PHỎNG" của chữ ký số. Bài diễn tập tự động chỉ kiểm tờ đơn xuất ra PDF đúng một trang A5; **không kiểm máy in thật**.
- [ ] Thử thêm một tờ ở chế độ mất mạng (nhãn "KÝ KHI MẤT MẠNG") và "In lại đơn".
- [ ] Không gọi `window.print()` trực tiếp ở bất kỳ kịch bản nào; mọi lần in đi qua nút "Ký & In" / "In lại đơn".
- [ ] Mang theo vài tờ đơn đã in thử từ máy dự phòng nếu máy in có thể hỏng giữa buổi.
## Kiểm thử

```bash
pnpm typecheck
pnpm test                                       # đơn vị: danh mục, quy tắc, mô hình, clinical, BFF, web (không cần Medplum)
pnpm --filter @phongmach/bff test:integration   # BFF với Medplum thật (cần stack đang chạy)
pnpm e2e                                        # Chromium thật, 13 + 26 + 16 + 14 bước (hai bài cuối ngắt mạng thật, bài cuối dùng hai máy); cần stack + seed + BFF + web đang chạy
pnpm e2e:cycles                                 # M0-2: 20 chu kỳ ngắt và khôi phục mạng, đếm 0 mất, 0 trùng; chỉ cần stack đang chạy (tự dựng phần còn lại)
pnpm e2e:burst                                  # T6-40: 40 lượt khám lúc mất mạng, bật mạng một lần, đo thời gian đồng bộ (ngưỡng 60 giây), đếm 0 mất, 0 trùng
pnpm trial:rehearsal                            # diễn tập kỹ thuật của phiên thử M0-1 trên một phòng khám diễn tập mới; chỉ cần stack đang chạy
pnpm demo:rehearsal                             # M0-6: diễn tập tự động đi hết 7 nhịp kịch bản 5.3 trên BẢN BUILD (vite preview, http://127.0.0.1:4173); tự nạp hai phòng khám demo mới + BFF riêng ở cổng 8114, ASSERT từng nhịp, thoát mã khác 0 nếu một nhịp hỏng; chỉ cần stack Medplum đang chạy (mất ~3 phút, phần lớn là nạp dữ liệu)
```

e2e mặc định mở `http://127.0.0.1:5173`; giao diện ở cổng khác thì đặt `E2E_URL` (`dev-up.sh` in ra giá trị đúng). Bài e2e tạo thêm bệnh nhân (tên bắt đầu bằng `Zq`) và các lượt khám trong hai phòng khám demo mỗi lần chạy, và tự dọn hàng chờ (kể cả sau lần chạy hỏng). Để chạy nhanh bước chèn lỗi cổng, khởi động BFF với `OUTBOX_BASE_MS=500 OUTBOX_CAP_MS=2000`. Muốn dữ liệu demo sạch: `pnpm stack:down`, xóa volume
(`docker compose -f infra/medplum/docker-compose.yml down -v`), rồi chạy lại các bước trên.

`pnpm e2e:cycles` (tiêu chí M0-2) không nằm trong `pnpm e2e` vì nó không dùng BFF và giao diện demo: `infra/e2e-cycles.mjs` tạo một phòng khám thử mới, build giao diện, chạy một BFF riêng ở cổng 8111 và bản build ở cổng 4174 (cần service worker để tải lại trang khi mất mạng), chạy bài `apps/clinic-web/e2e/offline-cycles.mjs` rồi dừng hai tiến trình đó. Nó không đụng hai phòng khám demo, và chạy được trong lúc BFF và giao diện demo đang chạy. Mỗi chu kỳ một bệnh nhân mới đi hết đường (tạo, cấp số, gọi vào khám, khám, ký và in) qua một lần ngắt và một lần khôi phục mạng, kèm mất phản hồi, tải lại trang khi mất mạng và máy sập đúng lúc in; cuối bài đếm bản ghi bằng tài khoản máy của phòng khám thử.

- `pnpm e2e:burst` (T6-40, vế "đồng bộ 40 ca ≤ 60 giây" của T6) dùng cùng khung và cùng cổng, tham số `--burst`: máy mất mạng từ đầu, làm hết 40 lượt khám (`E2E_CYCLES` đổi số lượt), rồi bật mạng một lần. Bài in thời gian đồng bộ (từ lúc bật mạng tới lúc chỉ báo ghi 0 mục chờ, 0 mục cần xử lý), số yêu cầu ghi và số gửi lại, số phản hồi 503 và 429, rồi đếm bản ghi như bài chu kỳ. Quá 60 giây (`BURST_LIMIT_S`) thì bài đỏ nhưng vẫn in con số.
- Bài in hạt giống ở dòng đầu. Chạy lại đúng một lần chạy cũ: `E2E_SEED=<số> pnpm e2e:cycles`. Số chu kỳ khác: `E2E_CYCLES=100` (T6 đầy đủ — **đã chạy xanh 100/100, 0 mất/trùng, 0 kết quả 429** sau khi nâng hạn mức phòng khám thử ở T-QUOTA; xem `docs/ke-hoach-trien-khai.md` mục 8).
- Cổng 8111 hoặc 4174 đang bị giữ thì script dừng và báo; đổi bằng `CYCLES_BFF_PORT`, `CYCLES_WEB_PORT`. Đã build sẵn thì `CYCLES_SKIP_BUILD=1`.
- Tệp phòng khám tạm, nhật ký và log của lần chạy nằm ở `services/bff/.data/e2e-cycles/` (đã gitignore). Mỗi lần chạy để lại một Project thử trong Medplum.
- `apps/clinic-web/vite.config.ts` đọc `BFF_URL` (mặc định `http://127.0.0.1:8110`) và `PREVIEW_PORT` (mặc định 4173) từ môi trường.

## Phiên thử với bác sĩ (M0-1)

Buổi thử chạy trên một phòng khám thử riêng (phiên `m0-1`), không dùng hai phòng khám demo. Cách điều phối, phiếu phản hồi, phiếu quan sát và mẫu biên bản: [`docs/phien-thu-bac-si.md`](docs/phien-thu-bac-si.md). **Chưa có con số M0-1 nào**; số của bài diễn tập là số chạy thử kỹ thuật.

```bash
pnpm trial:up                     # tạo hoặc dùng lại phòng khám thử, chạy BFF (8112) và bản build (http://127.0.0.1:4175); Ctrl+C để dừng
pnpm trial queue bs1 noi warmup   # xếp 3 ca làm quen cho bác sĩ thử 1 (nội); "nhi" cho nhi
pnpm trial queue bs1 noi          # xếp 12 ca tính số đo
pnpm trial clear                  # dọn hàng chờ sau lượt của một bác sĩ
pnpm trial export                 # CSV từng lượt và bảng p50/p90 theo bác sĩ, do đúng hàm tính của BFF (computeMetrics) tính
pnpm trial sheets                 # sinh lại phiếu ca: docs/phien-thu/ca-mo-phong.md và hai tệp HTML để in, mỗi ca một trang
pnpm trial:rehearsal              # diễn tập: hai bác sĩ thử đi trọn lượt trên Chromium, xuất số đo, so với màn hình "Thời gian khám"
```

- Bộ ca (`packages/trial`) là dữ liệu minh họa, **chưa được cố vấn y khoa duyệt**: phải duyệt trước buổi thử.
- Tệp của phiên nằm ở `services/bff/.data/trial/<phiên>/` (đã gitignore): tệp phòng khám có bí mật của tài khoản máy, nhật ký truy cập, log, bản xuất. Phiên khác: `TRIAL=<tên> pnpm trial …`; tên bắt đầu bằng `dien-tap` là phiên diễn tập và mọi bản xuất của nó tự đóng nhãn "số chạy thử kỹ thuật".
- `pnpm trial:rehearsal` không nằm trong `pnpm e2e` và chưa chạy trong CI. Mỗi lần chạy để lại một Project diễn tập trong Medplum.
- BFF chỉ nghe trên localhost, nên bác sĩ phải ngồi đúng máy đang chạy `pnpm trial:up`.

## Giới hạn của bản hiện tại

- **Xác thực nhân viên THẬT** (T-IDP, đóng A8/F2 theo Phương án B — IdP tối giản nhúng trong BFF, ranh giới OIDC-ready). BFF có hai chế độ loại trừ nhau, chọn bằng biến `AUTH_MODE` **không có mặc định** (thiếu/sai ⇒ không khởi động, không bao giờ mở ra mạng):
  - `AUTH_MODE=real`: đăng nhập bằng **mật khẩu** (băm Argon2id) + **TOTP bắt buộc** cho chủ phòng khám và bác sĩ (có cổng buộc-đăng-ký); vòng đời phiên gồm **access token ~15 phút** và **refresh ~7 ngày xoay-một-lần** (phát hiện dùng lại ⇒ thu hồi phiên); thu hồi `sid` có hiệu lực tức thì trên **mọi** route (gồm route đọc). Tenant luôn lấy từ phiên đã ký, không từ tham số request. Nhân viên nhiều phòng khám chọn phòng khám sau khi xác thực (chỉ trong danh sách đã ký). Chủ phòng khám tạo nhân viên và gán vai trò/tenant qua route quản trị. Kho phiên/refresh là SQLite (`node:sqlite`) cạnh BFF (`SESSION_STORE_URL`), consume refresh nguyên tử; M1 chuyển Redis. Được phép bind host ngoài localhost.
  - `AUTH_MODE=demo`: chế độ diễn tập có nhãn — chọn người dùng demo không mật khẩu, chỉ localhost, dữ liệu giả (thay `DEMO_AUTH=1` cũ). Dùng cho `infra/dev-up.sh`, `trial:*`, e2e.
  - Còn **mô phỏng-có-nhãn** ở M0: OTP qua SMS và "thiết bị tin cậy" (bộ nối giả, cùng giao diện bộ nối thật); TOTP là MFA thật.
- **Mô phỏng**: chữ ký số (băm nội dung, chưa gọi nhà cung cấp), cổng đơn thuốc quốc gia (bộ nối giả có nút chèn lỗi), nút "Gửi đơn qua Zalo" và **nhắc giờ chờ qua SMS/Zalo** (chỉ hiện bản xem trước tin nhắn, không gửi, không gọi mạng). Mọi nơi hiển thị đều có nhãn.
- Tin Zalo xem trước chỉ có tên phòng khám, tên bệnh nhân, mã đơn, ngày kê, số nhận đã che (`091****678`) và chỗ cho đường dẫn xem đơn (M1); **không** có thuốc hay chẩn đoán. Gửi thật (ZNS) cần bệnh nhân đồng ý, mẫu tin được duyệt và ý kiến pháp chế (kế hoạch, T-ZALO, T-CONSENT). Nội dung tin dựng bằng hàm thuần `zaloPrescriptionMessage` (`packages/clinical/src/zalo.ts`) để M1 dùng lại.
- **Đăng ký khám từ xa + giữ chỗ nhẹ là THẬT**: lễ tân cấp số trước khi khách tới (lượt `planned`, ưu tiên "đã hẹn"); tới lượt mà khách chưa tới thì bác sĩ "gọi tiếp (chưa có mặt)", số không mất, khi khách đã lỡ lượt tới check-in thì chen ngay sau ca đang khám (khách tới đúng lượt giữ thứ tự theo số). Giờ khám **ước tính** (ước tính thô) = số người chờ cùng chuyên khoa × thời gian một lượt (p50 theo bác sĩ khi lượt đã gán bác sĩ, nếu không dùng hằng số dự phòng theo chuyên khoa: nhi 8 phút, nội 10 phút); giả định **mỗi chuyên khoa đang hoạt động có một bác sĩ khám tuần tự**. **Nhắc giờ chờ qua SMS/Zalo là MÔ PHỎNG** (chỉ xem trước): có chống spam (ngưỡng lệch 20 phút, im lặng tối thiểu 15 phút, trần 4 tin/lượt); tin **không** chứa dữ liệu sức khỏe. Khách tự đăng ký từ xa và gửi SMS/Zalo thật để M1.
- **Lịch hẹn tái khám là THẬT** (T-APPT, FHIR Appointment): đơn ghi "tái khám sau N ngày" thì gợi ý ngày; đặt, đổi, hủy ở hồ sơ bệnh nhân, ở màn kết quả ký hoặc màn "Lịch hẹn"; danh sách theo ngày có nút gọi, nhắn và đánh dấu "đã nhắc". Trùng giờ vẫn đặt được, màn hình hiện số người cùng giờ. Người có hẹn hôm đó được cấp số thì BFF tự gắn ưu tiên "đã hẹn", mỗi lịch một lượt. Ngày tính theo giờ Việt Nam. Cần mạng. Phòng khám tạo trước bản này phải chạy lại `pnpm tenant create <slug> <tên>` để có quyền với `Appointment` (chưa chạy thì vẫn cấp số bình thường, chỉ chưa dùng được lịch hẹn).
- Danh mục ICD-10, thuốc và đơn mẫu là **tập con minh họa**, chưa được cố vấn y khoa duyệt, không dùng lâm sàng.
- **Thời gian khám (M0-1) chưa đo.** Số p50/p90 ở màn "Thời gian khám" tính từ **dữ liệu demo mô phỏng**: tính năng đo là thật, nhưng dữ liệu là giả. Màn hình có nhãn nói rõ điều này và trang "Phạm vi" liệt kê M0-1 (đo với 3 bác sĩ thật, mỗi người ≥10 lượt) ở mục "Chưa làm". Công cụ đo thật đã sẵn sàng (`pnpm trial:up`).
- Chưa có: gửi tin SMS/Zalo thật (ZNS), tự động nhắc lịch hẹn (nhân viên gọi hoặc nhắn tay; tự động đi cùng T-ZALO), khách tự đăng ký từ xa hoặc đặt lịch trực tuyến, khung giờ hẹn cứng, thu tiền (xem kế hoạch, mục 5 và 6).
- **Ngoại tuyến** chạy thật, trong phạm vi sau (kế hoạch, mục 5.8 và 5.9):
  - Tính theo **từng máy**: khi phòng khám mất Internet, hai máy không thấy nhau; người được cấp số ở máy lễ tân chỉ hiện ở máy bác sĩ khi có mạng lại.
  - Khi mất mạng chỉ tìm được người trong hàng chờ hôm nay, hồ sơ đã mở trong ngày và bệnh nhân tạo trên máy đó; không lưu toàn bộ danh sách bệnh nhân. Tìm bằng CCCD chỉ ra bệnh nhân tạo trên máy đó.
  - Làm được khi mất mạng: tìm, tạo bệnh nhân, cấp số (số tạm), gọi vào khám, khám, ký hoặc kết thúc khám, in, in lại. Cần mạng: hủy lượt, sửa dị ứng và tiền sử, bổ sung CCCD, liên thông, thời gian khám, nhật ký truy cập.
  - Đơn ký khi mất mạng dùng chữ ký mô phỏng như khi có mạng, chưa lên cổng cho tới khi đồng bộ; **chưa có** chờ ký số và gửi cổng ở mức đầy đủ. Giá trị pháp lý của đơn in khi chưa liên thông là câu hỏi mở (kế hoạch, Q3).
  - Xung đột (người khác đã mở hoặc kết thúc lượt khám đó trong lúc máy mất mạng) được **phát hiện, báo và xử lý tay**: bản khám giữ trên máy và in lại được, nhưng chưa có cách đưa nó lên máy chủ. Đơn bị quy tắc của máy chủ chặn hẳn khi đồng bộ cũng vậy: chỉ còn cách liên hệ bệnh nhân và kê lại. Sau khi xử lý ngoài phần mềm, người dùng bấm "Đánh dấu đã xử lý" (xác nhận hai bước) để mục rời danh sách "cần xử lý"; nút này không gửi gì lên máy chủ và không ghi đè. Không có nút xóa hay hủy mục còn đang chờ gửi.
  - Đóng tab trong lúc mất mạng thì mất phiên đăng nhập; dữ liệu trên máy còn nguyên nhưng phải có mạng mới đăng nhập lại được.
  - Khi mất mạng kiểu "Wi-Fi còn nhưng máy chủ không tới được" (trình duyệt không phát sự kiện `online`/`offline`), ứng dụng tự thăm dò `GET /api/health` mỗi ~12 giây và tự quay lại "Có mạng" khi máy chủ hồi, kể cả khi hàng đợi rỗng; nút "Thử kết nối lại" (trong danh sách Chờ đồng bộ) luôn bấm được để thử ngay.
  - **CCCD khi mở hồ sơ bằng bản dự phòng:** khi mất mạng và máy chưa có tóm tắt bệnh nhân, bác sĩ đối chiếu CCCD trên giấy tờ rồi xác nhận kèm lý do (quy tắc `cccd-unknown`, cùng nguyên tắc "không coi 'không biết' là 'không có'" như `allergy-unknown`); máy chủ vẫn chạy lại quy tắc `no-cccd` khi đồng bộ. Nếu bệnh nhân thật sự chưa có CCCD, đơn vẫn ký và in được trên máy khi mất mạng, nhưng **bị máy chủ từ chối 422 lúc đồng bộ** và nằm lại trong danh sách "cần xử lý" (kèm tờ đơn đã in) — cùng lớp với đơn 422 ở trên.
  - **Tiêu chí M0-2** (`pnpm e2e:cycles`, 20 chu kỳ, 0 mất, 0 trùng) phụ thuộc hạt giống ngẫu nhiên mỗi lần chạy; đã lộ và sửa ba lỗi tiềm ẩn (quy tắc `no-cccd` chặn ký qua bản dự phòng; người vừa tiếp đón khi mất mạng mất khỏi ô tìm khi có mạng lại; dòng hàng chờ bị dựng lại lúc bấm nút mở hồ sơ). Chi tiết và điều kiện "đạt bền vững": `docs/ke-hoach-trien-khai.md`, mục 5 (phần nói lại 12/10/2026). **T6 đầy đủ (`E2E_CYCLES=100`) đã chạy xanh 100/100 chu kỳ, 0 mất, 0 trùng, 0 kết quả 429** sau khi T-QUOTA nâng hạn mức phòng khám thử (hạt giống 3495038889; mức 80 cũng xanh).
  - Mới thử bằng kiểm thử tự động trên Chromium không giao diện (máy dev và CI); chưa thử trên máy tính bảng, trên trình duyệt khác, và chưa có bác sĩ thật dùng.
- Dữ liệu trên máy (bản nháp lượt khám, hàng đợi đồng bộ, bộ đệm hồ sơ, đơn ký khi mất mạng) lưu trong IndexedDB, mã hóa AES-GCM, mỗi người dùng một kho. Đăng xuất xóa cả kho lẫn khóa, trừ khi còn mục chưa đồng bộ: khi đó kho đã mã hóa được giữ lại để lần đăng nhập sau của đúng người đó gửi tiếp. Khóa nằm cùng máy với dữ liệu và không có mã PIN, nên **chưa** bảo vệ được trước người dùng chung trình duyệt hay người lấy được ổ đĩa (kế hoạch, OFF-5). Khóa kho **cố ý không** dẫn xuất từ mật khẩu để mất mạng vẫn mở được kho (khám/ký/in offline); mã PIN kho vẫn là việc M1 — xác thực nhân viên thật (T-IDP) đã xong nhưng không thay thế mã PIN kho.
- **Medplum không hoàn tác `transaction` khi một mục lỗi** (xem kế hoạch, F11): việc hoàn tất lượt khám được ghi theo từng bước chạy lại được, không dựa vào hoàn tác. Đóng lượt khám là một lời ghi riêng, gửi sau cùng, chỉ khi mọi bản ghi của lượt khám đã có.
- **Nhiều lời ghi tới cùng lúc** (kế hoạch, F13): Medplum có thể từ chối một lời tạo có điều kiện vì xung đột giao dịch (409 mã 40001). BFF tự thử lại có giới hạn (3 lần, chờ ngẫu nhiên) và ghi một dòng log mỗi lần; hết lượt thì trả 503 kèm `retry: true`, giao diện tự gửi lại cùng `clientUuid` nên không tạo bản ghi trùng. Chưa thử với nhiều bản BFF chạy song song.
- **Tìm bệnh nhân** (kế hoạch, mục 2, "Tìm bệnh nhân qua BFF"): người khớp đúng từng từ của tên, và người có số điện thoại kết thúc bằng đoạn số đã gõ, được tìm theo khóa riêng ghi trong `meta.tag` lúc tạo và sửa hồ sơ, rồi xếp lên đầu. Còn lại:
  - Bệnh nhân tạo trước bản này chưa có khóa: vẫn tìm ra như trước, nhưng ở phòng khám lớn không chắc nằm trong 20 kết quả đầu. Ghi bổ sung một lần bằng `pnpm --filter @phongmach/bff backfill:search-keys` (`pnpm seed` cũng tự làm cho hai phòng khám demo).
  - Khi hơn 20 người cùng khớp (ở 20.000 bệnh nhân: mọi truy vấn một từ, khoảng 40% truy vấn họ + tên), giao diện hiện 20 người theo thứ tự cố định và nhắc "còn người trùng tên, gõ thêm năm sinh hoặc 4 số cuối". Gõ lẫn được tên và số trong một lần tìm (`an 5678`: tên "an" và số điện thoại kết thúc bằng 5678). Hai việc này (P2, PR #17) mới qua kiểm thử đơn vị và tích hợp, chưa đo lại trên 20.000 bệnh nhân.
  - Tìm theo tên khi mất mạng (trong hồ sơ trên máy) vẫn xếp theo tên, chưa đưa người khớp đúng từ lên đầu, và không có câu nhắc "còn người trùng tên"; bộ đệm trên máy chỉ có vài chục hồ sơ.
- Nhật ký truy cập ghi vào file cục bộ (`services/bff/.data/`); chuyển ra kho bất biến ở M1 (T-AUD).
- Service worker của PWA chỉ lưu vỏ ứng dụng, **không** lưu phản hồi API (có dữ liệu bệnh nhân). Dữ liệu dùng khi mất mạng nằm trong kho mã hóa nói trên.
- `services/bff/.demo-tenants.json` chứa bí mật của các tài khoản máy Medplum; đã nằm trong `.gitignore`, không commit.
- Bí mật (T-SEC0): tài khoản siêu quản trị Medplum, mật khẩu CSDL và khóa ký JWT nằm trong `infra/medplum/.env` và `config/` (sinh bởi `setup.mjs`, không commit); khóa phiên, khóa refresh và `TOTP_ENC_KEY` của BFF đọc từ biến môi trường (`services/bff/src/config.ts`, bắt buộc ở `AUTH_MODE=real`). `pnpm scan:secrets` quét kho mã tìm bí mật lọt vào (CI chạy mỗi lần đẩy). Chưa có kho bí mật thật (KMS/Vault) cho production: T-IAC.
