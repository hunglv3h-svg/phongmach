# Đóng kho trên máy sau lượt đồng bộ đang chạy khi phiên kết thúc (OFF-8, rủi ro còn lại 3)

PR #34 sửa cuộc đua: `/complete` trả 401 đúng lúc "Ký & In", giao diện về màn hình đăng nhập và đóng IndexedDB khoảng 4 ms sau đó, trong khi bộ máy đồng bộ còn giữ khóa và đang ghi bản ngoại tuyến. Kết quả cũ là `DatabaseClosedError` và không có tờ đơn nào được in. Cách sửa: `useLocalStore` không đóng kho ngay mà gọi `closeAfterSync`, hàm này xin cùng khóa `phongmach-sync:<db>` với bộ máy, nên việc đóng luôn xếp sau lượt gửi đang chạy. `App.logout(keep)` bỏ lời gọi `store.close()` riêng, để `useLocalStore` là nơi duy nhất đóng kho khi phiên kết thúc. Bằng chứng đủ mạnh: e2e `e2e:conflict` trên Vite dev đạt 5/5 ở bản PR và đỏ 3/3 ở origin/main tại bước 13; đột biến M1 (đóng ngay) làm bài unit mới và e2e đỏ, đột biến M2 (không bao giờ đóng) làm bài unit đỏ; bộ đầy đủ (typecheck, 720 unit, 105 tích hợp, 72 bước e2e trên bản build) xanh.

Watch for: kho sống lâu hơn phiên nên lượt gửi đang chạy tiếp tục gửi các mục còn lại bằng token của người vừa đăng xuất, và một 401 lạc từ lượt đó có thể đá người đăng nhập kế tiếp ra ngoài (MEDIUM, likely). Fetch của bộ máy không có thời hạn, nên một yêu cầu treo giữ kho mở vô thời hạn sau khi đăng xuất (LOW, confirmed).

**Verdict**: NEEDS_CHANGES

## High-level view

Việc chuyển sang bản ngoại tuyến (`settleFocus`) chạy bên trong khóa đồng bộ, nên chờ cùng khóa đó đủ để lần ghi xong trước khi đóng, dù dọn dẹp của React tới trước hay sau lúc nhả khóa. Màn hình đăng nhập vẫn hiện ngay, chỉ việc đóng kho bị hoãn.

Hệ quả phụ là lượt gửi đang chạy giờ sống qua lúc đăng xuất. Trước đây, đóng kho làm lần ghi kế tiếp ném lỗi và lượt gửi chết theo. Bây giờ vòng lặp trong `runOnce` không kiểm `stopped` hay phiên trước mỗi mục, nên nó gửi tiếp cả hàng đợi bằng token đã chụp lúc đầu lượt. Đây là vi phạm mới với bất biến OFF-6 "chỉ gửi bằng phiên của chính chủ kho". Nó cũng mở đường cho một 401 lạc gọi `onUnauthorized` của App khi người khác đã đăng nhập.

Thời điểm đóng kho giờ phụ thuộc vào thời điểm lượt gửi nhả khóa. Lượt gửi có thể không bao giờ xong vì `request()` trong `api.ts` không có thời hạn, và tab khác của cùng người dùng có thể đang giữ khóa. Đóng muộn không làm hỏng dữ liệu. Chỗ hở là kết nối IndexedDB của người đã đăng xuất còn mở.

Bài unit `useLocalStore.test.tsx` ghim được hành vi: nó bắt cả hai hướng sai (M1 đóng ngay, M2 không đóng). Nó chạy trên `inTabLocks` vì jsdom không có `navigator.locks`; đường Web Locks thật chỉ được e2e bước 13 bao phủ. Chưa có bài nào cho "Đăng xuất, giữ dữ liệu" giữa lúc đang gửi nhiều mục.

<details>
<summary>Issues (4)</summary>

1. **Lượt gửi chạy tiếp sau đăng xuất** (MEDIUM, likely) — vòng gửi trong `runOnce` gửi tiếp các mục còn lại bằng token cũ sau khi bộ máy đã `stop()`, và một 401 lạc có thể đăng xuất người vừa đăng nhập. Kiểm `this.stopped` (và phiên còn đúng chủ kho, cùng token) trước mỗi `send` trong vòng lặp, rồi `break` để `settleFocus` vẫn chạy.
2. **Thiếu bài kiểm cho luồng đăng xuất giữ dữ liệu giữa lượt gửi** (LOW, confirmed) — thêm bài unit: hàng đợi có nhiều mục, gọi dọn dẹp giữa lượt, khẳng định không có `send` nào sau đó và kho vẫn đóng.
3. **Kho mở vô thời hạn khi fetch treo** (LOW, confirmed) — `closeAfterSync` chờ khóa mà lượt gửi có thể giữ mãi vì fetch không có thời hạn. Cân nhắc đặt thời hạn (AbortSignal.timeout) cho các lời gọi của bộ máy, hoặc đóng cưỡng bức sau một khoảng chờ tối đa.
4. **Lời hứa của `closeAfterSync` bị bỏ rơi** (LOW, confirmed) — `void closeAfterSync(...)` không có `.catch`, nếu `navigator.locks.request` bị từ chối (tài liệu bị gỡ, AbortError) thì thành unhandled rejection và kho không đóng. Thêm `.catch(() => opened.close())`.

</details>

<details>
<summary>Details</summary>

### Vì sao chờ khóa đồng bộ là đủ cho cuộc đua 401 lúc ký

Lượt gửi chạy trong `locks.request(this.lockName, () => this.runOnce())` (`sync.ts:409`). Khi `send` trả 401, vòng lặp đánh dấu `paused` rồi `break` (`sync.ts:516-521`). `settleFocus` gọi `promote` (tức `offlinePart` của `OfflineClient.complete`) và ghi bản ngoại tuyến cùng mục `printed` trong một `commit`, vẫn trong khóa đó. Bộ xử lý 401 của App (`api.ts:132` → `App.tsx:37-41`) làm `auth = undefined`. `useLocalStore` dọn dẹp và gọi `closeAfterSync` (`useLocalStore.ts:30`), hàm này xin cùng tên khóa (`sync.ts:122,131`). Cả hai phía dùng `defaultLocks()`, nên trên trình duyệt có Web Locks thì cùng hàng đợi FIFO của trình duyệt, còn khi thiếu Web Locks (ví dụ HTTP trong mạng LAN, không phải ngữ cảnh an toàn) thì cùng chuỗi `localChains` trong tab. Sau khi nhả khóa, `outcome` đọc lại kho. Nếu kho đã đóng thì nhánh `catch` có sẵn trả `offline` cho mục đã chuyển (`sync.ts:597-606`), và `printOffline` chỉ in từ `detail` trong bộ nhớ, không đọc kho.

```
401 ─► onUnauthorized ─► auth=undefined ─► useLocalStore cleanup
                                                │ closeAfterSync: xin khóa phongmach-sync:<db>
runOnce [giữ khóa]: send→401→break→settleFocus(promote+commit)→refreshCounts
                                                ▼ nhả khóa
                                           store.close()
```

### Lượt gửi đang chạy sống qua lúc đăng xuất

Đây là thay đổi hành vi do PR tạo ra. Ở origin/main, `App.logout(keep)` và dọn dẹp của `useLocalStore` đóng kho ngay. Lượt gửi đang chạy chết ở lần đọc/ghi kho kế tiếp (`effectsOf` hoặc `commit` sau `send`), nên nhiều nhất một yêu cầu đang bay đi tới máy chủ. Ở PR, kho mở cho tới khi khóa được nhả. Vòng lặp `for (let progress = true; …)` (`sync.ts:484-540`) không kiểm `this.stopped`, mà `OfflineProvider` gọi `engine.stop()` khi gỡ (`OfflineProvider.tsx:73`). Vòng lặp cũng không hỏi lại `session()`: nó dùng `s.token` chụp ở `sync.ts:449` cho mọi `send` (`sync.ts:498`). Hệ quả (likely, đã lần theo mã, chưa chạy):

Trường hợp "Đăng xuất, giữ dữ liệu" (`keep = true`) được đưa ra khi còn mục chưa đồng bộ, đúng lúc bộ máy dễ đang đẩy một hàng đợi dài (vừa có mạng lại). Ở chế độ real, `api.logout(token)` thu hồi phiên trước, nên `send` kế tiếp nhận 401 và gọi `onUnauthorized`. Nếu lúc đó người khác (hoặc chính người đó) đã đăng nhập lại, `authRef.current` là phiên mới: App đặt `expired` cho người mới và `update(undefined)`, tức là đá người vừa đăng nhập về màn hình "Phiên đã hết hạn" vì một yêu cầu của phiên cũ. Ở chế độ demo không có route logout nên token cũ còn dùng được, và bộ máy đã dừng vẫn gửi hết các mục còn lại dưới tên người đã đăng xuất. Dữ liệu là của chính người đó nên không rò sang người khác, nhưng nó trái với OFF-6: mục chỉ được gửi khi phiên hiện tại đúng là chủ kho.

Cách sửa nhỏ và không đụng tới OFF-8: trước mỗi `send`, nếu `this.stopped` hoặc `this.session()` không còn cùng chủ kho/cùng token thì `stop = true; break`. `settleFocus` sau vòng lặp vẫn chạy, nên mục đang ký vẫn được chuyển và in. Nhánh 401 lúc ký đã `break` sẵn nên không đổi.

### Đóng kho phụ thuộc vào việc lượt gửi có kết thúc

`closeAfterSync` chỉ đóng khi giành được khóa. Khóa có thể bị giữ lâu vì hai lý do. Một là `request()` trong `api.ts:105-135` không có thời hạn cho lời gọi của bộ máy: thao tác IndexedDB có `STALL_MS = 20s` (`store.ts:165`), còn `fetch` treo thì giữ khóa tới khi trình duyệt tự bỏ. Hai là tab khác của cùng người dùng đang giữ khóa cho lượt gửi của nó (FIFO nên cuối cùng vẫn tới lượt). Trong lúc chờ, kết nối IndexedDB của người đã đăng xuất còn mở. Khóa mã hóa `CryptoKey` thì vẫn nằm trong đối tượng kho tới khi bị thu gom, như trước PR. Dữ liệu không hỏng: đăng nhập lại cùng người mở một kết nối Dexie mới (`openEncryptedStore` không dùng chung thể hiện), bộ máy mới xếp hàng sau lần đóng, và `destroy()` của phiên sau vẫn chạy được vì Dexie mặc định đóng kết nối cũ khi có `versionchange`. Lời hứa trả về bị `void` (`useLocalStore.ts:30`) mà không có `.catch`, nên nếu `navigator.locks.request` bị từ chối thì thành unhandled rejection và kho không bao giờ đóng.

Đã kiểm các đường được hỏi và không tìm thấy lỗ ở: 401 thứ hai trong lúc chờ, đổi tenant/người dùng (closure giữ đúng chủ kho cũ), kho mở xong sau dọn dẹp, cập nhật trạng thái sau khi gỡ, và hẹn giờ của bộ máy.

### Bài unit và phạm vi kiểm

`useLocalStore.test.tsx` đi đúng đường thật: `FakeBff` trả 401 cho `/complete`, `api.ts` gọi bộ xử lý, bộ xử lý render lại `Harness` với `who = undefined` trong `act`, nên dọn dẹp chạy ngay giữa lượt gửi. `promote` đọc kho trước khi trả bản ngoại tuyến, giống `offlinePart`. Bài khẳng định `offline`, rồi khẳng định kho cuối cùng đóng (`s.ids()` ném lỗi), rồi mở lại và thấy mục ở `pending` với đúng `rxTmpId`. M1 và M2 trong `mutation.md` cho thấy bài đỏ ở cả hai hướng sai.

Không được kiểm: đường `navigator.locks` thật ở mức unit (jsdom rơi về `inTabLocks`; e2e bước 13 trên Chromium bù phần này); `App.logout(keep)` sau khi bỏ `store.close()`; hàng đợi nhiều mục bị cắt giữa lượt bởi đăng xuất (đường của vấn đề MEDIUM ở trên).

</details>

<details>
<summary>File map</summary>

- `apps/clinic-web/src/local/sync.ts`: thêm `syncLockName` và `closeAfterSync`; `SyncEngine` dùng chung tên khóa.
- `apps/clinic-web/src/local/useLocalStore.ts`: dọn dẹp gọi `closeAfterSync` thay cho `close()` ngay.
- `apps/clinic-web/src/App.tsx`: `logout(keep)` không tự đóng kho nữa.
- `apps/clinic-web/src/local/useLocalStore.test.tsx`: bài mới, 401 lúc ký với dọn dẹp giữa lượt.
- `docs/ke-hoach-trien-khai.md` (+ `.docx`), `trang-thai-chuc-nang.docx`: cập nhật rủi ro còn lại 3 thành "đã đo, đã sửa ở PR #34".
- `.agents/tasks/off-8-r3/*`: log bằng chứng (đỏ trước sửa, xanh sau sửa, đột biến) và một bản vá chẩn đoán tạm `vet-chan-doan-tam.patch` (không áp vào mã).

Diff đầy đủ: `git -C .worktrees/off8-r3-verify diff origin/main...HEAD`.

</details>
