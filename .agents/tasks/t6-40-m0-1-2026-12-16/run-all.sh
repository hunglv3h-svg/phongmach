#!/usr/bin/env bash
# Chạy toàn bộ phép đo T6-40 của ngày 16/12/2026 trên stack riêng 8403 (Git Bash, ở gốc worktree; dựng stack trước bằng stack.ps1):
#   1. đối chứng + hai đột biến, mỗi cái 10 lượt (E2E_CYCLES=10): mutate.mjs thoát 0 khi kết quả đúng như kỳ vọng;
#   2. năm lần đo đủ 40 lượt, hạt giống ngẫu nhiên. Đầu ra từng lần: burst-*.txt; tóm tắt log BFF: *-bff-timing.txt.
set -u
D=.agents/tasks/t6-40-m0-1-2026-12-16
ENV_FILE=infra/medplum/.stack-t640/.env
# Đọc thông tin đăng nhập từ .env của stack riêng (giá trị base64url), không in ra. Thiếu thì dừng: không lặng lẽ đo trên 8103.
[ -f "$ENV_FILE" ] || { echo "✗ Không thấy $ENV_FILE: dựng stack riêng bằng $D/stack.ps1 trước."; exit 1; }
set -a; . "$ENV_FILE"; set +a
export MEDPLUM_URL=http://localhost:8403
[ -n "${MEDPLUM_ADMIN_EMAIL:-}" ] && [ -n "${MEDPLUM_ADMIN_PASSWORD:-}" ] || { echo "✗ $ENV_FILE thiếu MEDPLUM_ADMIN_EMAIL/MEDPLUM_ADMIN_PASSWORD."; exit 1; }
curl -sf -m 5 "$MEDPLUM_URL/healthcheck" > /dev/null || { echo "✗ Stack riêng $MEDPLUM_URL không trả lời: chạy $D/stack.ps1."; exit 1; }
export CYCLES_BFF_PORT=8147 CYCLES_WEB_PORT=4197 NO_COLOR=1 FORCE_COLOR=0
LOG=services/bff/.data/e2e-cycles/bff.log
timing() { node .agents/tasks/t6-40-2026-12-16/bff-timing.mjs "$LOG" > "$D/$1-bff-timing.txt" 2>&1; }
nocolor() { sed 's/\x1b\[[0-9;]*[A-Za-z]//g'; }
for m in khong trung mat; do
  E2E_CYCLES=10 node $D/mutate.mjs $m > "$D/dot-bien-$m.txt" 2>&1; echo "dot-bien-$m EXIT=$? (0 = đúng như kỳ vọng)"; timing "dot-bien-$m"
done
for i in 1 2 3 4 5; do
  # Lần 1 build lại (lần đột biến cuối để lại bản build có đột biến); các lần sau dùng bản build đó.
  if [ "$i" = 1 ]; then unset CYCLES_SKIP_BUILD; else export CYCLES_SKIP_BUILD=1; fi
  node infra/e2e-cycles.mjs --burst 2>&1 | nocolor > "$D/burst-$i.txt"; echo "burst-$i EXIT=${PIPESTATUS[0]}"; timing "burst-$i"
done
