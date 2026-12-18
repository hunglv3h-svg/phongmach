#!/usr/bin/env bash
# Chạy e2e:cycles trên Medplum riêng 8503 (stack.ps1). Đọc tài khoản siêu quản trị từ .env, không in ra.
cd "$(dirname "$0")/../../.."
set -a; . infra/medplum/.stack-qrow/.env; set +a
export MEDPLUM_URL=http://localhost:8503
D=.agents/tasks/q-row-2026-12-17
for i in 1 2 3; do pnpm e2e:cycles > $D/cycles-random-$i.txt 2>&1; echo "random $i exit=$?"; sleep 20; done
for i in 1 2 3; do E2E_SEED=1256812025 pnpm e2e:cycles > $D/cycles-seed1256812025-$i.txt 2>&1; echo "seed $i exit=$?"; sleep 20; done
