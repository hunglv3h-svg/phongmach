"""Chờ đến khi Windows còn đủ bộ nhớ cam kết rồi mới chạy việc nặng: python mem.py <GB cần> <số phút chờ tối đa>."""
import ctypes, sys, time

sys.stdout.reconfigure(encoding="utf-8")


class Mem(ctypes.Structure):
    _fields_ = [("length", ctypes.c_ulong), ("load", ctypes.c_ulong)] + [(n, ctypes.c_ulonglong) for n in ("tp", "ap", "tc", "ac", "tv", "av", "ext")]


def free_gb():
    m = Mem()
    m.length = ctypes.sizeof(m)
    ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(m))
    return m.ap / 2**30, m.ac / 2**30


need, deadline = float(sys.argv[1]), time.time() + 60 * float(sys.argv[2])
while True:
    ram, commit = free_gb()
    if commit >= need or time.time() > deadline:
        print(f"RAM trống {ram:.1f} GB, commit trống {commit:.1f} GB, cần {need} GB: {'ĐỦ' if commit >= need else 'KHÔNG ĐỦ'}")
        sys.exit(0 if commit >= need else 1)
    time.sleep(10)
