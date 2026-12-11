# Final consolidated issues report — automated demo rehearsal runner, 10-minute presenter script, and honest "Thời gian khám" labels (PR #36 (https://github.com/hunglv3h-svg/phongmach/pull/36): full diff origin/main...feat/m0-6-demo-rehearsal (head f9f5cf4), including rebase conflict resolutions in docs/ke-hoach-trien-khai.md and the demo:rehearsal script)

Issues are sorted from highest to lowest combined importance/confidence.

---

## 1. Metrics and Scope disclosures are unconditional, so they lie on the real-doctor paths

**Severity: High**

- **User impact:** In the M0-1 trial clinic (`pnpm trial:up`, three real doctors) and on the `AUTH_MODE=real` path, the "Thời gian khám" screen tells the viewer that the p50/p90 numbers come from simulated demo data and that M0-1 has not been measured — while those very numbers are the real measurements. The acceptance evidence for M0-1 is labelled as fake in front of the people producing it.
- **Issue:** `apps/clinic-web/src/components/Metrics.tsx` renders `data-testid="metrics-demo-note"` with no condition, and `Scope.tsx` adds the same claim under "Chưa làm ở M0". Neither reads the mode or tenant, although `App.tsx` already holds `mode: 'demo' | 'real'` and passes it to `DemoBanner`, which branches its wording. `apps/clinic-web/e2e/visit.mjs` asserts the unconditional sentences, locking the wrong behaviour into CI.
- **Recommendation:** Pass `mode` (and/or the tenant slug, distinguishing `noi-tong-quat`/`nhi` from `thu-m0-1`) from `App.tsx` into `Metrics` and `Scope`, or return measurement provenance with the metrics response, and show the disclaimer only when the data really is simulated. Update the `visit.mjs` assertions accordingly and cover both the demo view and the M0-1 trial view.

## 2. Cleanup path wipes the shared demo queue even when the "right instance" guard fails

**Severity: High**

- **User impact:** Running `pnpm --filter @phongmach/clinic-web e2e:demo` with `E2E_URL` pointing at the shared dev/demo instance cancels every waiting patient and completes the in-progress visit of `noi-tong-quat` there — destroying the queue the presenter or another developer was using, seconds after the test said it was pointed at the wrong instance.
- **Issue:** `apps/clinic-web/e2e/demo-rehearsal.mjs` step 0 asserts the two expected tenant slugs and the 6-visit mixed queue [1 đang khám, 3 chờ, 2 xong] precisely to refuse a foreign instance, but the `finally` block calls `resetDemoQueue(BASE)` unconditionally. `resetDemoQueue` (`offline-helpers.mjs`) opens a `noi-tong-quat` / `noi-assistant` session at `BASE` and issues `POST /api/queue/{id}/cancel` plus `POST /api/visits/{id}/complete`. The file's own header invariant ("KHÔNG chạy trên phòng khám demo dùng chung") is broken by its error path, and `e2e:demo` is a public script that other suites drive via `E2E_URL`.
- **Recommendation:** Set a flag once the step-0 guard passes and only call `resetDemoQueue` when that flag is set; additionally require the temporary tenant file (`services/bff/.data/demo-rehearsal/tenants.json`) to exist before any mutating cleanup runs.

## 3. Appointment-priority assertion passes when the row is missing

**Severity: Medium** · *(cluster: rehearsal test integrity — see also #5, #6)*

- **User impact:** The checkpoint that exists to prove "an appointed patient is called before a walk-in" reports success in exactly the failure it guards against: the appointed patient's row never appearing. A broken priority rule can ship with a green 25/25 run.
- **Issue:** `apps/clinic-web/e2e/demo-rehearsal.mjs:138` compares `waiting.findIndex(t => t.includes('Trần Thị Bình')) < waiting.findIndex(t => t.includes('Nguyễn Văn An'))`. `findIndex` returns `-1` for an absent row, so a snapshot containing only Nguyễn Văn An satisfies `-1 < 0`.
- **Recommendation:** Wait for both named rows to be present, assert both indices are `>= 0`, then compare their positions.

## 4. The 25-step rehearsal is never run by CI

**Severity: Medium** · *(cluster: verification coverage — see also #7)*

- **User impact:** The command the README, the presenter checklist, and the PR description treat as the M0-6 completion gate can rot silently. A later change to seed data, orchestration, or the beat sequence breaks `pnpm demo:rehearsal` without any pipeline turning red, and the breakage surfaces during pre-show preparation.
- **Issue:** `.github/workflows/ci.yml` runs `e2e`, `e2e:visit`, `e2e:offline`, `e2e:conflict`, and `e2e:cycles`, but never `demo:rehearsal` or `e2e:demo`. The only evidence of a passing run is the recorded local 25/25 in `verification.md`.
- **Recommendation:** Run it in the existing Medplum-backed job against the existing `dist` (for example with `DEMO_SKIP_BUILD=1`), or add a scheduled/optional job if two extra Medplum projects per PR are too costly — and if it stays manual, state in the README or section 5.9 that this is an explicitly manual release gate.

## 5. "Đạt 25/25" is self-proving and can never fail

**Severity: Medium** · *(cluster: rehearsal test integrity — see also #3, #6)*

- **User impact:** The completion criterion quoted in the README, the pre-show checklist, and the PR description can quietly degrade. A future edit that drops a beat prints "Đạt 24/24 bước (đủ 7 nhịp…)" and exits 0, so the demo is declared rehearsed when a whole beat was skipped.
- **Issue:** `apps/clinic-web/e2e/demo-rehearsal.mjs` logs `Đạt ${beat}/${beat} bước`; numerator and denominator are the same counter. There is no total-step constant and no assertion on how many `phase()` blocks executed.
- **Recommendation:** Assert the expected totals before printing — `assert.equal(beat, 25)` plus a count of executed `phase()` calls equal to 7 — and print the constant, not the counter.

## 6. Audit evidence from previous runs survives into a "fresh" rehearsal

**Severity: Medium** · *(cluster: rehearsal test integrity — see also #3, #5)*

- **User impact:** The audit-log checkpoint can pass on events written by an earlier run, hiding a missing action in the current one, or fail on stale events that the current run never produced. Either way the rehearsal's verdict on the audit beat is unreliable.
- **Issue:** `infra/demo-rehearsal.mjs:90` deletes only `tenants.json` and leaves `services/bff/.data/demo-rehearsal/audit.ndjson` in place (line 97). Each newly seeded project reuses the slugs `noi-tong-quat` and `nhi` (`seed-demo.ts:624`, `:895`), and `NdjsonAuditSink.recent` filters by slug only (`audit.ts:116`), so the six-label assertion at `demo-rehearsal.mjs:354` can read prior-run entries whenever the current run writes fewer than the recent-entry limit.
- **Recommendation:** Remove the audit file alongside `tenants.json` before launch, or give each run a unique work directory so current-run assertions can only match current-run events.

## 7. The script's "Số liệu kỳ vọng" table is not verified by anything

**Severity: Medium** · *(cluster: verification coverage — see also #4)*

- **User impact:** The presenter reads numbers from a table in `docs/kich-ban-trinh-dien.md` (queue of 6 per clinic, Nội ~20 visits p50 ~58s / p90 ~110s, Nhi ~13 visits, ~50–100 audit lines) that no test ever checks against the clinics actually on stage. If the shared demo data differs, the spoken numbers contradict the screen in front of the audience.
- **Issue:** The rehearsal seeds its own temporary clinic pair into `services/bff/.data/demo-rehearsal/tenants.json` with `DEMO_SEED_PATIENTS` defaulting to 12, while the show runs on the shared clinics loaded by `infra/dev-up.sh` at a different patient count. The e2e suite asserts only that p50/p90 *are* numbers and that its own temporary queue has the [1,3,2] mix, so the pre-show line "Chạy `pnpm demo:rehearsal` một lần cuối: `Đạt 25/25 bước`" confirms the flows, not the figures.
- **Recommendation:** Add a read-only verification step against the shared demo clinics, or state in the script that the table is indicative only and the presenter reads the numbers off the screen.

## 8. Backup-machine checklist omits the Medplum superadmin credentials the seed step needs

**Severity: Medium** · *(cluster: operational documentation — see also #9)*

- **User impact:** Someone following the checklist on a backup machine shortly before the demo hits a failing seed step with no documented cause. This already happened during this very task's first run.
- **Issue:** The README "Cài đặt" checklist lists Git Bash, Node, pnpm, Docker Desktop, `pnpm install`, Playwright Chromium, and `pnpm stack:up`, then makes `pnpm demo:rehearsal` a required box — but creating Medplum Projects requires superadmin, and `infra/medplum/admin-credentials.mjs` resolves it from `MEDPLUM_ADMIN_EMAIL`/`MEDPLUM_ADMIN_PASSWORD` or the stack's `infra/medplum/.env`. A stack created before T-SEC0 has no such pair. The "Sự cố ĐÃ xảy ra" section of `docs/kich-ban-trinh-dien.md` lists Medplum down, per-IP 429, port 5173 busy, Docker not started, and a stuck "Mất mạng" banner, but not this seed failure.
- **Recommendation:** Add a checklist box for the superadmin credentials (env vars or a `secure-admin.mjs`-processed `.env`) and an entry in "Sự cố ĐÃ xảy ra" describing the failure and its fix.

## 9. M0-6 status contradicts itself inside the two files this PR already edits

**Severity: Medium** · *(cluster: operational documentation — see also #8)*

- **User impact:** A reader checking project status sees M0-6 marked done in one line and "treo lại … nhánh cục bộ chưa đẩy" a few dozen lines later, in the same documents. Status tracking becomes unusable for deciding what is actually finished.
- **Issue:** `docs/ke-hoach-trien-khai.md` row 5.9 (the rebase conflict resolution) now reads "Xong phần code; video dự phòng chưa có", while line 1106 still says M0-6 is suspended with unpushed local code, tracker table 11.3 (line 1493) still shows `⏸` / "Chủ dự án bỏ treo", and the M0-6 prompt block (lines 1659–1668) still points at an unpushed local branch. `README.md:66` likewise keeps "⏸ **M0-6** … Treo lại theo quyết định chủ dự án."
- **Recommendation:** At minimum fix `README.md:66` and `docs/ke-hoach-trien-khai.md:1106`, since both files are already open in this PR; then align tracker 11.3 and the prompt block in the same pass or in the follow-up already noted in the PR description.

## 10. Every run leaves two Medplum Projects with live client credentials behind

**Severity: Medium** · *(cluster: secret and resource handling — see also #11)*

- **User impact:** The shared Medplum instance accumulates orphaned projects, each carrying a valid `clientId`/`secret` that nobody revokes, and the extra logins push against the 5-logins-per-minute-per-IP limit the project's own documentation warns about.
- **Issue:** `infra/demo-rehearsal.mjs` always deletes the tenant file and reseeds, so each run creates two new Projects plus a client credential pair (the tenant file format in `tenants.ts` shows these are live keys), and nothing deletes old Projects or revokes their keys. The volume is real: the backup-machine checklist has a required run, the script asks for one more pre-show, and the acceptance evidence asks for two consecutive green runs.
- **Recommendation:** Reuse the existing tenant file when present and require an explicit `DEMO_FRESH=1` to reseed, or add a cleanup command that deletes the temporary Projects and revokes their client credentials.

## 11. Checklist advises carrying the tenant secrets file on a USB stick with no erase step

**Severity: Low** · *(cluster: secret and resource handling — see also #10)*

- **User impact:** Per-clinic `clientId` and `secret` values travel on removable media and stay there, even though the same checklist box already contains a safer alternative.
- **Issue:** The README "Dữ liệu demo" box suggests copying `.demo-tenants.json` from the main machine to the backup machine by USB, warning only "không commit". There is no step to wipe the stick afterwards, and the alternative of letting `infra/dev-up.sh` seed a fresh clinic pair on the backup machine — which moves no keys at all — is presented second.
- **Recommendation:** Present reseeding on the backup machine as the default, keep the file copy as a fallback, and add an explicit step to delete the file from the USB stick after use.

## 12. The readiness timeout message states the wrong duration

**Severity: Low**

- **User impact:** When a service fails to come up, the operator is told the wait was 60 seconds while the command actually hung for roughly five minutes, which misdirects troubleshooting right before a demo.
- **Issue:** `ready()` in `infra/demo-rehearsal.mjs` loops 120 times, each iteration a `fetch` with `AbortSignal.timeout(2000)` plus a 500 ms sleep, so the real ceiling is about 5 minutes, not the "sau 60 giây" in the error text.
- **Recommendation:** Compute the stated timeout from the loop parameters, or reduce the iteration count to match the message.

## 13. Dead `timings` array in the rehearsal e2e script

**Severity: Low**

- **User impact:** None directly; it is a small maintenance cost and a missed opportunity to report per-beat durations that would help tune the 10-minute script.
- **Issue:** `apps/clinic-web/e2e/demo-rehearsal.mjs` pushes into `timings` at every step and never reads it.
- **Recommendation:** Remove the array, or print a per-beat duration summary at the end of the run.
