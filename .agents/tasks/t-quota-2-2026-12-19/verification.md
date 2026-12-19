# T-QUOTA-2 (hạn mức, phần M1): bằng chứng (19/12/2026)

## Hạn mức đăng nhập của Medplum 5.2.0 [Đã đọc mã trong image `medplum/medplum-server:5.2.0`]

`rateLimitHandler` đếm theo `req.ip` + nhóm đường dẫn, mỗi nhóm một bộ đếm, cửa sổ cố định 60 giây:

| Nhóm | Đường dẫn | Mặc định | Khóa cấu hình |
|---|---|---|---|
| login | `/auth/login`, `/auth/newuser`, `/auth/newproject` | 5/phút | `defaultLoginRateLimit` |
| mfa | `/auth/mfa/verify`, `/auth/mfa/login-enroll` | 10/phút | `defaultMfaRateLimit` |
| auth | `/oauth2/*` và `/auth/*` còn lại, trừ `/auth/me` | **160/phút** | `defaultAuthRateLimit` |
| default | mọi đường dẫn khác, gồm FHIR | 60.000/phút | `defaultRateLimit` |

BFF lấy token bằng `POST /oauth2/token` (client credentials), tức thuộc nhóm **auth 160/phút/IP**, không phải nhóm login 5/phút
như F5 lo. Nhóm login chỉ còn siêu quản trị dùng (`pnpm tenant create`, seed, kiểm thử).

Hạn mức FHIR của một tài khoản: `UserConfiguration.option` có id `fhirQuota` (gắn ở `ProjectMembership.userConfiguration`) được ưu
tiên hơn `Project.systemSetting` `userFhirQuota`. Ngoài ra luôn có trần tổng `totalFhirQuota` của project; hết một trong hai là 429.

## Tệp

| Tệp | Nội dung |
|---|---|
| `stack.sh`, `run.sh` | Stack Medplum riêng cổng 8703, có egress T-EGR-2; chạy lệnh với tài khoản của stack đó |
| `quota-test.txt` | `test/integration/quota.test.ts`: 5/5 xanh |
| `mutations.sh`, `mutations.txt` | 4 đột biến, đều đỏ; bản đúng 5/5 |
| `token-rate.sh`, `token-rate.txt` | `scripts/measure-token-rate.ts 300` |
| `integration.txt` | Cả bộ BFF trên stack 8703, một worker: 336/336 (225 đơn vị, 111 tích hợp) |

Đột biến:

| Đột biến | Bài đỏ (trên 5 bài chạy) |
|---|---|
| M1 không gắn UserConfiguration | 2: máy chủ báo còn 999.980 thay vì 2.999.980 điểm |
| M2 không cộng phần nhập liệu vào trần tổng | 3: nhập liệu cạn hạn mức thì BFF chỉ còn 380 thay vì 980 điểm |
| M3 chạy lại `tenant create` làm mất phần cộng | 1 |
| M4 tài khoản nhập liệu không có AccessPolicy | 1: đọc được tài khoản máy của project |

## Số lần lấy token, 300 phòng khám (`token-rate.txt`)

Mã BFF thật (`MedplumTenants` + `runOutboxOnce`, hộp thư đi hỏi mọi phòng khám mỗi 2 giây), Medplum 5.2.0 thật qua `medplum-ingress`.

| Pha | Kết quả |
|---|---|
| 1. BFF vừa khởi động (máy chủ thật) | Vòng đầu 146/300 phòng khám bị 429; đủ 300 token sau 49,8 giây; 1.615 lời gọi, 1.315 bị 429 |
| 2. 56 phút sau, mọi token tới hạn cùng lúc (máy chủ thật) | Vòng đầu 140/300 bị 429; đủ sau 75,4 giây; 2.260 lời gọi, 1.960 bị 429 |
| 3. Chạy đều 8 giờ, phòng khám mở rải trong giờ đầu (máy chủ giả, đồng hồ giả) | Trung bình 5,4 lần/phút, cao nhất 13 |

Kết luận: không làm proxy chuyển IP thật. Mọi lời lấy token đến từ một IP là BFF nên IP của nhân viên không liên quan. Đợt dồn ở
pha 1 và 2 chữa bằng `defaultAuthRateLimit` (chưa làm, là nới một hạn mức bảo vệ nên để chủ dự án quyết). Người dùng gặp gì trong
lúc đó: pha 2 (kho đã có client, lấy lại token) ra `BusyError`, tức 503 `busy` kèm Retry-After [Đã đo, cột lỗi]; pha 1 (lần đăng
nhập đầu) ném lỗi chưa qua `quotaAsBusy` nên BFF trả 500 [Đã đọc mã `app.ts`, `medplum.ts` `login`].

Giới hạn của phép đo: một lần chạy trên máy dev; pha 1 có sẵn vài lời gọi của bước chuẩn bị trong cùng cửa sổ (`r=153` ở lời đầu);
pha 2 dời đồng hồ của BFF, không chờ 56 phút thật. Chạy trong container (`token-rate.sh`) vì node trên Windows chết do máy hết bộ nhớ.
