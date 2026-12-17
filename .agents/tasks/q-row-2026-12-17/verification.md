# Q-ROW — bằng chứng (17/12/2026)

## Nguyên nhân gốc (đo, không đoán)

`probe-seed1256812025.txt`: gắn tạm MutationObserver vào bước mở hồ sơ của `e2e:cycles` (mã `main`, không commit phần đo).
Chu kỳ 4 và 10: dòng `in-exam t=true` (mục cấp số trên máy, id tạm) bị **tháo khỏi DOM** và một dòng `t=false` (của máy chủ)
được gắn vào, đúng trong khoảng giữa lúc tìm nút và lúc bấm. Lý do: `Queue.tsx` khóa dòng bằng `key={i.id}`, mà id đổi từ id tạm
sang id máy chủ khi máy chủ nhận mục cấp số. Không thấy nút bị thay trong dòng đứng yên (`btnSwap=0`), không thấy cả màn hàng chờ
dựng lại: giả thuyết (b), (c) của kế hoạch bị loại.

## Bản sửa

- `cache.ts` `mergeQueue`: dòng tạm mang `clientUuid` của lần cấp số (chữ thường), như dòng của máy chủ.
- `Queue.tsx`: `key={i.clientUuid?.toLowerCase() ?? i.id}`. Không có `clientUuid` (máy chủ bản cũ) thì như trước: dòng dựng lại
  một lần khi id đổi.
- `client.ts` `checkIn`: "dòng của máy chủ đã có lượt này" chỉ xét dòng không tạm (dòng tạm nay cũng mang `clientUuid`).
- `offline-cycles.mjs`: bỏ vòng bấm lại 30 giây, `queueClickRetries` và dòng báo cuối bài; bấm thẳng một lần.

## Kiểm thử

| Bằng chứng | Kết quả |
|---|---|
| `src/components/queue.test.tsx` (mới, jsdom, Queue thật + `mergeQueue` thật) | 4/4 xanh |
| `mutations.txt` đột biến 1: khóa lại bằng `i.id` | 2 bài ĐỎ (id tạm → id máy chủ; mất phản hồi cấp số) |
| đột biến 2: dòng tạm không mang `clientUuid` | 2 bài ĐỎ |
| đột biến 3: cả hai (= mã `main`) | 2 bài ĐỎ |
| đột biến 4: `checkIn` coi dòng tạm là dòng máy chủ | 5 bài ĐỎ ở `client.test.ts` |
| `typecheck-test.txt`: `pnpm typecheck && pnpm test` | exit 0 |
| `integration.txt`: `pnpm --filter @phongmach/bff test:integration` (Medplum riêng 8503) | 6 tệp, 105 bài xanh |
| `cycles-random-{1,3,4}.txt` (hạt giống 1618040257, 1853616680, 3427693304) | 14/14 mỗi lần |
| `cycles-random-2.txt` (2276189514) | 13/14: bước 14 đỏ vì 2 dòng `net::ERR_NO_BUFFER_SPACE` (Windows hết bộ đệm socket, môi trường); chạy lại cùng hạt giống `cycles-seed2276189514-rerun.txt` 14/14 |
| `cycles-seed1256812025-{1,2,3}.txt` | 14/14 mỗi lần |
| `e2e-run-{1,2,3}.txt`: `pnpm e2e` trên Vite dev 5590 + BFF 8530 + Medplum 8503 | 13/13, 30/30, 18/18, 14/14 mỗi lần |

## Môi trường

Medplum dùng chung 8103 không trả lời từ khoảng 13:20 UTC (container "Up", `/healthcheck` không phản hồi; 6 lần chạy đầu hỏng ở
bước tạo phòng khám thử, lưu ở `fetch-failed-8103/`). Không khởi động lại stack dùng chung; dựng Medplum riêng bằng `stack.ps1`
(project `phongmach-medplum-qrow`, cổng 8503), chạy bằng `run-cycles.sh` và `e2e-dev.ps1`.
