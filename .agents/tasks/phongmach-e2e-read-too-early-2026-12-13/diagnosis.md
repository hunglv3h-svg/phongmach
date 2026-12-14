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
  `src/local/deps.ts:7`). Lần chạy lại hẹn giờ sớm nhất là `baseMs` = 2000 ms (`sync.ts:224`); "Đồng bộ ngay" chạy ngay.

Đây là lỗi của bài kiểm thử, không phải của ứng dụng.

## Mẫu lỗi chung

Chờ một tín hiệu A (ô chỉ báo, phần tử đầu tiên, phần tử xuất hiện) rồi đọc một lần phần B mà B có thể vẽ lại sau A.
Cách sửa: chờ đúng điều kiện cần khẳng định trên chính B (`eventuallyEqual`, `settle` trong `e2e/offline-helpers.mjs`), và khi cần
chứng minh "không tự đổi" thì kiểm ở mọi lần đọc trong một cửa sổ ngắn (`staysEqual`), không ngủ cố định rồi đọc một lần.

Bảng rà soát đầy đủ mọi bài e2e: `audit.md` trong thư mục bằng chứng
`.worktrees/_runs/phongmach-e2e-read-too-early-2026-12-13/` (không nằm trong kho).
