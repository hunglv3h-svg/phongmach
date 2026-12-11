# Final consolidated issues report — Đồng bộ kế hoạch 5.9/11.3, bảng trạng thái chức năng và hai bản Word sau khi gộp #35, #36 (PR #37 (https://github.com/hunglv3h-svg/phongmach/pull/37), stacked on #35 and #36: review only its own changes, i.e. the two merge commits' conflict resolutions (README.md) plus commits after the second merge up to bb88699 (docs/ke-hoach-trien-khai.md 5.9/11.3, trang-thai-chuc-nang.md, regenerated docx); check status claims against gh pr list --state all)

Issues are sorted from highest to lowest combined importance/confidence.

---

## 1. Trạng thái "chờ duyệt" của #35 và #36 sẽ sai ngay tại thời điểm #37 được merge

**Severity: High** · *(cluster: độ chính xác trạng thái trong tracker — see also #2, #4, #10)*

- **User impact:** Người đọc tracker ngay sau khi #37 vào `main` sẽ thấy hai PR đã merge bị ghi là còn chờ duyệt, nên đánh giá sai việc nào đã xong và việc nào còn phải theo. Hai bản `.docx` dùng để báo cáo mang đúng trạng thái cũ đó.
- **Issue:** Điều kiện merge của #37 là #35 và #36 đã vào `main` trước (`trang-thai-chuc-nang.md:47` ghi rõ "merge sau #35 và #36"), nhưng chính tài liệu của #37 vẫn gọi hai PR này là "chờ duyệt": `docs/ke-hoach-trien-khai.md:1093`, `:1105`, `:1506`, `:1507` và `trang-thai-chuc-nang.md:15`, `:50`, `:69`, `:81`, `:133`. Các ngoặc "(PR #35, chờ duyệt, 11/12/2026)" trong bảng chức năng là loại chú thích hết hạn nhanh nhất và không có gì nhắc ai sửa. Đúng tại thời điểm review (`gh pr list --state all`: #30, #34, #35, #36 đang mở), nhưng không thể còn đúng tại thời điểm merge.
- **Recommendation:** Trước khi merge #37, cập nhật các dòng này thành đã merge kèm ngày/commit thực tế rồi sinh lại cả `docs/ke-hoach-trien-khai.docx` và `trang-thai-chuc-nang.docx`. Bỏ ngày trong các ngoặc "chờ duyệt", hoặc gom toàn bộ trạng thái PR về một bảng duy nhất để chỉ phải sửa một chỗ.

## 2. Cột Trạng thái gắn ✅/🟡 cho mã chưa có trên `main`

**Severity: High** · *(cluster: độ chính xác trạng thái trong tracker — see also #1, #6)*

- **User impact:** Người quét cột Trạng thái thấy xanh cho chức năng chưa tồn tại trên `main`; khi cột đó được copy sang báo cáo, phần "chờ duyệt" trong ngoặc biến mất và trạng thái thành khẳng định sai.
- **Issue:** `trang-thai-chuc-nang.md` mở đầu bằng hợp đồng "mỗi ô ✅/🟡/🔧/⬜ đã được đối chiếu trực tiếp với mã nguồn" tại một commit cụ thể (`cd12c7f`), và chú giải định nghĩa ✅ = "đã làm thật, chạy thật trên Medplum, có kiểm thử". Hai dòng mới (đăng ký khám từ xa + giữ chỗ nhẹ; nhắc giờ chờ qua SMS/Zalo) mang ✅ và 🟡 cho mã nằm ở `22cb5e7` của #35, không nằm ở `cd12c7f`.
- **Recommendation:** Dùng một ký hiệu riêng cho "xong trên nhánh, chờ merge", hoặc giữ hai dòng ở 🔧 cho tới khi #35 vào `main`, rồi mới đổi sang ✅/🟡.

## 3. Mốc đi/không đi 13/11/2026 đã trôi qua mà tài liệu không nói

**Severity: High**

- **User impact:** Tài liệu dùng để báo cáo nhà đầu tư không trả lời câu hỏi đầu tiên của người đọc: cuộc họp 13/11 đã diễn ra chưa, kết quả thế nào, mốc mới là ngày nào. Mốc đã trượt là thông tin quan trọng hơn mọi số CI trong cùng đoạn.
- **Issue:** Kế hoạch neo vào 13/11/2026 ở khoảng mười chỗ (mục 1, 5.1, 5.3, 5.5, 5.10, 8, 11.3 hàng `GO-1311`, 11.4), nhưng đoạn mới "Từ 17/10 đến 11/12/2026" trong `docs/ke-hoach-trien-khai.md` mục 5.9 không nêu hiện trạng mốc đó. Hệ quả lộ ra ngay trong ô vừa viết lại: dòng M0-6 ghi kết quả chạy ngày 11/12/2026 nhưng vẫn hẹn phần việc của người (quay video, diễn tập, máy dự phòng) "trước 13/11". Hàng `GO-1311` ở 11.3 vẫn để 👤 không đổi.
- **Recommendation:** Thêm một câu về mốc 13/11 (đã họp / hoãn / chưa có mốc mới) vào đoạn cập nhật, sửa đuôi dòng M0-6 sang mốc còn hiệu lực, và đồng bộ hàng `GO-1311`.

## 4. T-IDEM-2a mang trạng thái "🔍 Chờ duyệt" theo một PR đã merge

**Severity: Medium** · *(cluster: độ chính xác trạng thái trong tracker — see also #1)*

- **User impact:** Việc này trông như chỉ còn chờ người duyệt #31, trong khi thực tế nó bị chặn bởi một PR khác chưa vào `main`; người lập kế hoạch sẽ ước sai thời điểm nó xong.
- **Issue:** `docs/ke-hoach-trien-khai.md:1104` mô tả đúng rằng #31 đã merge ngày 07/12 vào nhánh của #30 và chưa vào `main`, nhưng hàng bảng 11.3 ở `:1515` lại ghi `🔍 Chờ duyệt` với PR `#31`, và `trang-thai-chuc-nang.md:49` cũng đặt 🔍 — ký hiệu mà chú giải ngay phía trên định nghĩa là "chờ duyệt (có PR)". `gh pr list --state all` trả #31 ở trạng thái `MERGED`; PR đang mở và giữ thay đổi chưa vào `main` là #30.
- **Recommendation:** Biểu diễn T-IDEM-2a là đã merge vào nhánh phụ thuộc nhưng bị chặn chờ #30 vào `main` — ví dụ 🚧 kèm dẫn chiếu "#31 qua #30" — và dùng cùng cách diễn đạt ở mục 5.9, bảng 11.3, `trang-thai-chuc-nang.md` và cả hai bản Word.

## 5. Giải quyết xung đột README làm mất câu duy nhất nói "chưa có nhắc lịch"

**Severity: Medium**

- **User impact:** Người xem demo đọc mục "Giới hạn" của README thấy bản xem trước "nhắc giờ chờ qua SMS/Zalo" nằm cạnh danh sách "Chưa có" không còn nhắc lịch hẹn, rất dễ hiểu là đã có nhắc hẹn thật — đúng loại nhãn trung thực mà tiêu chí M0-5 nhắm tới.
- **Issue:** Ở merge thứ hai (`462bf57`), vùng xung đột trong mục "Giới hạn" được giải quyết bằng câu "Chưa có" của #35 ("gửi tin SMS/Zalo thật (ZNS), khách tự đăng ký từ xa, khung giờ hẹn cứng, thu tiền") thay cho câu của #36 có cụm "đặt lịch, nhắc lịch". "Đặt lịch" vẫn được phủ bởi "khung giờ hẹn cứng", nhưng "nhắc lịch" không còn chỗ nào trong `README.md` nói là chưa có. Cách ghép này có mặt đúng: nó tránh tái khẳng định một giới hạn mà #35 vừa triển khai một phần, nên chỉ thiếu đúng cụm "nhắc lịch hẹn".
- **Recommendation:** Thêm lại "nhắc lịch hẹn" vào câu "Chưa có" của `README.md`, giữ nguyên phần còn lại của bản giải quyết.

## 6. Ký hiệu ✅ có hai nghĩa trong cùng một tệp

**Severity: Medium** · *(cluster: độ chính xác trạng thái trong tracker — see also #2, #17)*

- **User impact:** Cùng một ký hiệu vừa nghĩa "chức năng chạy thật, có kiểm thử" vừa nghĩa "PR đã merge", nên không thể đọc một ô ✅ mà biết nó khẳng định điều gì.
- **Issue:** Chú giải gốc đầu `trang-thai-chuc-nang.md` định nghĩa ✅ = "đã làm thật, chạy thật trên Medplum, có kiểm thử"; mục mới "Tiến độ M0 / việc tiếp theo" tự khai ✅ = "đã merge". Hai nghĩa không trùng nhau: T-TEN và T-SEC0 là hạ tầng, không phải chức năng người dùng.
- **Recommendation:** Đổi ký hiệu của bảng tiến độ mới sang bộ riêng, hoặc ghi rõ chú giải đó chỉ áp dụng trong phạm vi bảng đó.

## 7. Hai bảng theo dõi lệch nhau ngay trong PR này

**Severity: Medium** · *(cluster: trùng lặp nguồn trạng thái — see also #10)*

- **User impact:** Hai bảng trong cùng bộ tài liệu cho hai câu trả lời khác nhau về cùng một việc, nên người theo tiến độ không biết tin bảng nào.
- **Issue:** Mục "Tiến độ M0 / việc tiếp theo" mới ở `trang-thai-chuc-nang.md` lập hàng theo năm việc của `.agents/tasks/project-status-next-5-tasks.md`, không theo mã việc của bảng 11.3, nên không khớp 1:1. Việc gói bằng chứng `GO-1311` là 👤 ở 11.3 nhưng 🔍/⏳ ở bảng mới.
- **Recommendation:** Khớp hàng theo mã việc của 11.3, hoặc thêm cột mã việc tương ứng để hai bảng đối chiếu được.

## 8. Điều kiện vào việc của prompt Q-ROW trái quy ước xếp chồng 11.2

**Severity: Medium**

- **User impact:** Tác tử nhận việc đọc quy ước 11.2 trước rồi mới đọc prompt, gặp hai câu lệnh ngược nhau và sẽ dừng hoặc tự quyết — mất một lượt làm việc.
- **Issue:** Prompt Q-ROW viết lại ở `docs/ke-hoach-trien-khai.md` mục 11.4 ghi "PR #30 (M0-S3.5c) đã merge vào `main`… Chưa merge thì dừng, không xếp chồng", trong khi quy ước 11.2 mục 1 ghi "việc phụ thuộc chưa merge thì xếp chồng lên nhánh của nó và ghi rõ ở đầu PR". Bản prompt cũ nói đúng theo quy ước ("xếp chồng lên nhánh của nó").
- **Recommendation:** Nếu đây là ngoại lệ có chủ ý vì vùng hàng chờ đang bị #30 viết lại, ghi lý do ngoại lệ ngay trong prompt; nếu không, sửa prompt cho khớp 11.2 mục 1.

## 9. Tiêu chí xong của Q-ROW giả định máy chủ trả `clientUuid`

**Severity: Medium**

- **User impact:** Việc có thể không bao giờ đạt tiêu chí xong trên stack máy chủ bản cũ, nên tác tử làm xong vẫn bị đánh là chưa đạt.
- **Issue:** Prompt Q-ROW yêu cầu "mục cấp số trên máy được máy chủ nhận (id tạm → id máy chủ) → vẫn là cùng phần tử DOM", nhưng `mergeQueue` trên nhánh #30 coi `clientUuid` của máy chủ là tùy chọn (`serverItems.filter((i) => i.clientUuid)`, kèm chú thích "máy chủ không trả `clientUuid` (bản cũ): không khớp gì"). Khi máy chủ không trả `clientUuid`, khóa rơi về `id` và dòng vẫn bị dựng lại, trong khi mục "Ranh giới" của prompt lại cấm đụng cách khớp của #30.
- **Recommendation:** Ghi giả định "máy chủ trả `clientUuid`" vào phần đầu vào của prompt, hoặc nới tiêu chí cho trường hợp máy chủ bản cũ.

## 10. Cùng một trạng thái được ghi tay ở năm chỗ

**Severity: Medium** · *(cluster: trùng lặp nguồn trạng thái — see also #1, #7)*

- **User impact:** Mỗi lần một PR vào `main` phải sửa năm chỗ; lần quên nào cũng để lại một nguồn nói sai mà không có cảnh báo.
- **Issue:** Sau PR này, trạng thái một việc nằm ở: bảng 11.3, đoạn văn mục 5.9, mục "Tiến độ M0 / việc tiếp theo", các ngoặc "PR #3x, chờ duyệt (11/12/2026)" trong bảng chức năng, cộng `README.md` và trang "Phạm vi" (`Scope.tsx`) cho phần nhãn mô phỏng. Tất cả cập nhật bằng tay và đã lệch nhau (xem #7).
- **Recommendation:** Chọn một nguồn chuẩn (bảng 11.3) và để các chỗ khác trỏ về nó, hoặc ghi rõ trong quy ước 11.2 rằng chi phí đồng bộ tay này được chấp nhận và liệt kê đủ năm chỗ phải sửa.

## 11. Không có chốt kiểm `.docx` khớp `.md` trong CI

**Severity: Medium** · *(cluster: khả năng kiểm chứng của tài liệu — see also #16)*

- **User impact:** Người đọc bản Word có thể nhận tài liệu cũ mà không biết, vì PR sửa `.md` nhưng quên sinh lại `.docx` vẫn qua CI im lặng.
- **Issue:** Hai tệp Word trong PR này sinh lại đúng — đối chiếu `word/document.xml` sau khi dựng lại bằng `scripts/md-to-docx.py` cho kết quả khớp Markdown đã commit, và `bb88699` chỉ sinh lại tệp Word tương ứng với tệp `.md` nó sửa. Nhưng `.github/workflows/ci.yml` không có bước nào xác nhận hai bên còn khớp; quy ước chỉ dặn chạy script bằng tay.
- **Recommendation:** Thêm một job sinh lại `.docx` rồi so phần văn bản (số tiêu đề/bảng hoặc chuỗi trích) thay vì so byte, vì `.docx` khó sinh lại y hệt byte.

## 12. OFF-8-R3 được xếp đợt M1-S1 dù là rủi ro còn lại của một việc M0

**Severity: Low**

- **User impact:** Một rủi ro còn lại của M0 trông như đã hoãn sang M1, nên có thể bị bỏ ra khỏi phạm vi chuẩn bị demo.
- **Issue:** Hàng `OFF-8-R3` mới thêm vào bảng 11.3 với Đợt = `M1-S1`, trong khi OFF-8 là việc M0 (PR #17, nằm trong bảng M0 của mục 5.9), bản sửa rủi ro còn lại đã có PR chờ duyệt, và DAT-LICH cùng M0-6 trong cùng bảng được xếp M0.
- **Recommendation:** Soát lại đợt của `OFF-8-R3`; nếu phải xong trước demo thì để M0.

## 13. Cột "Chặn bởi" của bảng 11.3 bị dùng làm ô ghi chú

**Severity: Low**

- **User impact:** Cột vốn trả lời được "cái gì đang chặn việc này" giờ phải đọc kỹ mới dùng được, nên khó lọc ra việc thật sự bị chặn.
- **Issue:** Hai hàng điền nội dung không phải thứ đang chặn: `M0-S3.5c` ghi "— (đã gộp main sau #32, #33; CI xanh)" và `M0-6` ghi "— (phần code; còn quay video dự phòng, diễn tập với người thật: việc của người)".
- **Recommendation:** Chuyển hai ghi chú này sang cột Trạng thái hoặc xuống đoạn văn mục 5.9, để cột "Chặn bởi" chỉ chứa mã việc đang chặn hoặc "—".

## 14. Trạng thái máy cá nhân nằm trong tài liệu dùng chung

**Severity: Low**

- **User impact:** Người đọc khác thấy một khẳng định không đúng với máy của họ và không có cách kiểm chứng.
- **Issue:** Hàng đầu của bảng tiến độ mới trong `trang-thai-chuc-nang.md` ghi "`main` cục bộ = `origin/main` (`cd12c7f`)" — đúng với một máy, vào một lúc.
- **Recommendation:** Bỏ dòng này hoặc đổi thành phát biểu về `origin/main`.

## 15. Khối ngày đầu `trang-thai-chuc-nang.md` không theo thứ tự

**Severity: Low**

- **User impact:** Khối trích dẫn đầu tệp có bốn mốc (13/10 xác minh, 17/10, 04/11, 11/12) không theo thứ tự và dòng trông như "ngày cập nhật của tệp" lại nằm cuối, nên người đọc dễ tưởng tài liệu cũ hơn thực tế. Bản Word mang cùng thứ tự đó.
- **Issue:** Ghi chú cập nhật 11/12 được chèn phía trên dòng "Cập nhật: 13/10/2026" có sẵn thay vì phía dưới.
- **Recommendation:** Đổi dòng cũ thành "Bản xác minh đầu: 13/10/2026" (hoặc xếp lại các mốc theo thứ tự) rồi sinh lại `trang-thai-chuc-nang.docx`.

## 16. Kết quả `pnpm demo:rehearsal` 25/25 không ai dựng lại được

**Severity: Low** · *(cluster: khả năng kiểm chứng của tài liệu — see also #11)*

- **User impact:** Khác mọi số khác trong cùng đoạn, con số này sẽ cũ dần mà không có gì báo, nên người đọc không biết nó còn đúng không.
- **Issue:** `demo:rehearsal` không có trong `.github/workflows/ci.yml`, nên "đạt 25/25 bước ngày 11/12/2026" ở mục 5.9 là kết quả một lần chạy tay trên stack dev dùng chung. Tài liệu ghi rõ điều kiện (`f9f5cf4`, stack dùng chung) nên không khai quá, nhưng không dẫn được bằng chứng.
- **Recommendation:** Kèm đường dẫn log của lần chạy, hoặc xếp một việc đưa bài diễn tập vào CI.

## 17. Quy ước 11.2 mục 8 thiếu bước đánh DONE sau khi PR vào `main`

**Severity: Low** · *(cluster: quy ước trạng thái — see also #6)*

- **User impact:** Người làm theo quy ước không biết ai đổi trạng thái sang xong và ghi ngày, nên bảng trạng thái tụt lại sau `main`.
- **Issue:** Quy ước 11.2 mục 8 viết "đổi trạng thái việc thành `🔍 Chờ duyệt`, ghi số PR. Không đánh `✅ DONE`." PR này đánh `✅ DONE` cho T-TEN và T-SEC0 — hợp lý vì cả hai đã vào `main` — nhưng quy ước không có mệnh đề nào cho bước sau khi merge, nên đọc như trái nhau.
- **Recommendation:** Thêm vào mục 8 một mệnh đề cho bước sau merge: sau khi PR vào `main` thì đánh `✅ DONE` kèm ngày và commit.
