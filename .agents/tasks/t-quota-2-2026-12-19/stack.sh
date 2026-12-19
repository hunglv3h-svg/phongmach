#!/usr/bin/env bash
# Medplum riêng cho T-QUOTA-2 (19/12/2026): compose project phongmach-medplum-tquota2, cổng 8703. Chạy bằng Git Bash.
#   stack.sh        dựng (chạy lại được), chờ healthy      stack.sh down   tắt và xóa volume của riêng project này
set -euo pipefail
cd "$(dirname "$0")/../../.."
DIR="infra/medplum/.stack-tquota2"
MEDPLUM_EGRESS_DIR="$(pwd -W 2>/dev/null || pwd)/infra/medplum/egress"; export MEDPLUM_EGRESS_DIR
C=(docker compose -p phongmach-medplum-tquota2 --project-directory "$DIR" -f infra/medplum/docker-compose.yml)
if [ "${1:-}" = down ]; then "${C[@]}" down -v; rm -rf "$DIR"; exit; fi
[ -f "$DIR/.env" ] || MEDPLUM_PORT=8703 node infra/medplum/setup.mjs --dir "$DIR"
"${C[@]}" up -d
curl --silent --fail --retry 90 --retry-delay 3 --retry-connrefused --retry-all-errors http://localhost:8703/healthcheck
