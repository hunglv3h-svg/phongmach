# Gỡ từng chốt rồi chạy bài kiểm thử tương ứng: phải ĐỎ. Chạy: python .agents/tasks/sync-send-timeout-2026-12-19/mutate.py
import os, re, subprocess, sys
sys.stdout.reconfigure(encoding='utf-8')
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
S, O, B = 'apps/clinic-web/src/local/sync.ts', 'apps/clinic-web/src/local/ops.ts', 'services/bff/src/medplum.ts'
WEB, BFF = ('apps/clinic-web', 'src/local/sync.test.ts'), ('services/bff', 'test/unit/checkin-overlap.test.ts')
M = [
 ('M1 bỏ thời hạn', S, 'setTimeout(() => ctl.abort(), SEND_TIMEOUT_MS)', 'setTimeout(() => undefined, SEND_TIMEOUT_MS)', WEB),
 ('M2 quá hạn coi là lỗi mạng (status 0): ký lại ngoại tuyến, hai mã đơn', S, 'new ApiError(504, TIMEOUT', 'new ApiError(0, TIMEOUT', WEB),
 ('M3 lỗi hủy không đổi thành lỗi tạm: mục thành "cần xử lý"', S, 'ctl.signal.aborted ? ', 'false ? ', WEB),
 ('M4 quá hạn vẫn báo có mạng', S, ' && error.code !== TIMEOUT', '', WEB),
 ('M5 không truyền signal cho lời ký', O, 'p.body, signal)', 'p.body)', WEB),
 ('M6 không dọn hẹn giờ khi lời xong', S, 'this.clock.clearTimeout(timer);\n      }', '}', WEB),
 ('M7 cấp số gửi lại không nhìn lượt của chính nó trong ngày', B, 'if (overlap)', 'if (false && overlap)', BFF),
]
# Mỗi đột biến sửa một bản sao của thư mục src (src-mut-N, cạnh src để giữ đường dẫn tương đối), không đụng tệp thật; chạy song song 3 cái.
# Chỉ chạy các bài của SYNC-TIMEOUT: gỡ thời hạn thì lời treo giữ khóa, mọi bài sau trong tệp đỏ dây chuyền (5 giây mỗi bài).
import shutil
from concurrent.futures import ThreadPoolExecutor
def run(job):
    n, (name, f, a, b, (cwd, test)) = job
    mut = f'{cwd}/src-mut-{n}'; tdir = None
    s = open(f, encoding='utf8').read(); assert s.count(a) == 1, (name, s.count(a))
    shutil.copytree(f'{cwd}/src', mut)
    try:
        open(f.replace(f'{cwd}/src', mut), 'w', encoding='utf8').write(s.replace(a, b))
        if cwd.endswith('bff'):  # bài của BFF nằm ngoài src: chép vào bản sao và trỏ import về đó
            t = open(f'{cwd}/{test}', encoding='utf8').read().replace('../../src/', './')
            open(f'{mut}/overlap.test.ts', 'w', encoding='utf8').write(t); target = f'src-mut-{n}/overlap.test.ts'
        else:
            target = test.replace('src/', f'src-mut-{n}/')
        r = subprocess.run(f'npx vitest run {target} --maxWorkers=1 -t "treo|hết thời hạn|chồng lên"', cwd=cwd, shell=True, capture_output=True, text=True, encoding='utf8', errors='replace', timeout=90, env={**os.environ, 'NO_COLOR': '1'})
    finally:
        shutil.rmtree(mut)
    out = r.stdout + r.stderr
    t = re.search(r'Tests\s+(.*)', out)
    ok = (t and 'failed' in t[1]) if b != a else (r.returncode == 0)
    return ('ĐẠT ' if b == a else 'ĐỎ  ') * bool(ok) + ('SÓT ' if not ok else '') + name + ' | ' + (t[1] if t else out[-300:]) + ''.join('\n     × ' + l[:150] for l in re.findall(r'× (.*)', out))
M = [('Đối chứng web (không đổi)', S, 'ctl.signal.aborted ? ', 'ctl.signal.aborted ? ', WEB), ('Đối chứng BFF (không đổi)', B, 'if (overlap)', 'if (overlap)', BFF)] + M
with ThreadPoolExecutor(3) as ex:
    for line in ex.map(run, enumerate(M)): print(line, flush=True)
