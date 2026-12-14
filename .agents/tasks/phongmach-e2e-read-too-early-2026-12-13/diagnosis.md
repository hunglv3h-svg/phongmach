# Chẩn đoán: e2e "đọc màn hình quá sớm" (13/12/2026)

## Lỗi

`e2e:conflict` đỏ ở bước 5, `offline-conflict.mjs:153` (bản `b4a343d`), khẳng định "xung đột không tự gửi lại, không tự biến mất":
danh sách chờ đồng bộ chỉ có 3 dòng, thiếu dòng `['printed', 'held']` của lần in lại. Lần đỏ thật: CI run 49188601696 attempt 9,
job 151334216949. Ảnh chụp lúc lỗi cho thấy đủ 4 dòng ngay sau đó. Dữ liệu không mất, mục xung đột không bị gửi lại.

## Nguyên nhân (đối chiếu mã)

- Ô chỉ báo `sync-status` (`src/components/SyncBar.tsx:10`) lấy `data-pending` thẳng từ trạng thái của bộ máy đồng bộ. Trạng thái
  này đổi ngay khi hàng đợi đổi.
- Danh sách chờ đồng bộ (`sync-row`) và thông báo (`sync-notice`) lấy từ `client.syncData()`, một lần đọc IndexedDB **bất đồng bộ**
  chạy sau mỗi lần `sync.version` đổi (`src/local/useSyncOverview.ts:24-33`). Nếu version đổi tiếp trong lúc đang đọc, lần đọc cũ
  bị bỏ (`live = false`). Vì vậy danh sách có thể chậm hơn ô chỉ báo một khoảng.
- Bài chờ `data-pending="4"` rồi đọc danh sách **một lần** (`rowsOf` = `evaluateAll`, không chờ). Có lúc danh sách chưa vẽ lại.
- Mục xung đột không bao giờ được gửi lại: vòng gửi bỏ qua mục ở trạng thái `ATTENTION` (`src/local/sync.ts:506`,
  `src/local/deps.ts:7`). Ở bước 5 bộ máy chạy ngay khi bấm "Đồng bộ ngay" (`sync.ts:311-315`) và ngay sau khi ghi nhận in
  (`client.ts:581`). Không có mục `retry`, nên lần chạy hẹn giờ kế tiếp là sau `periodMs` = 30 giây (`schedule()`,
  `sync.ts:662-671`); `baseMs` = 2000 ms chỉ dùng cho thời gian chờ của mục `retry` và nhánh lỗi kho (`sync.ts:433, 460`).
  Cửa sổ 3 giây của bài phủ hai lần chạy ngay đó, không phủ lần chạy định kỳ 30 giây (bài cũ cũng không).

Đây là lỗi của bài kiểm thử, không phải của ứng dụng.

## Mẫu lỗi chung

Chờ một tín hiệu A (ô chỉ báo, phần tử đầu tiên, phần tử xuất hiện) rồi đọc một lần phần B mà B có thể vẽ lại sau A.
Cách sửa: chờ đúng điều kiện cần khẳng định trên chính B (`eventuallyEqual`, `settle` trong `e2e/offline-helpers.mjs`), và khi cần
chứng minh "không tự đổi" thì kiểm ở mọi lần đọc trong một cửa sổ ngắn (`staysEqual`), không ngủ cố định rồi đọc một lần.

Cùng lượt sửa có thêm `smoke.mjs` bước 5b (ngoài kế hoạch ban đầu): bài đua với một độ trễ tìm kiếm cố định 800 ms, nay giữ phản
hồi bằng một lời hứa tới lúc kiểm xong. Và `demo-rehearsal.mjs` (`printedAtZero`): bài đọc bộ đếm lần in ngay khi thấy khung in,
trong khi `print()` chỉ được gọi sau khi khung tải xong và kho hết thao tác đang dở (`src/print.ts`); nay chờ đủ số lần in.

Bảng rà soát đầy đủ mọi bài e2e: `audit.md` trong thư mục bằng chứng
`.worktrees/_runs/phongmach-e2e-read-too-early-2026-12-13/` (không nằm trong kho).
