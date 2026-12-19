#!/usr/bin/env bash
# Đột biến T-QUOTA-2: sửa medplum-admin.ts, chạy quota.test.ts trên stack 8703, khôi phục tệp.
cd "$(dirname "$0")/../../.."
F=services/bff/scripts/medplum-admin.ts; T=.agents/tasks/t-quota-2-2026-12-19
cp "$F" "$F.goc"; trap 'mv -f "$F.goc" "$F"' EXIT
run() { # tên, biểu thức sed
  cp "$F.goc" "$F"; sed -i -E "$2" "$F"
  cmp -s "$F" "$F.goc" && { echo "## $1: SED KHÔNG KHỚP"; return; }
  echo "## $1"
  bash $T/run.sh pnpm --filter @phongmach/bff exec vitest run --config vitest.integration.config.ts test/integration/quota.test.ts 2>&1 | grep -E "^ *(×|✗|FAIL|Tests)|AssertionError" | sort -u
}
run "M1 không gắn UserConfiguration (tài khoản nhập liệu chỉ có hạn mức của project)" 's/\{ \.\.\.membership, accessPolicy, userConfiguration \}/{ ...membership, accessPolicy }/'
run "M2 không cộng phần nhập liệu vào trần tổng" 's/valueInteger: userQuota \+ importQuota/valueInteger: userQuota/'
run "M3 chạy lại tenant create làm mất phần nhập liệu của trần tổng" 's/quotaSettings\(quota, importConfigQuota\(.*\)\)\);/quotaSettings(quota, 0));/'
run "M4 tài khoản nhập liệu không có AccessPolicy" 's/name: IMPORT_ACCOUNT_NAME, accessPolicy \}/name: IMPORT_ACCOUNT_NAME }/; s/\{ \.\.\.membership, accessPolicy, userConfiguration \}/{ ...membership, userConfiguration }/'
cp "$F.goc" "$F"
echo "## Bản đúng"; bash $T/run.sh pnpm --filter @phongmach/bff exec vitest run --config vitest.integration.config.ts test/integration/quota.test.ts 2>&1 | grep -E "Tests"
