# Làm mới kế hoạch và bảng trạng thái sau PR #35, #36

## Summary

PR #37 ghép hai nhánh tính năng đã review, giữ lại đầy đủ hai phía của xung đột `README.md`, rồi cập nhật kế hoạch, bảng trạng thái chức năng và hai bản Word tương ứng. Phần riêng của PR này không đổi hành vi chạy của ứng dụng; nó đổi nguồn thông tin mà các task tiếp theo dùng để quyết định việc nào đã xong, đang chờ duyệt hoặc đang bị chặn. Trạng thái GitHub tại thời điểm review khớp phần lớn nội dung: #30, #34, #35 và #36 đang mở với ba check xanh; #31 đã merge vào nhánh #30; #32 và #33 đã merge vào `main`. Hai chỗ vẫn cần sửa vì sẽ làm tracker sai ngay khi PR này đủ điều kiện merge.

**Watch for:** **confirmed** — #37 được yêu cầu merge sau #35 và #36 nhưng các tài liệu của chính #37 vẫn ghi hai PR đó “chờ duyệt”; **confirmed** — T-IDEM-2a gắn trạng thái “🔍 Chờ duyệt” với PR #31 dù #31 đã merge và hiện chỉ còn bị chặn bởi #30.

**Verdict**: NEEDS_CHANGES

## High-level view

Nhánh được dựng bằng cách merge #35 rồi #36 vào `origin/main`, sau đó mới thêm hai commit tài liệu. Merge đầu áp dụng sạch; merge thứ hai giải quyết một xung đột ở phần “Giới hạn” của README bằng cách giữ cả trạng thái M0-1 chưa đo từ #36 và phạm vi đăng ký từ xa/nhắc giờ từ #35. Cách ghép này bảo toàn đúng ý nghĩa của hai nhánh, nhưng buộc #37 phải đi sau chúng và phụ thuộc vào trạng thái cuối cùng của chúng.

**Confirmed:** bản cập nhật tracker đối chiếu đúng trạng thái GitHub hiện tại, nhưng sẽ sai tại thời điểm #37 có thể merge. Khi #35 và #36 đã merge, các dòng “chờ duyệt” trong kế hoạch, bảng 11.3 và bảng trạng thái chức năng sẽ lỗi thời; hai bản Word cũng sẽ mang cùng trạng thái cũ.

**Confirmed:** T-IDEM-2a được mô tả đúng trong đoạn lịch sử là đã merge vào nhánh #30 nhưng chưa vào `main`, nhưng bảng 11.3 và phần tiến độ lại dùng ký hiệu “🔍 Chờ duyệt” theo PR #31. Ký hiệu này mâu thuẫn với chú giải trạng thái và `gh pr list --state all`; việc còn chờ thực tế là PR #30.

Hai tệp Word khớp nội dung Markdown đã commit ở mức `word/document.xml`, và cả ba job CI của #37 đều xanh. Phạm vi bảo mật không thay đổi: tài liệu chỉ ghi nhận việc đổi siêu quản trị trên stack dev; kho bí mật production vẫn là việc T-IAC chưa hoàn tất.

<details>
<summary>Issues (2)</summary>

1. **Trạng thái phụ thuộc sẽ lỗi thời khi merge** — **confirmed**: #37 phải merge sau #35 và #36, nhưng các tài liệu vẫn ghi hai PR này “chờ duyệt”. Sau khi merge hai PR phụ thuộc, cập nhật trạng thái/ngày/commit rồi sinh lại cả hai bản Word trước khi merge #37.
2. **T-IDEM-2a trỏ tới PR đã merge như đang chờ duyệt** — **confirmed**: #31 đã merge vào nhánh #30, nhưng bảng 11.3 và phần tiến độ vẫn dùng `🔍 Chờ duyệt` theo #31. Đổi mục này sang trạng thái bị chặn chờ #30 vào `main` và dùng cùng cách diễn đạt ở Markdown lẫn Word.

</details>

<details><summary>Details</summary>

### Xung đột README giữ đúng ranh giới của cả hai tính năng

Lịch sử riêng của #37 có dạng:

```text
origin/main (cd12c7f)
  └─ merge #35 (be782e2)
       └─ merge #36 (462bf57)
            └─ cập nhật tracker và Word (2272c27, bb88699)
```

`git show --remerge-diff 462bf57 -- README.md` cho thấy xung đột nằm ở hai dòng giới hạn. Bản giải quyết giữ dòng “Thời gian khám (M0-1) chưa đo” của #36 và thay câu “chưa có đặt lịch, nhắc lịch” bằng giới hạn chính xác hơn của #35: chưa gửi SMS/Zalo thật, chưa có khách tự đăng ký, khung giờ hẹn cứng hoặc thu tiền. Điều này tránh đưa lại một giới hạn mà #35 vừa triển khai một phần.

### Trạng thái #35 và #36 sẽ cũ ngay khi #37 đủ điều kiện merge

Đây là vấn đề **confirmed** từ chính chiến lược xếp chồng của PR. `trang-thai-chuc-nang.md:47` ghi #37 “merge sau #35 và #36”, trong khi `docs/ke-hoach-trien-khai.md:1093`, `:1105`, `:1506` và `:1507` vẫn gọi #35/#36 là “chờ duyệt”. Cùng trạng thái đó xuất hiện ở `trang-thai-chuc-nang.md:15`, `:50`, `:69`, `:81` và `:133`.

Các câu này đúng tại thời điểm review vì `gh pr list --state all` cho thấy #35 và #36 đang mở. Chúng không thể còn đúng tại thời điểm merge #37, vì điều kiện merge của #37 là hai PR đó đã merge trước. Sau khi merge #35 và #36, cần cập nhật các dòng tương ứng thành đã merge, ghi ngày/commit thực tế, rồi sinh lại cả hai `.docx` trước khi merge #37.

### T-IDEM-2a đang dùng trạng thái của PR đã merge

Vấn đề này **confirmed** bằng cả nội dung trong nhánh và GitHub. `docs/ke-hoach-trien-khai.md:1104` ghi đúng rằng #31 đã merge ngày 07/12 vào nhánh của #30 và chưa vào `main`, nhưng dòng bảng 11.3 tại `:1515` lại ghi `🔍 Chờ duyệt` với PR `#31`. `trang-thai-chuc-nang.md:49` cũng đặt ký hiệu `🔍`, trong khi chú giải ngay phía trên định nghĩa ký hiệu này là “chờ duyệt (có PR)”. GitHub trả #31 ở trạng thái `MERGED`; #30 mới là PR đang mở và giữ thay đổi chưa vào `main`.

Tracker nên biểu diễn T-IDEM-2a là đã merge vào nhánh phụ thuộc nhưng đang bị chặn chờ #30 vào `main`, chẳng hạn dùng `🚧` và dẫn cả `#31 qua #30`, hoặc dùng trạng thái riêng không nói #31 đang chờ duyệt. Cùng cách diễn đạt cần được áp dụng ở kế hoạch, phần tiến độ và bản Word để các nguồn không mâu thuẫn nhau.

### Bản Word và kiểm tra tự động

Hai tệp nhị phân không thể review bằng diff dòng. Tôi dựng lại tài liệu trong bộ nhớ bằng `scripts/md-to-docx.py` rồi so `word/document.xml`; cả `docs/ke-hoach-trien-khai.docx` và `trang-thai-chuc-nang.docx` khớp chính xác với Markdown hiện tại. `gh pr checks 37` cũng cho thấy job kiểu/đơn vị/build, tích hợp Medplum thật và e2e Chromium đều thành công.

### Phạm vi bảo mật của cập nhật trạng thái

Ranh giới bảo mật **confirmed** trong phần mới là việc đổi tài khoản siêu quản trị chỉ áp dụng cho stack Medplum dev dùng chung. Tài liệu nói thông tin đăng nhập mới nằm trong `.env` không commit, và `infra/medplum/.gitignore` thực sự loại tệp đó; kế hoạch vẫn giữ kho bí mật production ở T-IAC. Vì PR này chỉ cập nhật trạng thái, nó không cung cấp thêm bằng chứng vận hành ngoài tuyên bố `check-security.mjs` đạt 3/3 và không nên được hiểu là đã hoàn tất quản lý bí mật production.

</details>

<details>
<summary>File map</summary>

- `README.md` — hợp nhất câu chữ giới hạn của đăng ký từ xa/nhắc giờ và M0-1.
- `docs/ke-hoach-trien-khai.md` — cập nhật 5.9, bảng 11.3, trạng thái T-TEN/T-SEC0 và prompt Q-ROW/T6-40.
- `docs/ke-hoach-trien-khai.docx` — bản Word sinh lại từ kế hoạch Markdown.
- `trang-thai-chuc-nang.md` — thêm tiến độ M0 và cập nhật trạng thái chức năng theo các PR hiện tại.
- `trang-thai-chuc-nang.docx` — bản Word sinh lại từ bảng trạng thái Markdown.

Full diff: `gh pr diff 37` hoặc [GitHub PR #37](https://github.com/hunglv3h-svg/phongmach/pull/37/files).

</details>
