# Automated build rehearsal for the M0 demo

## Summary

This PR adds `pnpm demo:rehearsal`, which creates a fresh pair of demo clinics, builds the clinic UI, starts a localhost-only BFF and Vite preview, and drives the seven-beat demo through 25 browser checkpoints. It also adds the ten-minute presenter script, backup-machine checklist, and disclosures that visit metrics come from simulated demo data while M0-1 remains unmeasured. The orchestration has two test-integrity holes: audit history survives between supposedly fresh runs, and the queue-priority assertion can pass when the appointment row is absent. The disclosure is also rendered in the real-doctor M0-1 trial, where it becomes false once that workflow records actual doctors.

**Watch for:** **confirmed** tenant-blind metrics copy mislabels the M0-1 trial; **confirmed** reused audit history can satisfy a later run’s audit assertions; **confirmed** the priority-order checkpoint accepts a missing appointment row.

**Verdict**: NEEDS_CHANGES

## High-level view

The runner composes the existing seed, BFF, Vite preview, and Playwright paths. It uses fresh Medplum projects, binds both HTTP processes to loopback, rejects occupied ports, and only terminates its own children, keeping no-password demo auth off the network and away from the shared demo clinics.

The browser scenario covers reception, prescription rules, printing, gateway retry, offline synchronization, tenant isolation, audit output, metrics, and scope labels. Two **confirmed** integrity gaps remain: the supposedly isolated run reuses audit history under the same tenant slugs, and the priority checkpoint compares positions before proving both patients are present.

A **confirmed** provenance mismatch affects the application itself. `Metrics` and `Scope` encode current project status as static copy, but `pnpm trial:up` uses the same build for the M0-1 session with three real doctors.

The documentation distinguishes real behavior from simulated signing, gateway, and Zalo behavior. GitHub’s three existing CI jobs pass and `e2e:visit` protects the two labels, but the **confirmed** coverage gap is that CI never invokes the new rehearsal runner. Earlier branch-review findings about the commit body and Markdown spacing are resolved; GitHub has no review comments to reconcile.

<details>
<summary>Issues (4)</summary>

1. **Tenant-blind M0-1 disclosure — confirmed** — `Metrics` and `Scope` always say that p50/p90 are simulated and M0-1 is unmeasured, including inside the real-doctor `trial:up` clinic. Make the copy depend on measurement provenance or at least the selected tenant, and test both demo and M0-1 trial views.
2. **Audit history reused across fresh runs — confirmed** — the runner deletes `tenants.json` but reuses `audit.ndjson`, while each new project keeps the same `noi-tong-quat` slug used by audit filtering. Start each rehearsal with a fresh audit file or a run-unique work directory so current-run assertions cannot match old events.
3. **Priority assertion accepts a missing row — confirmed** — `-1 < 0` makes the appointment-priority check pass when Trần Thị Bình is absent and Nguyễn Văn An is present. Wait for both rows, assert both indices are non-negative, and then compare their positions.
4. **Rehearsal runner is outside CI — confirmed** — current CI runs the existing browser suites but never `demo:rehearsal`, so orchestration and the 25-step composition rely on recorded local verification. Add a CI or scheduled run with `DEMO_SKIP_BUILD=1`, or document an explicit manual release gate.

</details>

<details>
<summary>Details</summary>

### Demo disclosures become false in the M0-1 trial

**Confidence: confirmed.** `Metrics.tsx:33` unconditionally says every number comes from simulated demo data and that M0-1 has not been measured. `Scope.tsx:22` puts the same unconditional claim under “Chưa làm ở M0.” Neither statement uses `auth.tenant`, server-provided provenance, or measurement status.

`infra/trial.mjs:3-8` defines `trial:up` as the real session with doctors, builds this application, and lines 123-131 direct the coordinator to “Thời gian khám” for all three doctors. After those visits, the new copy still says the values are not measurements from real doctors. Demo auth controls login; it does not make the measured session simulated. Make the disclosure source-aware, for example by distinguishing `noi-tong-quat`/`nhi` from `thu-m0-1` or returning provenance with the metrics response, then cover both views.

### Fresh Medplum projects still share old audit evidence

**Confidence: confirmed.** `infra/demo-rehearsal.mjs:90` removes only `tenants.json`; line 97 reuses `services/bff/.data/demo-rehearsal/audit.ndjson`. New projects keep the slugs `noi-tong-quat` and `nhi` (`seed-demo.ts:624`, `:895`), while `NdjsonAuditSink.recent` filters only by slug (`audit.ts:116`).

The six-label assertion at `demo-rehearsal.mjs:354` can therefore read prior-run events whenever the current run contributes fewer than the recent-entry limit. An old event can hide a missing current action or make the run fail on stale evidence. Remove the audit file before launch or assign a run-unique audit path. The PR already discloses persistent old Medplum projects as an accepted trade-off; this finding concerns the unacknowledged reuse of their evidence.

### Queue priority is asserted before row presence

**Confidence: confirmed.** `apps/clinic-web/e2e/demo-rehearsal.mjs:138` checks whether Trần Thị Bình’s index is less than Nguyễn Văn An’s. An absent row has index `-1`, so a snapshot containing only Nguyễn Văn An satisfies `-1 < 0`. A later doctor flow does not prove that the assistant observed both rows in priority order. Wait for both named rows, assert both indices are non-negative, then compare them.

### Local-only demo boundary

The runner launches Vite on `127.0.0.1`; the BFF defaults to loopback and rejects demo mode on a non-local host. Credentials, audit records, logs, and screenshots resolve under ignored paths. Busy-port checks and child-handle cleanup also avoid stopping the shared development stack.

### Regression coverage stops before the rehearsal runner

**Confidence: confirmed.** GitHub reports green type/unit/build, Medplum integration, and Chromium jobs. `e2e:visit` verifies both new disclosure lines, but `.github/workflows/ci.yml` never runs `demo:rehearsal` or `e2e:demo`.

The checked-in verification records one successful 25/25 local run, but later changes to seed data, orchestration, documentation criteria, or the presentation sequence can break the command without failing CI. Run it in the existing Medplum-backed job with the existing `dist`, or schedule it if two extra projects per PR are too expensive.

</details>

## File map

<details>
<summary>Files changed</summary>

- `.agents/tasks/phongmach-m0-6-demo-rehearsal-2026-10-16/rebase.md` — records the rebase and conflict resolution.
- `.agents/tasks/phongmach-m0-6-demo-rehearsal-2026-10-16/review.json` — stores the prior task-review verdict.
- `.agents/tasks/phongmach-m0-6-demo-rehearsal-2026-10-16/review.md` — stores the prior semantic review.
- `.agents/tasks/phongmach-m0-6-demo-rehearsal-2026-10-16/verification.md` — records local type, test, and rehearsal results.
- `.agents/tasks/phongmach-t-idp-design-2026-10-14/pr-body.md` — archives the T-IDP PR description.
- `.agents/tasks/phongmach-t-idp-design-2026-10-14/pr.json` — archives T-IDP PR metadata.
- `.agents/tasks/phongmach-t-idp-design-2026-10-14/respond.json` — archives the T-IDP response state.
- `.agents/tasks/project-status-next-5-tasks.md` — updates project status and next-task tracking.
- `README.md` — adds the backup-machine checklist, rehearsal command, and metrics disclosure.
- `apps/clinic-web/e2e/demo-rehearsal.mjs` — drives the 25-check, seven-beat browser rehearsal.
- `apps/clinic-web/e2e/visit.mjs` — asserts the metrics and scope disclosures in the existing E2E suite.
- `apps/clinic-web/package.json` — exposes `e2e:demo`.
- `apps/clinic-web/src/components/Metrics.tsx` — displays the simulated-data/M0-1 disclaimer.
- `apps/clinic-web/src/components/Scope.tsx` — lists M0-1 as not measured.
- `docs/ke-hoach-trien-khai.md` — updates T-TELE and M0-6 status after the rebase.
- `docs/kich-ban-trinh-dien.md` — adds the minute-by-minute presentation and fallback procedure.
- `infra/demo-rehearsal.mjs` — seeds, builds, launches, monitors, and cleans up rehearsal processes.
- `package.json` — exposes `demo:rehearsal` at the repository root.

Full diff: `gh pr diff 36` or `git diff origin/main...feat/m0-6-demo-rehearsal`.

</details>
