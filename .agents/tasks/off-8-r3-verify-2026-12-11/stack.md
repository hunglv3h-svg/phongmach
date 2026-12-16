# Private stack for verifying PR #34 (OFF-8-R3)

Started 13/12/2026 ~10:05 local time, from worktree `D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify` (detached HEAD `9a3bb3f` = `origin/fix/off-8-r3`). No code changed; `git status` shows only `?? .agents/tasks/off-8-r3-verify-2026-12-11/`.

Shared stacks not touched: `phongmach-medplum` (8103), `ttchgis-demo-*`, `ttchgis-bn-anh-*`, `runner-*`. Worktree `.claude/worktrees/magical-kirch-214226` not touched.

## Pre-check (before starting)

- `docker ps`: no `phongmach-medplum-e2es1-*` container (only volumes `phongmach-medplum-e2es1_{medplum-data,postgres-data}` from the earlier run).
- `Get-NetTCPConnection -State Listen`: 8303, 8130, 5390 free. 8103 is in use by the shared stack.

## Parameters

| Component | Value |
|---|---|
| Medplum | `http://localhost:8303` (container listens on 8103 inside). Compose project `phongmach-medplum-e2es1`, network `phongmach-medplum-e2es1_default`. Default login limit kept (5/min/IP) |
| Medplum containers | `phongmach-medplum-e2es1-medplum-server-1` (2d4714190c80), `-postgres-1` (6ee36d9eb1b2), `-redis-1` (04d953025bb7), `-init-data-1` (c9479722f791, exited 0) |
| Medplum config | `infra/medplum/.stack-e2es1/{.env,config/medplum.config.json}` in this worktree, copied from `.worktrees/dat-lich-e2e-s1/infra/medplum/.stack-e2es1` so credentials match the reused volumes. Git-ignored (`infra/medplum/.gitignore` lines 2–3, checked with `git check-ignore`) |
| Seed | `SEED_PATIENTS=5`, exit 0, 1 min 8 s, wrote `services/bff/.demo-tenants.json` (git-ignored). Tenants `noi-tong-quat` (noi-owner, noi-doctor, noi-assistant), `nhi` (nhi-owner, nhi-assistant). Log `logs/seed.log` |
| BFF | `http://127.0.0.1:8130`, `AUTH_MODE=demo`, `MEDPLUM_URL=http://localhost:8303`, `OUTBOX_BASE_MS=500`, `OUTBOX_CAP_MS=2000`, `AUDIT_FILE=services/bff/.data/audit-e2e-20261213100735.ndjson` |
| BFF processes | wrapper pwsh **40484** (`logs/bff-bff.pid`) → node 7424 → pnpm-native 41180 → cmd 26392 → node 40312 → node **38000** (listening on 8130) → esbuild 43048. Log `logs/bff-bff.log` |
| Web (Vite dev) | `http://127.0.0.1:5390`, `--strictPort`, `BFF_URL=http://127.0.0.1:8130`. **Not started** (later steps start it per run) |

## Health checks done

- `GET http://localhost:8303/healthcheck` → 200 after 20 s: `{"ok":true,"version":"5.2.0-8b7e513",...,"postgres":true,"redis":true}`.
- `GET http://127.0.0.1:8130/api/health` → 200 `{"ok":true}` after 17 s.
- `POST /api/session {"tenant":"noi-tong-quat","userId":"noi-doctor"}` → role `doctor`; `GET /api/queue` with that token → 200, today's seeded queue (BFF reads Medplum 8303). No HTTP 429.

## Commands

Scripts use absolute paths; run from any directory.

```powershell
$T = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify\.agents\tasks\off-8-r3-verify-2026-12-11\logs'

# Medplum up + wait healthy (+ optional seed). Done once already, with -Seed.
& "$T\start-medplum.ps1" [-Seed]

# BFF 8130 (new AUDIT_FILE each start; Tag names the log/pid files). Done once already with -Tag bff.
& "$T\start-bff.ps1" -Tag <tag>           # -> logs/bff-<tag>.log, logs/bff-<tag>.pid

# Vite dev 5390 (per e2e run)
& "$T\start-web.ps1" -Tag <tag>           # -> logs/web-<tag>.log, logs/web-<tag>.pid
# wait until http://127.0.0.1:5390/ returns 200

# e2e:conflict against Vite dev (from the worktree root)
Set-Location 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify'
$env:E2E_URL = 'http://127.0.0.1:5390'
pnpm --filter @phongmach/clinic-web e2e:conflict *> "$T\e2e-conflict-dev-<tag>.log"; "E2E_EXIT=$LASTEXITCODE"
```

On HTTP 429 from Medplum (5 logins/min/IP): wait 60–90 s and rerun. Do not change code.

## Shutdown (only what this session started)

```powershell
# Web (if started): kill by recorded wrapper PID, whole tree
taskkill /T /F /PID <WEB_WRAPPER_PID from logs/web-<tag>.pid>
# BFF
taskkill /T /F /PID 40484                 # tree includes node 38000 on 8130
# Medplum: ONLY this project (never run compose down without -p)
$R = 'D:\My Documents D\UNIGIS\PM\phongmach\.worktrees\off8-r3-verify'
docker compose -p phongmach-medplum-e2es1 --project-directory "$R\infra\medplum\.stack-e2es1" -f "$R\infra\medplum\docker-compose.yml" down       # keeps volumes
# Remove for good (only when done): add -v, then Remove-Item -Recurse "$R\infra\medplum\.stack-e2es1"
```

After shutdown check: `Get-NetTCPConnection -State Listen -LocalPort 8130,5390,8303` empty, `docker ps -a --filter name=phongmach-medplum-e2es1` empty, and `phongmach-medplum-medplum-server-1` still up on 8103.
