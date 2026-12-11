# Bài diễn tập trình diễn tự động trên bản build, kịch bản 10 phút và nhãn trung thực cho số "Thời gian khám"

PR #36 thêm `pnpm demo:rehearsal`: một script dựng sẵn (`infra/demo-rehearsal.mjs`) nạp một cặp phòng khám demo tạm, build giao diện, chạy BFF riêng ở 8114 và `vite preview` ở 4173, rồi cho `apps/clinic-web/e2e/demo-rehearsal.mjs` đi hết 7 nhịp của kịch bản 5.3 trên Chromium thật trong 25 bước. Kèm theo là `docs/kich-ban-trinh-dien.md` (kịch bản 10 phút theo phút, cách ngắt mạng an toàn, sự cố đã gặp), mục "Danh sách kiểm tra máy dự phòng" trong README, và thay đổi chức năng duy nhất: hai dòng nhãn trung thực ở `Metrics.tsx` và `Scope.tsx` nói số p50/p90 đang xem là dữ liệu demo mô phỏng, M0-1 chưa đo. Script bọc ngoài bám đúng khuôn của `infra/e2e-cycles.mjs` và `infra/trial.mjs` đã có trên `main`: tệp phòng khám riêng, cổng riêng, không dừng tiến trình lạ, ngắt mạng bằng `context.setOffline`.

Watch for: (1) dòng nhãn mới ở `Metrics.tsx` hiện vô điều kiện, nên ở đường thật và ở phòng khám thử M0-1 nó sẽ nói sai, và assert mới trong `visit.mjs` chốt luôn câu vô điều kiện đó — [confirmed]; (2) `resetDemoQueue(BASE)` trong khối `finally` chạy cả khi chốt kiểm tra "đúng phiên bản tạm" ở bước 0 thất bại, nên chạy `e2e:demo` với `E2E_URL` trỏ sai sẽ dọn hàng chờ của phòng khám demo dùng chung — [confirmed]; (3) cổng nghiệm thu "Đạt 25/25" in `${beat}/${beat}` nên không bao giờ trượt được — [confirmed]; (4) bài diễn tập cố ý chạy trên dữ liệu khác với dữ liệu lên sân khấu, nên bảng "Số liệu kỳ vọng" của kịch bản không được bài nào chốt — [confirmed].

**Verdict**: NEEDS_CHANGES

## High-level view

Tách dữ liệu là lựa chọn thiết kế trung tâm: mỗi lần chạy nạp một cặp phòng khám **mới** vào `services/bff/.data/demo-rehearsal/tenants.json` để không làm lệch số thứ tự của hai phòng khám demo dùng chung, và script từ chối chạy khi cổng 4173/8114 đang do tiến trình khác giữ thay vì dừng tiến trình lạ. Hệ quả của cách tách đó: bài diễn tập không bao giờ kiểm chính dữ liệu mà người trình bày sẽ đọc trên sân khấu, và mỗi lần chạy để lại thêm hai Project kèm một cặp khóa máy khách trong Medplum dùng chung, không ai thu hồi.

Cổng nghiệm thu yếu hơn vẻ ngoài. Bài thoát mã khác 0 khi một bước đỏ, nhưng con số "25/25" mà README, kịch bản và mô tả PR dùng làm tiêu chí xong được in ra bằng `Đạt ${beat}/${beat}`: không hằng số tổng bước, không khẳng định cả 7 nhịp đã chạy.

Đường dọn dẹp fail-open. Bước 0 khẳng định đúng hai phòng khám demo và hàng chờ Nội trộn 6 ca [1 đang khám, 3 chờ, 2 xong] để chặn việc chạy nhầm phiên bản, nhưng khối `finally` gọi `resetDemoQueue(BASE)` bất kể chốt đó đỗ hay đỏ — hủy mọi lượt đang chờ và kết thúc lượt đang khám của `noi-tong-quat` ở đúng địa chỉ mà `E2E_URL` trỏ tới.

Thay đổi chức năng nhắm đúng chỗ: màn "Thời gian khám" từ nay nói rõ số p50/p90 là dữ liệu demo. Nhưng dòng nhãn không theo chế độ. `App.tsx` đã giữ sẵn `mode: 'demo' | 'real'` và truyền cho `DemoBanner`; `Metrics.tsx` không nhận nó, nên câu "các con số trên trang này tính từ dữ liệu demo mô phỏng" sẽ hiện cả ở phòng khám thử M0-1 và ở đường `AUTH_MODE=real`, đúng chỗ số đo là thật.

Tài liệu vận hành là phần dày nhất của PR: checklist máy dự phòng chia bốn nhóm, ghi thẳng "Video quay sẵn: chưa có", cấm ngắt mạng bằng cách dừng container. Hai chỗ hở: checklist đặt `pnpm demo:rehearsal` thành ô bắt buộc nhưng không nói bước seed cần tài khoản siêu quản trị Medplum — đúng lỗi làm lần chạy đầu của chính phiên này đỏ; và sau PR này trạng thái M0-6 tự mâu thuẫn trong cùng hai tệp mà PR đang sửa.

Hai dòng nhãn mới được khóa bằng assert trong `visit.mjs`, bài mà CI đang chạy, nên thay đổi chức năng có người gác. Bản thân bài diễn tập 25 bước không vào CI, nên nó là cổng thủ công.

Bốn phát hiện của vòng review trước không nhắc lại ở đây: thân commit `4e8f9bb` đã viết lại đúng thiết kế cuối, dòng trống trước đoạn M0-6 đã có thật trong tệp, hai mục còn lại (bằng chứng đột biến cho assert nhãn ở bước 22/23; bước tracker và `.docx`) đã ghi là mở trong mô tả PR.

<details>
<summary>Issues (12)</summary>

1. **Dọn hàng chờ fail-open** (chặn) — `finally` gọi `resetDemoQueue(BASE)` cả khi chốt bước 0 vừa đỏ, nên chạy `e2e:demo` với `E2E_URL` trỏ vào phiên bản dùng chung sẽ dọn hàng chờ của phòng khám demo dùng chung. Chỉ dọn khi chốt bước 0 đã đỗ. [confirmed]
2. **Nhãn Metrics không theo chế độ** (chặn) — `metrics-demo-note` hiện vô điều kiện nên sẽ nói sai ở phòng khám thử M0-1 và ở `AUTH_MODE=real`. Truyền `mode` từ `App.tsx` xuống `Metrics`, chỉ hiện khi `mode === 'demo'`, và sửa assert trong `visit.mjs` theo. [confirmed]
3. **"25/25" tự chứng minh** — `Đạt ${beat}/${beat}` không bao giờ trượt được, nên tiêu chí xong của M0-6 trôi được mà không ai thấy. Thêm `assert.equal(beat, 25)` (hoặc đếm số nhịp `phase()`) trước dòng in. [confirmed]
4. **Bảng "Số liệu kỳ vọng" không ai chốt** — bài diễn tập chạy trên phòng khám tạm của chính nó nên không kiểm bộ số của phòng khám dùng chung mà người trình bày đọc trên sân khấu. Thêm một bước chỉ-đọc trên phòng khám dùng chung, hoặc ghi rõ bảng số chỉ là tham khảo và người trình bày đọc số từ màn hình. [confirmed]
5. **Khẳng định ưu tiên "Đã hẹn" đúng rỗng** — `findIndex(Bình) < findIndex(An)` đỗ khi hàng "Trần Thị Bình" không có trong danh sách chờ (`-1 < 0`). Khẳng định cả hai chỉ số `>= 0` trước khi so sánh. [confirmed]
6. **Thiếu phụ thuộc tài khoản siêu quản trị** — checklist bắt chạy `pnpm demo:rehearsal` nhưng không nói bước seed cần `MEDPLUM_ADMIN_EMAIL`/`MEDPLUM_ADMIN_PASSWORD` (hoặc `.env` của stack đã qua `secure-admin.mjs`). Thêm một ô vào checklist và một mục vào "Sự cố ĐÃ xảy ra". [confirmed]
7. **Project và khóa máy khách tích lũy** — mỗi lần chạy tạo thêm hai Project kèm `clientId`/`secret` không ai thu hồi, trong khi checklist và kịch bản đều yêu cầu chạy thêm. Dùng lại tệp phòng khám khi nó đã có (cờ `DEMO_FRESH=1` để buộc nạp mới), hoặc thêm lệnh dọn Project tạm. [confirmed]
8. **Chép `.demo-tenants.json` qua USB** — checklist đề xuất mang tệp chứa `clientId`/`secret` của từng phòng khám sang máy dự phòng, không có bước xóa khỏi USB. Đưa phương án nạp lại dữ liệu trên máy dự phòng lên trước và thêm bước xóa. [likely]
9. **Trạng thái M0-6 tự mâu thuẫn** — `README.md:66` và `ke-hoach-trien-khai.md:1106`, bảng tracker 11.3 (dòng 1493), đoạn prompt M0-6 (1659–1668) vẫn ghi "treo lại" / "nhánh cục bộ chưa đẩy". Sửa ít nhất hai chỗ nằm trong hai tệp PR này đã mở ra sửa. [confirmed]
10. **Cổng 25 bước không có ai gác tự động** — `ci.yml` không chạy `e2e:demo`/`demo:rehearsal`. Ghi rõ ở README hoặc mục 5.9 rằng đây là cổng thủ công, hoặc thêm một job tùy chọn. [confirmed]
11. **Thông báo chờ sai số** — `ready()` báo "không sẵn sàng … sau 60 giây" trong khi trần thật tới ~5 phút (120 vòng × (fetch 2 s + ngủ 0,5 s)). Sửa câu báo hoặc giảm số vòng. [confirmed]
12. **Mảng `timings` chết** — được ghi ở mỗi bước rồi không ai đọc. Bỏ đi, hoặc in tóm tắt thời lượng theo nhịp. [confirmed]

</details>

<details>
<summary>Details</summary>

### Hình dạng của `pnpm demo:rehearsal` và chỗ nó rời khỏi sân khấu

```
pnpm demo:rehearsal  (infra/demo-rehearsal.mjs)
  ├─ seed  → services/bff/.data/demo-rehearsal/tenants.json   cặp phòng khám MỚI mỗi lần chạy
  │            └── Medplum dùng chung :8103   +2 Project, +2 cặp khóa máy khách / lần chạy
  ├─ build → apps/clinic-web/dist
  ├─ BFF     node --import tsx src/server.ts   AUTH_MODE=demo   127.0.0.1:8114
  ├─ web     vite preview --host 127.0.0.1 --port 4173 --strictPort   (BFF_URL → :8114)
  └─ e2e     apps/clinic-web/e2e/demo-rehearsal.mjs   E2E_URL=:4173
               25 bước / 7 nhịp, exit 1 nếu một bước đỏ

SÂN KHẤU (buổi trình diễn thật)
  infra/dev-up.sh → BFF :8110 + services/bff/.demo-tenants.json   hai phòng khám DÙNG CHUNG
  vite preview :4173                                              ← người trình bày đọc số ở đây
```

Hai cột không gặp nhau ở bất kỳ điểm nào. Bài diễn tập dựng phòng khám riêng với `DEMO_SEED_PATIENTS` mặc định 12; sân khấu dùng cặp phòng khám dùng chung do `infra/dev-up.sh` nạp với số bệnh nhân khác. Vì vậy bảng "Số liệu kỳ vọng (đã đo trên demo, dùng để nói đúng con số)" của `docs/kich-ban-trinh-dien.md` — hàng chờ 6 ca mỗi phòng, Nội ~20 lượt p50 ~58s / p90 ~110s, Nhi ~13 lượt, nhật ký Nội ~50–100 dòng — không được bài nào chốt lại. Bài diễn tập khẳng định p50/p90 **là số**, không khẳng định chúng gần các giá trị trong bảng; và nó khẳng định hàng chờ 6 ca trộn [1,3,2] trên phòng khám **tạm của chính nó**.

Dòng pre-show của kịch bản ("Chạy `pnpm demo:rehearsal` một lần cuối: `Đạt 25/25 bước`") vì thế xác nhận các luồng còn lái được, chứ không xác nhận các con số sắp đọc trên sân khấu. [confirmed]

### Dọn hàng chờ fail-open: chốt đỏ vẫn dọn

Bước 0 đọc `/api/session/demo-users`, khẳng định đúng hai slug `nhi` + `noi-tong-quat`, rồi khẳng định hàng chờ Nội có 6 ca trộn [1, 3, 2]. Ý định rõ: trỏ bài vào một phiên bản khác thì chốt này đỏ trước khi bài kịp ghi gì. Nhưng khối cuối:

```js
} finally {
  try {
    await context.setOffline(false);
    await resetDemoQueue(BASE);      // ← chạy cả khi chốt ở bước 0 vừa đỏ
  } catch { /* bỏ qua */ }
  await browser.close().catch(() => {});
}
```

`resetDemoQueue(base)` (trong `offline-helpers.mjs`) mở phiên `noi-tong-quat` / `noi-assistant` ở `base`, gọi `POST /api/queue/{id}/cancel` cho mọi người đang chờ và `POST /api/visits/{id}/complete` cho lượt đang khám. Chạy `pnpm --filter @phongmach/clinic-web e2e:demo` với `E2E_URL` trỏ vào phiên bản dev dùng chung — sai sót dễ xảy ra, vì `e2e:demo` là script công khai trong `package.json` và các bài e2e khác vẫn dùng `E2E_URL` theo cách này, kể cả trong `ci.yml` — làm chốt bước 0 đỏ rồi vẫn dọn sạch hàng chờ của phòng khám demo dùng chung ngay sau đó. Bất biến mà chính tệp này tuyên bố ở chú thích đầu ("KHÔNG chạy trên phòng khám demo dùng chung") bị vi phạm bởi đường lỗi của nó.

Cách chữa rẻ: đặt một cờ sau khi chốt bước 0 đỗ và chỉ dọn khi cờ bật; hoặc đòi bài thấy tệp phòng khám tạm (`services/bff/.data/demo-rehearsal/tenants.json`) mới cho chạy. [confirmed]

### "Đạt 25/25" không thể trượt

```js
console.log(`\nĐạt ${beat}/${beat} bước (đủ 7 nhịp của kịch bản 5.3) trên ${BASE}. ...`);
```

Tử số và mẫu số là cùng một biến; không có hằng số tổng bước, không có khẳng định số nhịp `phase()` đã chạy. Phần chắc vẫn chắc: một bước đỏ thì bài thoát mã 1. Nhưng "25/25" là tiêu chí xong của M0-6, nằm trong README, trong checklist pre-show và trong mô tả PR. Một lần sửa sau này làm mất một nhịp (xóa một khối, `return` sớm, một `if` bọc quanh một bước) sẽ in "Đạt 24/24 bước (đủ 7 nhịp…)" và thoát 0. [confirmed]

### Nhãn trung thực không theo chế độ

`Metrics.tsx` thêm một dòng vô điều kiện:

```tsx
<p className="muted" data-testid="metrics-demo-note">Các con số trên trang này tính từ <b>dữ liệu demo mô phỏng</b>, không phải số đo M0-1 với bác sĩ thật. Mốc nghiệm thu M0-1 (3 bác sĩ thật, mỗi người ≥10 lượt) chưa đo.</p>
```

Hôm nay câu này đúng ở mọi nơi đang có người xem. Nó thành sai ngay ở chỗ dự án đang hướng tới: `pnpm trial:up` dựng phòng khám thử để đo M0-1 với bác sĩ thật, và màn "Thời gian khám" của phiên thử đó sẽ khẳng định số của chính nó là dữ liệu demo mô phỏng. Tương tự ở đường `AUTH_MODE=real` của T-IDP. Thông tin cần để tránh đã có sẵn: `App.tsx` giữ `const [mode, setMode] = useState<'demo' | 'real'>()` và truyền cho `DemoBanner`, nơi đã phân nhánh câu chữ theo chế độ; `Metrics` chỉ nhận `auth`.

Assert mới trong `visit.mjs` khóa câu vô điều kiện này lại, nên nó khóa đúng hành vi hiện tại và khóa luôn cả cái cần đổi. Truyền `mode` xuống `Metrics` và chỉ hiện nhãn ở chế độ demo giữ được toàn bộ giá trị của thay đổi này mà không hẹn sẵn một câu nói sai. [confirmed cho mã; likely cho thời điểm phát sinh hậu quả]

### Khẳng định "người đã hẹn được gọi trước" có thể đúng rỗng

```js
const waiting = await page.getByTestId('waiting').getByTestId('queue-row').allInnerTexts();
assert.ok(waiting.findIndex((t) => t.includes('Trần Thị Bình')) < waiting.findIndex((t) => t.includes('Nguyễn Văn An')),
  'người đã hẹn được gọi trước dù đến sau');
```

`findIndex` trả `-1` khi không tìm thấy, nên nếu dòng "Trần Thị Bình" không có trong danh sách chờ — đúng kiểu hỏng mà nhịp này tồn tại để bắt — thì `-1 < 0` và khẳng định đỗ. [confirmed]

### Phụ thuộc chưa ghi của bước seed, và một sự cố không vào mục sự cố

Bài diễn tập luôn tạo phòng khám mới (`rmSync(TENANTS_FILE, { force: true })` rồi `pnpm --filter @phongmach/bff seed`). Tạo Project trong Medplum chỉ siêu quản trị làm được; `infra/medplum/admin-credentials.mjs` tìm tài khoản theo thứ tự `MEDPLUM_ADMIN_EMAIL`/`MEDPLUM_ADMIN_PASSWORD` trong môi trường, rồi tới `infra/medplum/.env` của stack phục vụ đúng cổng. Một stack dựng **trước** T-SEC0 có `.env` không chứa cặp khóa đó, nên bước seed đỏ — đúng điều đã xảy ra với lần chạy đầu của chính phiên này (ghi trong `verification.md` và mô tả PR).

Mục "Cài đặt" của checklist liệt kê Git Bash, Node, pnpm, Docker Desktop, `pnpm install`, Chromium của Playwright và `pnpm stack:up`, rồi đặt `pnpm demo:rehearsal` thành ô bắt buộc — không ô nào cho tài khoản siêu quản trị. Mục "Sự cố ĐÃ xảy ra" của `docs/kich-ban-trinh-dien.md` có Medplum down, 429 theo IP, cổng 5173 bận, Docker chưa mở, thanh trên kẹt "Mất mạng" — không có lỗi seed này. Kịch bản lại yêu cầu chạy bài diễn tập ngay trước giờ diễn. [confirmed]

### Mỗi lần chạy để lại hai Project kèm khóa máy khách

Thiết kế "cặp phòng khám mới mỗi lần chạy" đổi tính tách biệt bằng rác tích lũy: không chỗ nào xóa Project cũ hay thu hồi `clientId`/`secret` của chúng (`tenants.ts` cho thấy tệp phòng khám chứa đúng cặp khóa này). Mô tả PR và `docs/kich-ban-trinh-dien.md` đều ghi nhận việc tạo thêm hai Project mỗi lần chạy như một khoản đã biết; khối lượng thì đáng tính: checklist máy dự phòng có một ô chạy bài, kịch bản yêu cầu thêm một lần pre-show, bằng chứng nghiệm thu đòi hai lần xanh liên tiếp. Mỗi chu kỳ diễn tập là vài cặp Project mới trong Medplum dùng chung, mỗi cặp mang khóa còn hiệu lực, cộng với áp lực lên hạn mức 5 lần đăng nhập/phút/IP mà chính tài liệu này cảnh báo. [confirmed]

### Bí mật đi theo USB sang máy dự phòng

Mục "Dữ liệu demo" của checklist đề xuất: "Có thể chép `.demo-tenants.json` từ máy chính sang để dùng đúng cặp phòng khám cũ (tệp chứa bí mật, **không commit**, chép bằng USB)". Tệp đó là `clientId` + `secret` của từng phòng khám. Lời khuyên có cảnh báo "không commit" nhưng không có bước xóa khỏi USB sau khi chép, và không nói rằng phương án thay thế nằm ngay trong cùng ô — để `infra/dev-up.sh` nạp cặp phòng khám mới trên máy dự phòng — là phương án không mang khóa đi đâu cả. [likely]

### Trạng thái M0-6 tự mâu thuẫn trong cùng hai tệp PR đang sửa

Dòng bảng 5.9 của `docs/ke-hoach-trien-khai.md` chuyển sang "**Xong phần code; video dự phòng chưa có**"; đây cũng là chỗ giải xung đột rebase, và cách giải đúng (dòng T6 giữ bản của `main` đã xanh 100/100, dòng M0-6 lấy bản của nhánh). Nhưng trong cùng tệp đó: dòng 1106 vẫn viết "**M0-6:** treo lại theo quyết định chủ dự án; phần mã đã viết ở nhánh cục bộ chưa đẩy"; bảng tracker 11.3 ở dòng 1493 vẫn là `⏸` / "Chủ dự án bỏ treo"; đoạn prompt M0-6 ở dòng 1659–1668 vẫn chỉ vào nhánh cục bộ `feat/m0-6-demo-rehearsal` "chưa đẩy". Và `README.md` — tệp PR này sửa để thêm checklist máy dự phòng và lệnh `pnpm demo:rehearsal` — vẫn giữ dòng 66: "⏸ **M0-6** … Treo lại theo quyết định chủ dự án. Phần mã đã viết …".

Mô tả PR ghi một phần chuyện này là mục còn mở (đoạn trạng thái, bảng 11.3, `docs/prompts/README.md`), nên không chặn. Nhưng dòng 66 của README và dòng 1106 của kế hoạch nằm trong hai tệp đã mở ra sửa, và cả hai nói ngược với nội dung mới cách đó vài chục dòng. [confirmed]

### Phủ kiểm thử

Được phủ: hai dòng nhãn mới có assert trong `visit.mjs`, bài mà CI chạy (`ci.yml` gọi `e2e:visit`), kèm chứng minh đỏ khi gỡ từng nhãn — thay đổi duy nhất chạm giao diện có người gác. Bài diễn tập 25 bước cũng khẳng định lại hai nhãn này ở bước 22 và 23.

Không được phủ: bài diễn tập không có trong `ci.yml` (job e2e chạy `e2e`, `e2e:visit`, `e2e:offline`, `e2e:conflict`, `e2e:cycles`), nên 25 bước là cổng thủ công — hiểu được, vì nó cần tài khoản siêu quản trị, ~3 phút và hai Project mới mỗi lần, nhưng điều đó nên được ghi ra. Không được phủ nữa: bảng số liệu kỳ vọng của kịch bản, máy in thật, video dự phòng, chi phí hạ tầng và nhịp thư cam kết — bốn mục cuối tài liệu đã nói thẳng là việc của người. Hai mục của vòng review trước (bằng chứng đột biến riêng cho assert nhãn ở bước 22/23; bước tracker `🔍 Chờ duyệt` và sinh `.docx`) vẫn mở như mô tả PR đã ghi.

### Hai chi tiết nhỏ

Thông báo hết thời gian chờ của `ready()` nói sai: vòng lặp 120 nhịp, mỗi nhịp một `fetch` với `AbortSignal.timeout(2000)` cộng 500 ms ngủ, nên trần thật tới ~5 phút chứ không phải "sau 60 giây" như câu báo lỗi. [confirmed]

`timings` trong `e2e/demo-rehearsal.mjs` được đẩy dữ liệu ở mỗi bước rồi không ai đọc. [confirmed]

</details>

## File map

<details>
<summary>Files changed</summary>

- `infra/demo-rehearsal.mjs` — script bọc ngoài của `pnpm demo:rehearsal`: nạp phòng khám tạm, build, BFF 8114, `vite preview` 4173, chạy bài e2e, dọn tiến trình.
- `apps/clinic-web/e2e/demo-rehearsal.mjs` — bài e2e 25 bước đi hết 7 nhịp của kịch bản 5.3 trên Chromium thật.
- `apps/clinic-web/e2e/visit.mjs` — hai assert khóa nhãn M0-1 (bài CI chạy).
- `apps/clinic-web/src/components/Metrics.tsx` — dòng `metrics-demo-note`.
- `apps/clinic-web/src/components/Scope.tsx` — dòng M0-1 chưa đo vào khối "Chưa làm ở M0".
- `package.json`, `apps/clinic-web/package.json` — script `demo:rehearsal`, `e2e:demo`.
- `docs/kich-ban-trinh-dien.md` — kịch bản 10 phút theo phút, số liệu kỳ vọng, ngắt mạng an toàn, sự cố đã xảy ra, quy trình chuyển máy dự phòng.
- `docs/ke-hoach-trien-khai.md` — dòng T-TELE (5.7), dòng M0-6 (5.9, giải xung đột rebase), đoạn M0-6.
- `README.md` — mục "Danh sách kiểm tra máy dự phòng", dòng `pnpm demo:rehearsal`, ghi chú Giới hạn cho số "Thời gian khám".
- `.agents/tasks/phongmach-m0-6-demo-rehearsal-2026-10-16/{rebase,review,verification}.md`, `review.json` — ghi chú và bằng chứng của task.
- `.agents/tasks/phongmach-t-idp-design-2026-10-14/*`, `.agents/tasks/project-status-next-5-tasks.md` — ghi chú task không liên quan tới M0-6, mang kèm trong commit `f9f5cf4`.

Diff đầy đủ: `git -C .worktrees/m0-6-demo-rehearsal diff origin/main...feat/m0-6-demo-rehearsal` (head `f9f5cf4`).

</details>
