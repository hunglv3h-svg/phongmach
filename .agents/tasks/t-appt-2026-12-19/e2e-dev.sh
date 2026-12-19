#!/usr/bin/env bash
# BFF 9230 (AUTH_MODE=demo, thử lại hộp thư đi nhanh như CI) + Vite dev 5890 trỏ Medplum riêng 9203 (stack.sh, đã seed), rồi chạy lệnh
# truyền vào với E2E_URL. Chỉ dừng hai tiến trình do chính script chạy.   Ví dụ: e2e-dev.sh run pnpm e2e
cd "$(dirname "$0")/../../.."
TAG="$1"; shift; LOGS=.agents/tasks/t-appt-2026-12-19
netstat -ano | grep -E ":(9230|5890) .*LISTEN" && { echo "cổng bận"; exit 1; }
export MEDPLUM_URL=http://localhost:9203 AUTH_MODE=demo DEMO_AUTH=1 OUTBOX_BASE_MS=500 OUTBOX_CAP_MS=2000 BFF_URL=http://127.0.0.1:9230
mkdir -p services/bff/.data
AUDIT_FILE="$(pwd -W)/services/bff/.data/audit-e2e-$(date +%s).ndjson" PORT=9230 pnpm --filter @phongmach/bff start > "$LOGS/bff-$TAG.log" 2>&1 & 
pnpm --filter @phongmach/clinic-web dev --host 127.0.0.1 --port 5890 --strictPort > "$LOGS/web-$TAG.log" 2>&1 &
stop() { for port in 9230 5890; do pid=$(netstat -ano | grep -E "127.0.0.1:$port .*LISTEN|0.0.0.0:$port .*LISTEN" | awk '{print $NF}' | head -1); [ -n "$pid" ] && taskkill //T //F //PID "$pid" >/dev/null 2>&1; done; }
trap stop EXIT
for i in $(seq 1 90); do curl -sf -m 3 -o /dev/null http://127.0.0.1:9230/api/health && curl -sf -m 3 -o /dev/null http://127.0.0.1:5890/ && break; sleep 1; done
export E2E_URL=http://127.0.0.1:5890
{ echo "# HEAD=$(git rev-parse HEAD) E2E_URL=$E2E_URL MEDPLUM_URL=$MEDPLUM_URL START=$(date -Is) CMD=$*"; "$@"; code=$?; echo "# EXIT=$code END=$(date -Is)"; } > "$LOGS/e2e-$TAG.txt" 2>&1
echo "$TAG EXIT=$code"; exit $code
