# OFF-8-R3 verify setup (PR #34)

- Verify worktree: .worktrees/off8-r3-verify, detached HEAD 9a3bb3ffcd6d8fec6ff41d4020fb5eaf79eb8906 (= origin/fix/off-8-r3, matches expected)
- Control worktree: .worktrees/off8-r3-control, detached HEAD bac09f99666cdcf7671a995b29de2ec4d22ea1a3 (= origin/main)
- pnpm install --frozen-lockfile: OK in both (pnpm 12.8.1)

## git log --oneline origin/main..HEAD
```
9a3bb3f Merge origin/main (#35, #36, #37) vao fix/off-8-r3
d8e3b3c Merge branch 'main' of https://github.com/hunglv3h-svg/phongmach into fix/off-8-r3
b518138 Merge branch 'main' of https://github.com/hunglv3h-svg/phongmach into fix/off-8-r3
ae661cd docs(OFF-8-R3): rui ro con lai 3 da do va da sua (PR #34, cho duyet); bang 11.3; trang thai chuc nang; docx
2801c01 test(OFF-8-R3): bang chung lenh xanh (cycles, tich hop BFF, e2e:conflict ban build)
d713eee fix(OFF-8-R3): dong kho sau luot dong bo dang chay, 401 dung luc ky van in tu may
2682c31 test(OFF-8-R3): tai hien 401 dung luc ky dong kho truoc khi chuyen xong (do truoc khi sua)
```

## Chosen ports
| Component | Port | Note |
|---|---|---|
| Medplum (compose project phongmach-medplum-e2es1, host port) | 8303 | free; project has no running containers, only volumes phongmach-medplum-e2es1_{medplum-data,postgres-data} from our earlier run; postgres/redis internal only |
| BFF | 8130 | free |
| Web (Vite, --strictPort) | 5390 | free |

Not used (other sessions): phongmach-medplum 8103; ttchgis-demo 5000, 5173-5177, 5432, 6379, 8080, 8090, 8093-8095, 8888, 9000-9001, 11434; ttchgis-bn-anh 5100, 5273, 5275, 5276, 5532, 6479, 8180, 8190, 8988, 9100-9101.
Get-NetTCPConnection check: none of 8303/8130/5390 listening.

## docker ps snapshot
```
ttchgis-demo-web-1	0.0.0.0:5173->5173/tcp, [::]:5173->5173/tcp
ttchgis-demo-api-1	0.0.0.0:8080->8080/tcp, [::]:8080->8080/tcp
phongmach-medplum-medplum-server-1	0.0.0.0:8103->8103/tcp, [::]:8103->8103/tcp
ttchgis-bn-anh-web-1	0.0.0.0:5273->5173/tcp, [::]:5273->5173/tcp
ttchgis-bn-anh-web-tiepnhan-1	0.0.0.0:5275->5175/tcp, [::]:5275->5175/tcp
ttchgis-bn-anh-web-dashboard-1	0.0.0.0:5276->5176/tcp, [::]:5276->5176/tcp
ttchgis-bn-anh-sim-crowd-1	
ttchgis-bn-anh-sim-1	
ttchgis-bn-anh-weather-ingest-1	
ttchgis-bn-anh-osrm-1	127.0.0.1:5100->5000/tcp
ttchgis-bn-anh-camsim-1	
ttchgis-bn-anh-api-1	0.0.0.0:8180->8080/tcp, [::]:8180->8080/tcp
ttchgis-bn-anh-tiles-1	0.0.0.0:8190->80/tcp, [::]:8190->80/tcp
ttchgis-bn-anh-redis-1	127.0.0.1:6479->6379/tcp
ttchgis-bn-anh-clamav-1	3310/tcp, 7357/tcp
ttchgis-bn-anh-mediamtx-1	0.0.0.0:8988->8888/tcp, [::]:8988->8888/tcp
ttchgis-bn-anh-minio-1	0.0.0.0:9100->9000/tcp, [::]:9100->9000/tcp, 127.0.0.1:9101->9001/tcp
ttchgis-bn-anh-postgres-1	127.0.0.1:5532->5432/tcp
runner-runner-6waf-2-1	
runner-runner-6waf-1	
runner-runner-1	
ttchgis-demo-web-hientruong-1	0.0.0.0:5177->5177/tcp, [::]:5177->5177/tcp
ttchgis-demo-web-dashboard-1	0.0.0.0:5176->5176/tcp, [::]:5176->5176/tcp
ttchgis-demo-web-qnantoan-1	0.0.0.0:5174->5174/tcp, [::]:5174->5174/tcp
ttchgis-demo-web-tiepnhan-1	0.0.0.0:5175->5175/tcp, [::]:5175->5175/tcp
ttchgis-demo-weather-ingest-1	
ttchgis-demo-push-gw-1	127.0.0.1:8094->8080/tcp
ttchgis-demo-tiles-1	0.0.0.0:8090->80/tcp, [::]:8090->80/tcp
phongmach-medplum-postgres-1	5432/tcp
phongmach-medplum-redis-1	6379/tcp
ttchgis-demo-ntfy-1	0.0.0.0:8093->80/tcp, [::]:8093->80/tcp
ttchgis-demo-redis-1	127.0.0.1:6379->6379/tcp
ttchgis-demo-postgres-1	127.0.0.1:5432->5432/tcp
ttchgis-demo-minio-1	0.0.0.0:9000->9000/tcp, [::]:9000->9000/tcp, 127.0.0.1:9001->9001/tcp
ttchgis-demo-osrm-1	127.0.0.1:5000->5000/tcp
ttchgis-demo-democonsole-1	127.0.0.1:8095->8095/tcp
ttchgis-demo-ollama-1	127.0.0.1:11434->11434/tcp
ttchgis-demo-sim-1	
ttchgis-demo-camsim-1	
ttchgis-demo-sim-crowd-1	
ttchgis-demo-mediamtx-1	0.0.0.0:8888->8888/tcp, [::]:8888->8888/tcp
ttchgis-demo-clamav-1	3310/tcp, 7357/tcp
```
