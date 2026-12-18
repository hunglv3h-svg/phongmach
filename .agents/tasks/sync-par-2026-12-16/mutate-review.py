# Đột biến cho các bản sửa sau review PR #48: mỗi ca sửa mã về cách cũ, chạy bài liên quan, phải ĐỎ; sau đó khôi phục.
# Chạy: python .agents/tasks/sync-par-2026-12-16/mutate-review.py <gốc worktree>
import io, subprocess, sys
root=sys.argv[1]
cases=[
 ('apps/clinic-web/src/local/sync.ts', 'hẹn lượt kế theo giờ cuối lượt (bỏ lỡ mục thử lại hết hạn giữa lượt song song)',
  '.filter((t) => t > since)', '.filter((t) => t > this.clock.now())', None, None, 'apps/clinic-web', 'src/local/sync.test.ts -t "song song \\(concurrency mặc định\\)"'),
 ('packages/clinical/src/visit.ts', 'bỏ xếp chẩn đoán (thứ tự Condition của Medplum)',
  "    .sort((a, b) => rank(a.code) - rank(b.code) || (a.code < b.code ? -1 : a.code > b.code ? 1 : 0));", "    ;", None, None, 'packages/clinical', 'test/clinical.test.ts'),
 ('packages/clinical/src/visit.ts', 'chỉ xếp theo mã, bỏ thứ tự bác sĩ nhập (review lần 2: tờ in sau khi ký khác in lại)',
  "rank(a.code) - rank(b.code) || ", "", None, None, 'packages/clinical', 'test/clinical.test.ts'),
 ('services/bff/src/medplum.ts', 'in lại đơn đọc chẩn đoán theo thứ tự Medplum trả',
  "    const diagnoses = diagnosisViews(conditions, requests);", "    const diagnoses = diagnosisViews(conditions, []).sort(() => 0) && conditions.map((c) => ({ code: c.code!.coding![0]!.code!, name: '' }));", None, None, 'services/bff', 'test/unit/complete-response.test.ts'),

 ('services/bff/src/medplum.ts', 'tìm TRƯỚC lời ghi đầu như 722a837 (review lần 4: bỏ sót bản ghi của lần ký trước ghi chồng)',
  "    const records = await this.writeAll(plan.records);", "    const found0 = this.medplum.search('Encounter', visitQuery({ _id: enc.id! })).then((b) => b, () => undefined);\n    const records = await this.writeAll(plan.records);",
  "    const bundle = await found;", "    void found;\n    const bundle = await found0;", 'services/bff', 'test/unit/complete-response.test.ts'),
 ('services/bff/src/medplum.ts', 'bỏ kiểm bản ghi khác gắn lượt khám (review lần 3: phản hồi thiếu R50.9)',
  "linked.every((r) => ours.has(key(r)))", "true", None, None, 'services/bff', 'test/unit/complete-response.test.ts'),
 ('services/bff/src/medplum.ts', 'chỉ dựng khi không có bản ghi đi kèm nào (review lần 4: lần tìm thấy chính bản vừa ghi thì mất đường nhanh)',
  "linked.every((r) => ours.has(key(r)))", "linked.length === 0", None, None, 'services/bff', 'test/unit/complete-response.test.ts'),
 ('services/bff/src/medplum.ts', 'lần tìm lỗi thì coi như không có bản ghi khác',
  "      () => undefined\n    );\n    let closed", "      () => ({ resourceType: 'Bundle', type: 'searchset' }) as Bundle\n    );\n    let closed", None, None, 'services/bff', 'test/unit/complete-response.test.ts'),
]
for path,name,o1,n1,o2,n2,cwd,test in cases:
    p=f'{root}/{path}'; orig=io.open(p,encoding='utf-8',newline='').read(); s=orig
    assert s.count(o1)==1,(name,o1); s=s.replace(o1,n1)
    if o2: assert s.count(o2)==1,(name,o2); s=s.replace(o2,n2)
    io.open(p,'w',encoding='utf-8',newline='').write(s)
    try:
        r=subprocess.run(f'npx vitest run {test}',shell=True,cwd=f'{root}/{cwd}',capture_output=True,text=True,encoding='utf-8',errors='replace')
        out=r.stdout+r.stderr
        tl=[l.strip() for l in out.splitlines() if 'Tests ' in l or 'Errors ' in l or 'Unhandled' in l][:3]
        print(('ĐỎ ' if r.returncode else 'XANH'), '|', name, '|', ' ; '.join(tl))
    finally:
        io.open(p,'w',encoding='utf-8',newline='').write(orig)
