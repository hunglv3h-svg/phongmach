# Đột biến cho phản hồi dựng sẵn của completeVisit (SYNC-PAR): sửa completedVisit, chạy bài tích hợp clinical.test.ts, phải ĐỎ.
# Chạy từ gốc worktree (cần Medplum 8103): PYTHONIOENCODING=utf-8 python .agents/tasks/sync-par-2026-12-16/mutate-bff.py
import io, subprocess, re, time
P = 'services/bff/src/medplum.ts'
MUT = [
    ('bỏ chẩn đoán khỏi phản hồi dựng sẵn', "    conditions: of<Condition>('Condition'),\n    impression:", "    conditions: [],\n    impression:"),
    ('bỏ việc gửi cổng (Task) khỏi phản hồi dựng sẵn', "    task: of<Task>('Task')[0],", "    task: undefined,"),
    ('dùng Encounter trước khi đóng', 'const visit = completedVisit(closed,', 'const visit = completedVisit(enc,'),
]
orig = io.open(P, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in orig else '\n'
try:
    for name, a, b in MUT:
        a2, b2 = a.replace('\n', nl), b.replace('\n', nl)
        assert orig.count(a2) == 1, name
        io.open(P, 'w', encoding='utf-8', newline='').write(orig.replace(a2, b2))
        r = subprocess.run('npx vitest run --config vitest.integration.config.ts test/integration/clinical.test.ts', shell=True, cwd='services/bff', capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=600)
        out = r.stdout + r.stderr
        tests = re.search(r'Tests\s+(.*)', out)
        failed = sorted(set(re.findall(r'FAIL\s+test/integration/clinical.test.ts > (.*)', out)))
        print(f"{'ĐỎ ' if r.returncode else 'XANH'} | {name} | {tests.group(1).strip() if tests else '?'}")
        for f in failed[:3]: print(f'      · {f}')
        time.sleep(20)  # Medplum giới hạn đăng nhập 5 lần/phút
finally:
    io.open(P, 'w', encoding='utf-8', newline='').write(orig)
