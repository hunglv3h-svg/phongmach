#!/usr/bin/env bash
# Chạy một lệnh với MEDPLUM_URL=http://localhost:8603 và tài khoản siêu quản trị của stack riêng (đọc từ .env, không in ra).
cd "$(dirname "$0")/../../.."
set -a; . infra/medplum/.stack-egr2/.env; set +a
export MEDPLUM_URL=http://localhost:8603
exec "$@"
