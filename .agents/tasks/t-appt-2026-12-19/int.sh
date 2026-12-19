#!/usr/bin/env bash
# Tích hợp trên Medplum riêng 9203, gọi thẳng vitest, một luồng để đỡ RAM: int.sh <bộ lọc tệp...>
set -a; . "$(dirname "$0")/../../../infra/medplum/.stack-appt/.env"; set +a
export MEDPLUM_URL=http://localhost:9203
cd "$(dirname "$0")/../../../services/bff" && exec node node_modules/vitest/vitest.mjs run --config vitest.integration.config.ts --silent=false --maxWorkers=1 "$@"
