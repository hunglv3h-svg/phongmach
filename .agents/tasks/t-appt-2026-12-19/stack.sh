#!/usr/bin/env bash
# Medplum riêng cho T-APPT (19/12/2026): compose project phongmach-medplum-appt, cổng 9203, cấu hình ở infra/medplum/.stack-appt
# (.env và config/ bị .gitignore loại). Không đụng stack dùng chung 8103 hay stack của phiên khác.
#   stack.sh        dựng rồi chờ healthcheck    |    stack.sh down   tắt stack và xóa volume của project này (chỉ project này)
set -euo pipefail
cd "$(dirname "$0")/../../.."
ROOT="$(pwd -W 2>/dev/null || pwd)"
DIR="$ROOT/infra/medplum/.stack-appt"
export MEDPLUM_EGRESS_DIR="$ROOT/infra/medplum/egress"
compose() { docker compose -p phongmach-medplum-appt --project-directory "$DIR" -f "$ROOT/infra/medplum/docker-compose.yml" "$@"; }
if [ "${1:-}" = down ]; then compose down -v; rm -rf "$DIR"; exit; fi
[ -f "$DIR/.env" ] || MEDPLUM_PORT=9203 node infra/medplum/setup.mjs --dir "$DIR"
compose up -d --force-recreate --remove-orphans 2>&1 | tail -n 3   # lỗi (ví dụ cổng bận) thì dừng ở đây: không chờ nhầm stack khác
for i in $(seq 1 100); do
  [ "$(curl -s -m 4 -o /dev/null -w '%{http_code}' http://localhost:9203/healthcheck)" = 200 ] && { echo "HEALTH=200 sau $SECONDS s"; exit 0; }
  sleep 3
done
echo "không lên sau $SECONDS s"; exit 1
