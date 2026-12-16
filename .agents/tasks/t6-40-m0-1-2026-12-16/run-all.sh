#!/usr/bin/env bash
# Chạy toàn bộ phép đo T6-40 của ngày 16/12/2026 trên stack riêng 8403 (Git Bash, ở gốc worktree):
#   1. đối chứng + hai đột biến, mỗi cái 10 lượt (E2E_CYCLES=10) để thấy chốt 0 mất / 0 trùng đỏ đúng chỗ;
#   2. năm lần đo đủ 40 lượt, hạt giống ngẫu nhiên. Đầu ra từng lần: burst-*.txt; tóm tắt log BFF: *-bff-timing.txt.
set -u
D=.agents/tasks/t6-40-m0-1-2026-12-16
eval "$(powershell -NoProfile -File $D/stack.ps1 -Env | tr -d '\r')"
export CYCLES_BFF_PORT=8147 CYCLES_WEB_PORT=4197
LOG=services/bff/.data/e2e-cycles/bff.log
timing() { node .agents/tasks/t6-40-2026-12-16/bff-timing.mjs "$LOG" > "$D/$1-bff-timing.txt" 2>&1; }
for m in khong trung mat; do
  E2E_CYCLES=10 node $D/mutate.mjs $m > "$D/dot-bien-$m.txt" 2>&1; echo "dot-bien-$m EXIT=$?"; timing "dot-bien-$m"
done
for i in 1 2 3 4 5; do
  if [ "$i" = 1 ]; then unset CYCLES_SKIP_BUILD; else export CYCLES_SKIP_BUILD=1; fi
  node infra/e2e-cycles.mjs --burst > "$D/burst-$i.txt" 2>&1; echo "burst-$i EXIT=$?"; timing "burst-$i"
done
