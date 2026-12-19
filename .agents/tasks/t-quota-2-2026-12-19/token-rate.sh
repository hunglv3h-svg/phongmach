#!/usr/bin/env bash
# Chạy measure-token-rate.ts trong container của chính stack 8703 (máy dev hết bộ nhớ cam kết, node trên Windows chết vì OOM).
# esbuild gói script + mã BFF thành một tệp; container vào mạng của stack và gọi Medplum qua medplum-ingress như BFF trên máy chủ.
set -euo pipefail
cd "$(dirname "$0")/../../.."
OUT=infra/medplum/.stack-tquota2/config/measure.mjs   # thư mục bị .gitignore
(cd services/bff && node ../../node_modules/.pnpm/node_modules/esbuild/bin/esbuild scripts/measure-token-rate.ts --bundle --platform=node --format=esm --target=node22 --outfile="../../$OUT" \
  --banner:js="import{createRequire}from'node:module';const require=createRequire(import.meta.url);" --log-level=error)
set -a; . infra/medplum/.stack-tquota2/.env; set +a
MSYS_NO_PATHCONV=1 docker run --rm --name phongmach-tquota2-measure --network phongmach-medplum-tquota2_default -m 512m \
  -v "$(pwd -W)/$OUT:/m/measure.mjs:ro" -e MEDPLUM_URL=http://medplum-ingress:8103 -e MEDPLUM_ADMIN_EMAIL -e MEDPLUM_ADMIN_PASSWORD \
  --entrypoint node medplum/medplum-server:5.2.0 /m/measure.mjs "$@"
