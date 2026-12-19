"""Đột biến T-APPT: gỡ từng chốt, chạy bài tương ứng, phải ĐỎ. Khôi phục bằng bản sao trong bộ nhớ.
python mutate.py unit|int    (int cần Medplum riêng 9203: int.sh). Đếm số bài thật sự chạy để không nhận nhầm "đỏ" do bài không khởi động."""
import pathlib, re, shutil, subprocess, sys

sys.stdout.reconfigure(encoding="utf-8")
sys.stderr.reconfigure(encoding="utf-8")
ROOT = pathlib.Path(__file__).resolve().parents[3]
ROUTE, STORE, MODEL = "services/bff/src/routes/appointments.ts", "services/bff/src/medplum.ts", "packages/clinical/src/appointment.ts"
LIST_AUDIT = "    await ctx.record(req, 'appointment-read', { queryKind: 'day', resultCount: items.length, resourceIds: items.map((i) => i.patientId) });\n"
PATIENT_AUDIT = "    await ctx.record(req, 'appointment-read', { queryKind: 'patient', resultCount: result.upcoming.length, resourceIds: [id] });\n"
UNIT = [
    ("U1 danh sách theo ngày trả dữ liệu mà không chờ nhật ký", ROUTE, LIST_AUDIT, LIST_AUDIT.replace("await ctx", "void ctx").replace(");\n", ").catch(() => undefined);\n")),
    ("U2 lịch của bệnh nhân trả dữ liệu mà không chờ nhật ký", ROUTE, PATIENT_AUDIT, PATIENT_AUDIT.replace("await ctx", "void ctx").replace(");\n", ").catch(() => undefined);\n")),
    ("U3 nhật ký lộ tên bệnh nhân", ROUTE, "items.map((i) => i.patientId)", "items.map((i) => i.patientName)"),
    ("U4 nuốt mọi lỗi đọc lịch hẹn lúc cấp số, không chỉ 403", STORE, "if (isForbidden(err)) return undefined;", "return undefined;"),
    ("U5 403 cũng chặn cấp số", STORE, "if (isForbidden(err)) return undefined;", ""),
    ("U6 'hôm nay' theo UTC thay vì giờ Việt Nam", ROUTE, "const today = vnDay(ctx.now());", "const today = ctx.now().toISOString().slice(0, 10);"),
]
INT = [
    ("I1 tạo lịch không điều kiện (trùng khi gửi lại)", STORE, "this.medplum.createResourceIfNoneExist(buildAppointment(input), query)", "this.medplum.createResource(buildAppointment(input))"),
    ("I2 cách ly: kho luôn là phòng khám A", STORE, "await this.client(slug), this.policy", "await this.client('a'), this.policy"),
    ("I3 bỏ If-Match khi sửa lịch", STORE, "changeAppointment(current, change), ifMatch(current))", "changeAppointment(current, change))"),
    ("I4 lịch đã dùng vẫn ưu tiên lượt sau", STORE, "found.find((a) => !appointmentVisit(a.id!, visits))?.id", "(visits, found[0]?.id)"),
    ("I5 lịch đã tới vẫn đổi/hủy được", STORE, "    if (appointmentVisit(id, await this.visitsUsing([id]))) return 'closed';\n", ""),
    ("I6 giờ hẹn lưu theo UTC", MODEL, "`${day}T${time}:00+07:00`", "`${day}T${time}:00Z`"),
    ("I7 khoảng ngày khi đọc lịch theo UTC", STORE, "const { start, end } = vnDayRange(day);\n    return new URLSearchParams", "const start = `${day}T00:00:00Z`, end = `${day}T23:59:59Z`;\n    return new URLSearchParams"),
    ("I8 ưu tiên theo ngày đồng bộ, không theo ngày đến", STORE, "this.unusedAppointment(input.patientId, day)", "this.unusedAppointment(input.patientId, vnDay(now))"),
    ("I9 lượt khám không ghi lịch đã dùng", "packages/clinical/src/queue.ts", "Appointment/${input.appointmentId}", "Appointment/00000000-0000-4000-8000-000000000000"),
]


def vitest(args):
    if subprocess.run([sys.executable, "-I", str(ROOT / ".agents/tasks/t-appt-2026-12-19/mem.py"), "2.5", "0"], capture_output=True).returncode:
        sys.exit("bộ nhớ máy dưới 2,5 GB: dừng, không chạy tiếp (WSL của Docker đã sập một lần vì thiếu bộ nhớ)")
    cmd = [shutil.which("bash"), ".agents/tasks/t-appt-2026-12-19/int.sh", "test/integration/appointment"] if args == "int" else ["node", "node_modules/vitest/vitest.mjs", "run", "--maxWorkers=1", "test/unit/appointment.test.ts"]
    r = subprocess.run(cmd, cwd=ROOT if args == "int" else ROOT / "services/bff", capture_output=True, text=True, encoding="utf-8", errors="replace")
    out = re.sub(r"\x1b\[[0-9;]*m", "", r.stdout + r.stderr)
    tests = re.search(r"^\s*Tests\s+(.*)$", out, re.M)
    names = sorted({m.strip()[:110] for m in re.findall(r"^\s*(?:FAIL|×)\s+(.*)$", out, re.M)})
    return r.returncode, tests.group(1) if tests else "KHÔNG CHẠY ĐƯỢC BÀI NÀO", names


kind = sys.argv[1]
code, summary, _ = vitest(kind)
print(f"gốc: exit {code} | {summary}", flush=True)
if code:
    sys.exit("gốc chưa xanh, dừng")
bad = 0
for name, file, old, new in UNIT if kind == "unit" else INT:
    path = ROOT / file
    original = path.read_bytes()
    eol = b"\r\n" if b"\r\n" in original else b"\n"
    src = original.replace(b"\r\n", b"\n").decode("utf-8")
    if src.count(old) != 1:
        print(f"HỎNG {name}: tìm thấy {src.count(old)} chỗ", flush=True)
        bad += 1
        continue
    try:
        path.write_bytes(src.replace(old, new).encode("utf-8").replace(b"\n", eol))
        code, summary, names = vitest(kind)
    finally:
        path.write_bytes(original)
    red = code != 0 and "failed" in summary
    bad += not red
    print(f"{'ĐỎ  ' if red else 'SỐNG'} {name} | {summary} | {names[0] if names else ''}", flush=True)
code, summary, _ = vitest(kind)
print(f"khôi phục: exit {code} | {summary}")
sys.exit(1 if bad or code else 0)
