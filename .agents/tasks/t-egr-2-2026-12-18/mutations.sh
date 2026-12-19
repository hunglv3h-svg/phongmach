#!/usr/bin/env bash
# Đột biến T-EGR-2 trên stack riêng 8603: dựng lại stack với một bản compose / egress bị gỡ chặn, chạy check-egress.mjs
# (và hibp-probe.ts khi đụng tới đường HIBP), ghi đầu ra; cuối cùng dựng lại bản đúng. Bản đột biến nằm trong $MUT (ngoài kho).
cd "$(dirname "$0")/../../.."
T=.agents/tasks/t-egr-2-2026-12-18
MUT=${MUT:?đặt MUT là thư mục nháp}
mkdir -p "$MUT"
up() { powershell -NoProfile -ExecutionPolicy Bypass -File $T/stack.ps1 "$@" | tail -1; }
run() {
  echo "### $1"
  up -Compose "$2" -EgressDir "$3"
  node infra/medplum/check-egress.mjs phongmach-medplum-egr2; echo "CHECK_EXIT=$?"
  if [ -n "$4" ]; then bash $T/run.sh pnpm --filter @phongmach/bff exec tsx ../../$T/hibp-probe.ts 2>&1 | grep -E "PASS|FAIL|HTTP"; echo "PROBE_EXIT=${PIPESTATUS[0]}"; fi
  echo
}
SRC=infra/medplum/docker-compose.yml; EG=$(pwd -W)/infra/medplum/egress
# 1. Gỡ internal: true (mạng mặc định ra được Internet).
sed 's/^    internal: true$/    internal: false/' $SRC > "$MUT/no-internal.yml"; grep -q 'internal: false' "$MUT/no-internal.yml"
cp -r infra/medplum/egress "$MUT/allow-all"; sed -i 's/^http_access deny all$/http_access allow all/' "$MUT/allow-all/squid.conf"
# 3. Bỏ NODE_USE_ENV_PROXY (Medplum không đi qua proxy).
grep -v "NODE_USE_ENV_PROXY" $SRC > "$MUT/no-env-proxy.yml"
# 4. Allowlist thiếu HIBP.
mkdir -p "$MUT/no-hibp"; cp infra/medplum/egress/squid.conf "$MUT/no-hibp/"; grep -v pwnedpasswords infra/medplum/egress/allowlist.txt > "$MUT/no-hibp/allowlist.txt"
MW=$(cd "$MUT" && pwd -W); SW=$(pwd -W)/$SRC
run "Đột biến 1: mạng mặc định không còn internal" "$MW/no-internal.yml" "$EG"
run "Đột biến 2: squid http_access allow all" "$SW" "$MW/allow-all"
run "Đột biến 3: bỏ NODE_USE_ENV_PROXY" "$MW/no-env-proxy.yml" "$EG" probe
run "Đột biến 4: allowlist không có api.pwnedpasswords.com" "$SW" "$MW/no-hibp" probe
run "Bản đúng (khôi phục)" "$SW" "$EG" probe
