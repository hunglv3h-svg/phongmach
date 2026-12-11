# Đồng bộ kế hoạch 5.9, bảng 11.3 và bảng trạng thái chức năng theo thực tế 11/12/2026

PR #37 xếp chồng lên #35 và #36, nên phần riêng của nó gồm ba thứ: cách giải quyết xung đột README ở hai commit merge, bản cập nhật tài liệu theo dõi (`docs/ke-hoach-trien-khai.md` mục 5.9 và 11.3, `trang-thai-chuc-nang.md`) và hai tệp `.docx` sinh lại. Lý do tách PR — mỗi PR tự sinh `.docx` thì hai blob nhị phân sẽ xung đột — đã ghi ở mô tả và đúng. Mọi khẳng định kiểm chứng được trong bản cập nhật đều khớp thực tế: ngày merge #32/#33, #31 merge vào nhánh của #30 chứ không vào `main`, bốn PR đang mở xanh cả ba job CI, `origin/main` = `cd12c7f`, `queueClickRetries` vẫn còn trong `offline-cycles.mjs`, `reminder-send` chưa có đường gửi nào trong `services/`; các dòng "chưa làm / chưa đo" được ghi thẳng.

**Watch for:** (1) mốc M0 13/11/2026 đã qua một tháng nhưng đoạn cập nhật mới không nói gì, dòng M0-6 vừa viết lại vẫn hẹn việc người làm "trước 13/11" và GO-1311 vẫn 👤 (confirmed); (2) hai dòng chức năng mới mang ✅/🟡 cho mã chỉ có trên nhánh chưa merge, trong khi chú giải của chính tệp định nghĩa ✅ là "đã làm thật, chạy thật trên Medplum" và mục mới lại định nghĩa ✅ là "đã merge" (confirmed); (3) prompt Q-ROW viết lại ra lệnh "chưa merge thì dừng, không xếp chồng", trái quy ước 11.2 mục 1 (confirmed); (4) vùng xung đột README giải quyết theo #35 làm mất câu duy nhất nói "chưa có nhắc lịch", đúng lúc #35 thêm bản xem trước nhắc giờ (confirmed).

**Verdict**: NEEDS_CHANGES

## High-level view

Phần riêng của PR này không có mã chạy, nên rủi ro nằm ở độ chính xác của những gì tài liệu khẳng định. Trên trục đó bản cập nhật làm tốt phần khó: mọi khẳng định về PR, CI, commit và hành vi mã của #35/#36 mà tôi đối chiếu lại đều đúng, kể cả chi tiết dễ bịa như ngưỡng chống spam 20/15/4 và hằng số ETA dự phòng 8/10 phút.

Chỗ hổng lớn nhất là điều tài liệu **không** nói. Cả kế hoạch neo vào cuộc họp đi/không đi 13/11/2026; bản cập nhật mang ngày 11/12/2026 kể đủ PR đã vào `main` nhưng không có câu nào về việc mốc đó đã trôi qua, trong khi dòng M0-6 vừa viết lại vẫn hẹn việc người làm "trước 13/11".

Việc gắn trạng thái cho mã chưa vào `main` làm ký hiệu ✅ mang hai nghĩa trong cùng một tệp: chú giải gốc nói ✅ là "đã làm thật, có kiểm thử", mục mới khai ✅ là "đã merge", còn hai dòng chức năng mới dùng ✅/🟡 kèm ngoặc "chờ duyệt". Người đọc quét cột Trạng thái sẽ thấy xanh cho thứ chưa có trên `main`.

PR thêm một bảng theo dõi thứ hai (đầu `trang-thai-chuc-nang.md`) cạnh bảng 11.3 có sẵn, cộng các ngoặc "PR #35, chờ duyệt (11/12/2026)" rải trong bảng chức năng, cộng README và trang "Phạm vi" trong ứng dụng. Năm chỗ ghi cùng một trạng thái, tất cả bằng tay; hai bảng đã lệch nhau ngay trong PR này ở việc GO-1311.

Hai prompt tác tử Q-ROW và T6-40 được viết lại kỹ và mọi dẫn chiếu mã trong đó đều tồn tại thật. Nhưng điều kiện vào việc mới ("PR #30 chưa merge thì dừng, không xếp chồng") trái quy ước 11.2 mà chính prompt bắt tuân theo, và một tiêu chí xong của Q-ROW giả định máy chủ trả `clientUuid` — thứ mà mã gộp hàng chờ coi là tùy chọn.

Phần vệ sinh bảng còn ba chỗ nhỏ: cột "Chặn bởi" của 11.3 bị dùng làm ô ghi chú, OFF-8-R3 (rủi ro còn lại của một việc M0) được xếp đợt M1-S1, và quy ước 11.2 mục 8 cấm đánh `✅ DONE` nhưng không có mệnh đề nào cho bước sau khi PR vào `main` — bước mà PR này vừa làm.

Hai tệp `.docx` sinh lại đúng, nhưng không có chốt kiểm nào trong CI buộc `.docx` khớp `.md`; quy ước chỉ dặn chạy script bằng tay, nên lần quên sẽ đi qua CI im lặng.

<details>
<summary>Issues (13)</summary>

1. **Mốc 13/11 đã qua, tài liệu không nói** — đoạn "Từ 17/10 đến 11/12/2026" không nêu hiện trạng cuộc họp đi/không đi 13/11; thêm một câu về mốc đó (đã họp / hoãn / chưa có mốc mới) và sửa đuôi dòng M0-6 đang hẹn "trước 13/11".
2. **✅ cho mã chưa vào `main`** — hai dòng chức năng mới mang ✅/🟡 kèm "(PR #35, chờ duyệt)" dù mã nằm ở `22cb5e7`, không ở `cd12c7f`; dùng ký hiệu riêng cho "xong trên nhánh, chờ merge" hoặc giữ ở 🔧 tới khi merge.
3. **✅ hai nghĩa trong một tệp** — chú giải gốc: ✅ = "đã làm thật, chạy thật trên Medplum"; chú giải mục mới: ✅ = "đã merge". Đổi glyph của bảng mới hoặc ghi rõ chú giải chỉ áp dụng trong bảng đó.
4. **README mất câu "chưa có nhắc lịch"** — giải quyết xung đột chọn câu "Chưa có" của #35, nên README không còn chỗ nào nói nhắc lịch hẹn chưa có, đúng lúc thêm bản xem trước nhắc giờ; thêm lại "nhắc lịch hẹn" vào câu đó.
5. **Q-ROW trái quy ước xếp chồng** — prompt mới nói "chưa merge thì dừng, không xếp chồng", 11.2 mục 1 nói phải xếp chồng lên nhánh phụ thuộc; ghi lý do ngoại lệ hoặc sửa prompt cho khớp.
6. **Tiêu chí Q-ROW giả định máy chủ trả `clientUuid`** — `mergeQueue` coi `clientUuid` của máy chủ là tùy chọn, nên tiêu chí "cùng phần tử DOM khi id tạm → id máy chủ" có thể không đạt được; ghi giả định vào phần đầu vào hoặc nới tiêu chí cho máy chủ cũ.
7. **Năm chỗ ghi trạng thái, cập nhật tay** — 11.3, mục 5.9, bảng mới, ngoặc trong bảng chức năng, README/`Scope.tsx`; chọn một nguồn chuẩn và để các chỗ khác trỏ về, hoặc chấp nhận rõ ràng chi phí đồng bộ tay.
8. **Hai bảng theo dõi không khớp** — bảng mới lập hàng theo năm việc của `project-status-next-5-tasks.md`, không theo mã việc của 11.3; GO-1311 là 👤 ở 11.3 nhưng 🔍/⏳ ở bảng mới. Khớp hàng theo mã việc hoặc ghi cột mã tương ứng.
9. **Ngoặc "chờ duyệt (11/12/2026)" hết hạn khi merge** — các ngoặc trong bảng chức năng sẽ sai ngay khi #34/#35/#36 vào `main`; bỏ ngày trong ngoặc hoặc gom trạng thái PR về một bảng duy nhất.
10. **Trạng thái máy cá nhân trong tài liệu dùng chung** — hàng 1 bảng mới ghi "`main` cục bộ = `origin/main` (`cd12c7f`)"; bỏ hoặc đổi thành phát biểu về `origin`.
11. **Cột "Chặn bởi" thành ô ghi chú** — hai hàng M0-S3.5c và M0-6 điền "— (đã gộp main…; CI xanh)" / "— (phần code; còn quay video…)"; chuyển sang cột Trạng thái hoặc mục 5.9 để cột này còn trả lời được "cái gì đang chặn".
12. **OFF-8-R3 xếp đợt M1-S1** — OFF-8 là việc M0 (PR #17) và bản sửa đã có PR chờ duyệt, còn DAT-LICH/M0-6 cùng bảng xếp M0; soát lại đợt, nếu phải xong trước demo thì để M0.
13. **Không có chốt kiểm `.docx` ↔ `.md`** — `ci.yml` không xác nhận hai bên còn khớp, quy ước 11.2 mục 8 chỉ dặn chạy script bằng tay; thêm job sinh lại rồi so phần văn bản (số tiêu đề/bảng hoặc chuỗi trích), đồng thời thêm mệnh đề "sau khi vào `main` thì đánh `✅ DONE` kèm ngày" vào mục 8 để quy ước khớp bảng.

</details>

<details>
<summary>Details</summary>

### Giải quyết xung đột README: mục "Giới hạn" sau khi gộp #35 và #36

Merge thứ nhất (`be782e2`) không có xung đột (`git show --cc` không in gì). Merge thứ hai (`462bf57`) phải quyết một vùng trong mục "Giới hạn" của README, và kết quả giữ cả hai phía như mô tả PR: câu "Mô phỏng" lấy bản của #35, câu "Thời gian khám (M0-1) chưa đo" của #36 và câu "Đăng ký khám từ xa + giữ chỗ nhẹ là THẬT" của #35 đều còn.

Mất mát nằm ở dòng "Chưa có". Bản của #36 ghi *"Chưa có: gửi tin Zalo thật (ZNS), đặt lịch, nhắc lịch, thu tiền"*; bản được chọn (của #35) ghi *"Chưa có: gửi tin SMS/Zalo thật (ZNS), khách tự đăng ký từ xa, khung giờ hẹn cứng, thu tiền"*. "Đặt lịch" vẫn được phủ bởi "khung giờ hẹn cứng", nhưng **"nhắc lịch" không còn chỗ nào trong README nói là chưa có** — đúng lúc #35 đưa vào bản xem trước "nhắc giờ chờ qua SMS/Zalo". Hai câu nằm cạnh nhau trong cùng một mục, người xem demo rất dễ hiểu là đã có nhắc hẹn; đây là loại nhãn trung thực mà tiêu chí M0-5 nhắm tới. Đề nghị thêm lại "nhắc lịch hẹn" vào câu "Chưa có". (`trang-thai-chuc-nang.md` vẫn còn dòng "Nhắc lịch, hẹn tái khám qua ZNS ⬜ GĐ2", nên hổng chỉ ở README; trang "Phạm vi" có cùng câu chữ nhưng đó là thay đổi của #35.)

`Scope.tsx` cũng xuất hiện trong combined diff của merge thứ hai, nhưng do hai bên chèn vào hai danh sách cạnh nhau (SIMULATED của #35, MISSING của #36) nên git tự gộp; không có quyết định nào của PR này ở đó.

### Cột trạng thái ✅ dùng cho mã chưa vào `main`

Đầu `trang-thai-chuc-nang.md` có hợp đồng rõ: "Mỗi ô ✅/🟡/🔧/⬜ dưới đây đã được đối chiếu trực tiếp với mã nguồn" tại một commit cụ thể, và chú giải định nghĩa ✅ = "**Đã làm thật** — chạy thật trên Medplum, có kiểm thử". PR này thêm hai dòng:

```
| Đăng ký khám từ xa …, giữ chỗ nhẹ, giờ khám ước tính | ✅ (PR #35, chờ duyệt, 11/12/2026) | M0 | … |
| Nhắc giờ chờ qua SMS/Zalo (bản xem trước)            | 🟡 (PR #35, chờ duyệt, 11/12/2026) | M0 → M1 | … |
```

Mã của #35 có kiểm thử và CI xanh, nhưng nằm trên `22cb5e7`, không nằm trên `cd12c7f` — chính commit mà ghi chú cập nhật mới lấy làm mốc đối chiếu. Cột Trạng thái là thứ người ta quét, và phần "chờ duyệt" trong ngoặc biến mất khi ai đó copy cột đó sang báo cáo. Hoặc dùng ký hiệu riêng cho "đã làm trên nhánh, chờ merge", hoặc giữ dòng ở 🔧 tới khi vào `main`.

Mục "Tiến độ M0 / việc tiếp theo" mới còn tự khai một chú giải khác: "✅ đã merge". Trong cùng một tệp, ✅ vừa là "chức năng chạy thật" vừa là "PR đã merge"; hai nghĩa không trùng nhau vì T-TEN/T-SEC0 là hạ tầng, không phải chức năng người dùng.

### Mốc 13/11 đã qua, bảng theo dõi vẫn nói "trước 13/11"

Kế hoạch neo vào ngày 13/11/2026 ở ít nhất mười chỗ (mục 1, 5.1, 5.3, 5.5, 5.10, 8, 11.3 GO-1311, 11.4). Bản cập nhật mang ngày 11/12/2026 kể rất đủ những gì đã vào `main` từ 17/10, nhưng không trả lời câu hỏi đầu tiên của người đọc: cuộc họp 13/11 đã diễn ra chưa, kết quả thế nào, nếu chưa thì ngày mới là ngày nào.

Hệ quả lộ ra ngay trong dòng mà PR này viết lại:

```
| Kịch bản 10 phút, bản dự phòng, diễn tập hai lần (M0-6) | **Xong phần code (PR #36, chờ duyệt); video dự phòng chưa có** | `pnpm demo:rehearsal` đạt 25/25 bước ngày 11/12/2026 … **Còn lại cần người:** quay video, diễn tập hai lần với người thật và chuẩn bị máy dự phòng vật lý … **trước 13/11** |
```

Cùng một ô vừa ghi kết quả chạy ngày 11/12/2026 vừa hẹn việc "trước 13/11". Bảng 11.3 giữ `GO-1311 | Họp đi/không đi 13/11, gói bằng chứng T1–T10 | M0 | — | 👤` không đổi, còn bảng mới ghi "⏳ Gói bằng chứng T1–T10: chưa làm". Với tài liệu dùng để báo cáo nhà đầu tư, mốc đã trượt là thông tin quan trọng hơn mọi số CI trong cùng đoạn.

### Hai bảng theo dõi, năm chỗ ghi cùng một trạng thái

Sau PR này, trạng thái một việc được ghi ở: bảng 11.3, đoạn văn mục 5.9, mục "Tiến độ M0 / việc tiếp theo", các ngoặc "PR #3x, chờ duyệt (11/12/2026)" trong bảng chức năng, cộng README và `Scope.tsx` cho phần nhãn mô phỏng. Tất cả bằng tay.

Hai bảng đã lệch nhau ngay trong PR này. Bảng mới lập hàng theo năm việc của `.agents/tasks/project-status-next-5-tasks.md`, không theo mã việc của 11.3, nên không khớp 1:1; việc "gói bằng chứng GO-1311" nằm ở hàng 3 của bảng mới với 🔍/⏳ nhưng vẫn là 👤 ở 11.3. Các ngoặc ngày tháng là loại chú thích hết hạn nhanh nhất: #34, #35, #36 vào `main` là mọi ngoặc "chờ duyệt (11/12/2026)" thành sai, và không có gì nhắc ai sửa.

Hàng đầu bảng mới còn ghi trạng thái máy cá nhân: "`main` cục bộ = `origin/main` (`cd12c7f`)". Câu đó đúng với một máy, vào một lúc.

### Prompt Q-ROW và T6-40 viết lại: dẫn chiếu đúng, điều kiện vào việc trái quy ước

Phần dẫn chiếu mã trong hai prompt rất chắc — tôi kiểm từng chỗ trên `origin/main` và nhánh #30: `<li key={i.id}>` ở `Queue.tsx:67`, `data-pending`/`data-attention` trên `[data-testid="sync-status"]` ở `SyncBar.tsx:10`, chú thích "đỉnh ~100.000 điểm/phút (40 × 2.500)" ở đầu `services/bff/scripts/e2e-clinic.ts`, `infra/medplum/admin-credentials.mjs` tồn tại, `queueClickRetries` vẫn còn ở `offline-cycles.mjs` nhánh #30. Câu "đọc không được thì dừng và báo, không ghi mật khẩu vào mã" của T6-40 đặt đúng chỗ, vì bài đo cần siêu quản trị sau khi T-SEC0 bỏ mật khẩu mặc định.

Điều kiện vào việc của Q-ROW thì đổi hướng so với bản cũ và so với quy ước mà chính prompt bắt tuân theo. Bản cũ: *"Nếu M0-S3.5c chưa merge: xếp chồng lên nhánh của nó (cả hai đụng hàng chờ)."* Bản mới: *"PR #30 (M0-S3.5c) đã merge vào `main`. … Chưa merge thì dừng, không xếp chồng."* Quy ước 11.2 mục 1: *"Việc phụ thuộc chưa merge thì xếp chồng lên nhánh của nó và ghi rõ ở đầu PR."* Nếu đây là ngoại lệ có chủ ý — vùng hàng chờ đang bị #30 viết lại, xếp chồng sẽ rất đau khi rebase — thì nên viết lý do ra, vì tác tử đọc 11.2 trước rồi mới đọc prompt và sẽ thấy hai câu lệnh ngược nhau.

Tiêu chí xong của Q-ROW yêu cầu "mục cấp số trên máy được máy chủ nhận (id tạm → id máy chủ) → vẫn là cùng phần tử DOM", và hướng tìm gốc gợi ý khóa dòng theo `clientUuid`. Nhưng `mergeQueue` ở nhánh #30 coi `clientUuid` của máy chủ là tùy chọn: `serverItems.filter((i) => i.clientUuid)`, kèm chú thích *"Máy chủ không trả `clientUuid` (bản cũ): không khớp gì"*. Với máy chủ không trả `clientUuid`, khóa rơi về `id` và dòng vẫn bị dựng lại — tiêu chí không đạt được, trong khi mục "Ranh giới" lại cấm đụng cách khớp của #30. Nên ghi giả định "máy chủ trả `clientUuid`" vào phần đầu vào, hoặc nới tiêu chí cho trường hợp máy chủ cũ. (likely — suy từ mã gộp hàng chờ, chưa chạy thử.)

### Một con số không kiểm chứng lại được

Đối chiếu bằng `gh pr list --state all`, `gh pr checks` và `git`, các khẳng định đều đúng: #32 merge `2026-12-06T17:07Z` và #33 merge `2026-12-07T13:55Z` (cả hai là 07/12 theo giờ +07 như tài liệu ghi); #31 base `fix/lat5-retry-queue-one-row`, chưa vào `main`; danh sách "Đã vào `main`" (#27, #28, #29, #32, #33) không thiếu PR nào merge giữa 17/10 và 11/12; #30, #34, #35, #36 xanh cả ba job, và job e2e chạy đúng năm lệnh mà mục 5.9 kể ra. Khẳng định về mã #35 cũng đúng: ba route `checkin` / `no-show` / `reminder-preview` trong `routes/clinical.ts`, `DEFAULT_SPAM_POLICY = { deltaMinutes: 20, quietMinutes: 15, maxPerVisit: 4 }`, `DEFAULT_FALLBACK_SECONDS = { nhi: 480, noi: 600 }`, và `reminder-send` chỉ có trong union của `audit.ts` — không có `REMINDER_WORKER` hay chỗ gọi nào trong `services/`.

Ngoại lệ là "`pnpm demo:rehearsal` đạt 25/25 bước ngày 11/12/2026". `demo:rehearsal` không xuất hiện trong `.github/workflows/ci.yml`, nên đây là kết quả một lần chạy tay trên stack dev dùng chung. Tài liệu ghi rõ điều kiện (`f9f5cf4`, stack dùng chung) nên không khai quá, nhưng khác mọi số khác trong cùng đoạn, số này không ai dựng lại được và sẽ cũ dần mà không báo. Đáng kèm đường dẫn log hoặc xếp việc đưa bài diễn tập vào CI.

### Xếp loại trong bảng 11.3 và thứ tự ghi chú

Cột "Chặn bởi" của hai hàng bị dùng làm ô ghi chú: `M0-S3.5c | … | — (đã gộp main sau #32, #33; CI xanh)` và `M0-6 | … | — (phần code; còn quay video dự phòng, diễn tập với người thật: việc của người)`. Cả hai nội dung đều không phải thứ đang chặn, nên cột vốn trả lời được "cái gì đang chặn việc này" giờ phải đọc kỹ mới dùng được.

Hàng OFF-8-R3 mới thêm với Đợt = `M1-S1`, trong khi OFF-8 là việc M0 (PR #17, nằm trong bảng M0 của mục 5.9) và bản sửa rủi ro còn lại đã có PR chờ duyệt; DAT-LICH và M0-6 trong cùng bảng được xếp M0. Xếp M1-S1 làm một rủi ro còn lại của M0 trông như đã hoãn sang M1.

Quy ước 11.2 mục 8 viết: *"đổi trạng thái việc thành `🔍 Chờ duyệt`, ghi số PR. **Không** đánh `✅ DONE`."* PR này đánh `✅ DONE` cho T-TEN và T-SEC0, hợp lý vì cả hai đã vào `main`, nhưng quy ước không có mệnh đề nào cho bước "sau khi vào `main` thì ai đánh DONE và ghi ngày" — nên đọc như trái nhau.

Ghi chú cập nhật mới ở `trang-thai-chuc-nang.md` được chèn **trên** dòng "Cập nhật: 13/10/2026" có sẵn, nên khối trích dẫn đầu tệp có bốn mốc (13/10 xác minh, 17/10, 04/11, 11/12) không theo thứ tự, và dòng trông như "ngày cập nhật của tệp" nằm cuối cùng — bản Word cũng vậy. Đổi dòng cũ thành "Bản xác minh đầu: 13/10/2026" là đủ.

### Hai tệp .docx sinh lại bằng tay, không có chốt kiểm

Đọc lại hai blob bằng python-docx: `docs/ke-hoach-trien-khai.docx` 104 tiêu đề/33 bảng, chứa "11/12/2026"; `trang-thai-chuc-nang.docx` 15 tiêu đề/13 bảng, chứa mục "Tiến độ M0" và số "#37" — khớp mô tả PR, và `bb88699` chỉ sinh lại tệp Word tương ứng với tệp `.md` nó sửa.

Thiếu là chốt kiểm. Không bước nào trong `ci.yml` xác nhận `.docx` còn khớp `.md`; quy ước chỉ dặn chạy `python scripts/md-to-docx.py` bằng tay. Một PR sửa `.md` mà quên script sẽ qua CI im lặng và người đọc bản Word nhận tài liệu cũ mà không biết. Rẻ nhất là một job sinh lại rồi so phần văn bản (số tiêu đề/bảng, hoặc trích văn bản so chuỗi) thay vì so byte, vì `.docx` khó sinh lại y hệt byte.

</details>

<details>
<summary>Các tệp đã đổi</summary>

- `README.md` — giải quyết xung đột một vùng ở mục "Giới hạn" (merge `462bf57`): giữ câu "Mô phỏng" và "Chưa có" của #35, giữ câu M0-1 của #36.
- `docs/ke-hoach-trien-khai.md` — F1 và mục 8 (T-TEN, T-SEC0) đổi "chờ duyệt" → "merge 07/12/2026"; 5.9 đổi ngày tiêu đề, viết lại dòng M0-6, thêm đoạn "Từ 17/10 đến 11/12/2026"; 11.3 thêm ghi chú đối chiếu, cập nhật sáu hàng, thêm DAT-LICH và OFF-8-R3; viết lại prompt Q-ROW và T6-40 ở 11.4.
- `trang-thai-chuc-nang.md` — thêm ghi chú cập nhật 11/12, mục "Tiến độ M0 / việc tiếp theo" (9 hàng), hai dòng chức năng mới (đăng ký từ xa, nhắc giờ), ghi PR/ngày ở sáu dòng liên quan.
- `docs/ke-hoach-trien-khai.docx`, `trang-thai-chuc-nang.docx` — sinh lại bằng `scripts/md-to-docx.py`.

Diff đầy đủ: `gh pr diff 37`. Phần riêng của PR: `git show --cc be782e2 462bf57` và `git diff 462bf57..bb88699`.

</details>
