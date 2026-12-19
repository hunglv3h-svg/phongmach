#!/usr/bin/env bash
# Windows hết bộ nhớ cam kết (19/12/2026) nhưng WSL còn trống 14 GB: chạy kiểm thử trong container Linux riêng phongmach-appt-box.
#   box.sh up          tạo container, cài phụ thuộc + Chromium
#   box.sh sync        chép cây làm việc (tệp git theo dõi) vào container
#   box.sh run <lệnh>  chạy trong container, MEDPLUM_URL=http://localhost:9203 (chuyển tiếp tới stack riêng của T-APPT)
#   box.sh down        xóa container này
set -euo pipefail
export MSYS_NO_PATHCONV=1
cd "$(dirname "$0")/../../.."
BOX=phongmach-appt-box
sync() { git ls-files -z --cached --others --exclude-standard | tar --null -T - -cf - | docker exec -i $BOX tar -xf - -C /w; docker exec $BOX sh -c "find /w/.agents /w/infra -name '*.sh' -exec sed -i 's/\r$//' {} +"; }
case "$1" in
  up)
    docker run -d --name $BOX -m 7g --cpus 4 --env-file infra/medplum/.stack-appt/.env -e MEDPLUM_URL=http://localhost:9203 -e CI=1 -e CHROMIUM_PATH=/usr/bin/chromium -w /w node:22-bookworm \
      node -e "require('net').createServer(c=>{const s=require('net').connect(9203,'host.docker.internal');c.pipe(s).pipe(c);c.on('error',()=>s.destroy());s.on('error',()=>c.destroy())}).listen(9203,'127.0.0.1')" >/dev/null
    sync
    docker exec $BOX sh -c 'corepack enable && COREPACK_ENABLE_DOWNLOAD_PROMPT=0 pnpm install --frozen-lockfile' > /dev/null &
    docker exec $BOX sh -c 'apt-get update -qq && apt-get install -y -qq chromium fonts-noto-core' > /dev/null 2>&1 &
    wait -n; wait; docker exec $BOX sh -c 'chromium --version; test -d node_modules && echo phụ thuộc đã cài' ;;
  sync) sync ;;
  run) shift; exec docker exec $BOX "$@" ;;
  down) docker rm -f $BOX ;;
esac
