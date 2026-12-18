# Đột biến cho bộ lập lịch gửi song song (SYNC-PAR): mỗi đột biến sửa một chốt trong sync.ts, chạy sync.test.ts, phải ĐỎ; rồi trả lại tệp.
# Chạy từ gốc worktree: PYTHONIOENCODING=utf-8 python .agents/tasks/sync-par-2026-12-16/mutate.py
import io, subprocess, re
P = 'apps/clinic-web/src/local/sync.ts'
MUT = [
    ('bỏ tried.add (lời đang bay bị lấy lại → gửi trùng)', '        tried.add(op.id);\n', '\n'),
    ('bỏ chặn cấp số tuần tự', "const turn = op.meta.kind !== 'checkin' || checkinTurn;", 'const turn = true;'),
    ('vẫn mở lời mới sau khi mất mạng', 'while (!stop && inFlight.size < this.concurrency)', 'while (inFlight.size < this.concurrency)'),
    ('bỏ kiểm depState (thứ tự trong chuỗi)', "if (depState(op, byId).kind !== 'ready') continue;", ''),
    ('không chờ lời đang bay (nhả khóa sớm)', 'while (inFlight.size) {', 'while (false && inFlight.size) {'),
    ('bỏ giới hạn số lời cùng lúc', 'inFlight.size < this.concurrency', 'inFlight.size < 99'),
    ('cấp số không gửi được vẫn chặn cấp số sau (review #48)', 'return waiting || resolveIds(op, ids) !== undefined;', 'return true;'),
]
orig = io.open(P, encoding='utf-8', newline='').read()
nl = '\r\n' if '\r\n' in orig else '\n'
try:
    for name, a, b in MUT:
        a2, b2 = a.replace('\n', nl), b.replace('\n', nl)
        assert orig.count(a2) == 1, name
        io.open(P, 'w', encoding='utf-8', newline='').write(orig.replace(a2, b2))
        r = subprocess.run('npx vitest run src/local/sync.test.ts', shell=True, cwd='apps/clinic-web', capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=600)
        out = r.stdout + r.stderr
        tests = re.search(r'Tests\s+(.*)', out)
        failed = sorted(set(re.findall(r'FAIL\s+src/local/sync.test.ts > (.*)', out)))
        print(f"{'ĐỎ ' if r.returncode else 'XANH'} | {name} | {tests.group(1).strip() if tests else '?'}")
        for f in failed[:4]: print(f'      · {f}')
finally:
    io.open(P, 'w', encoding='utf-8', newline='').write(orig)
