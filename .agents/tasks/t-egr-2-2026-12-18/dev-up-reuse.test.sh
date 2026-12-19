#!/usr/bin/env bash
# Review #54, lỗi 3: dev-up.sh không được `docker compose up` khi Medplum đang healthy, kể cả khi thư mục có infra/medplum/.env
# (checkout gốc của stack dùng chung). Chép dev-up.sh (hoặc tệp ở $1) vào thư mục tạm có .env và node_modules, chạy với docker/curl/node
# giả: curl trả 200, docker ghi lại lệnh, node thoát 1 để script dừng ở bước 3b. Đạt khi không có lệnh `docker compose` nào.
set -u
SRC="${1:-$(dirname "$0")/../../../infra/dev-up.sh}"
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/root/infra/medplum" "$TMP/root/node_modules" "$TMP/bin" "$TMP/logs"
cp "$SRC" "$TMP/root/infra/dev-up.sh"
echo "POSTGRES_PASSWORD=x" > "$TMP/root/infra/medplum/.env"
printf '#!/bin/sh\necho "$*" >> "%s/docker.log"\nexit 0\n' "$TMP" > "$TMP/bin/docker"
printf '#!/bin/sh\nprintf 200\n' > "$TMP/bin/curl"
printf '#!/bin/sh\nexit 1\n' > "$TMP/bin/node"
chmod +x "$TMP/bin/"*
PATH="$TMP/bin:$PATH" DEV_LOG_DIR="$TMP/logs" bash "$TMP/root/infra/dev-up.sh" >"$TMP/out.txt" 2>&1
grep -E "▶|✗" "$TMP/out.txt" | head -5
echo "docker đã gọi: $(tr '\n' ';' < "$TMP/docker.log" 2>/dev/null)"
if grep -q compose "$TMP/docker.log" 2>/dev/null; then echo "FAIL  dev-up chạy docker compose trên stack đang healthy"; exit 1; fi
echo "PASS  dev-up dùng lại stack đang healthy, không docker compose"
