# Remote queue registration, ETA, and simulated wait reminders

This change lets clinic staff register a patient before arrival, calculate a specialty-aware ETA, preview a simulated SMS reminder, mark a missed turn, and check the patient into the live queue later. It persists the workflow on `Encounter` extensions and keeps Medplum behind the BFF. The follow-up CI changes retry Medplum super-admin login after HTTP 429 and extend only the integration setup hooks that can incur those waits. The rebase keeps the newer real/demo authentication messaging while adding the remote-registration labels.

**Watch for:** **confirmed** normal remote arrivals are promoted as if they had already missed a turn; **confirmed** the cross-specialty queue comparator is non-transitive and can return different orders for the same items; **confirmed** `remote:true` still accepts offline timestamp and number overrides; **confirmed** a non-empty but invalid stored phone is reported as an available SMS channel.

**Verdict**: NEEDS_CHANGES

## High-level view

The remote workflow is represented with `planned`, `origin=remote`, `noShowAt`, and `checkedInAt`, then projected into `planned-remote` and `waiting` UI states. **Confirmed:** `checkedInAt` is written for every remote arrival but is also the sole “returned after no-show” signal, so an ordinary arrival can jump other appointments and ordinary remote arrivals are ordered by physical check-in time instead of assigned number.

Queue ordering applies recall precedence only when two waiting rows share a specialty, while retaining number order across specialties. **Confirmed:** these pair-dependent rules create comparator cycles, so sorting can violate the intended within-specialty order depending on Medplum’s input order; ETA inherits that instability through `peopleAhead`.

The route overrides client-supplied priority for remote registrations, but still passes `arrivedAt` and `proposedNumber` into the offline check-in path. **Confirmed:** a crafted remote request can be placed on an older day or consume an earlier vacant number, and a backdated registration is absent from the current-day ETA enrichment pass.

Reminder previews minimize clinical data and mask valid phone numbers. **Confirmed:** channel selection checks only whether a phone string exists, so invalid stored telecom data yields `channel: "sms"`, `recipient: null`, and no “cannot send” warning.

The Medplum admin-login retry is bounded to three requests and two 61-second waits. Each top-level integration setup that calls it adds the exported 122-second maximum wait to its prior budget; the final global hook timeout remains 60 seconds, and all three pull-request checks are green.

<details>
<summary>Issues (4)</summary>

1. **False recall promotion** — **confirmed:** every remote check-in receives the marker used for return-after-no-show priority, which can reorder normal arrivals by check-in time. Persist a distinct recall signal and test that ordinary arrivals retain assigned-number order.
2. **Non-transitive mixed-specialty ordering** — **confirmed:** same-specialty recall comparison combined with cross-specialty number comparison creates comparator cycles and input-dependent queue/ETA results. Replace it with a total ordering or deterministic per-specialty merge and add permutation tests.
3. **Offline overrides accepted for remote registration** — **confirmed:** `remote:true` still honors `arrivedAt` and `proposedNumber`, allowing a past-day encounter or earlier vacant number. Reject or ignore both fields for remote registration and test the trust boundary.
4. **Invalid phone treated as SMS-capable** — **confirmed:** channel selection checks string presence rather than phone validity, returning SMS with no recipient and no warning for invalid stored telecom data. Validate before choosing the channel and cover legacy/imported invalid values.

</details>

<details>
<summary>Details</summary>

### Ordinary remote check-in is indistinguishable from return after no-show

**confirmed.** `MedplumClinicStore.arriveRemote` removes `noShowAt` and writes `checkedInAt` for every `planned → arrived` transition (`services/bff/src/medplum.ts:278-288`). `sortQueue` assigns recall rank 0 to every item with `checkedInAt` (`packages/clinical/src/queue.ts:108-130`), even if the encounter was never marked no-show.

A normal remote arrival therefore outranks an appointment without `checkedInAt`, and two normal remote arrivals are sorted by check-in timestamp rather than assigned number. Assigned numbers 1 and 2 with check-in times 10:10 and 10:00 are returned as 2 then 1, despite neither patient missing a turn.

Persist a distinct “returned after no-show” signal. Either write the ordering timestamp only when `noShowAt` existed, or add a separate return-after-no-show extension while retaining `checkedInAt` as the physical-arrival time. Recall precedence must use that signal, with tests proving normal arrivals retain number order and actual returns are promoted within their priority and specialty.

### Cross-specialty recall comparison can produce comparator cycles

**confirmed.** The comparator uses recall rank for same-specialty pairs but queue number for different-specialty pairs (`packages/clinical/src/queue.ts:118-134`). With A = returned Nội number 9, B = ordinary Nhi number 5, and C = ordinary Nội number 4, it says B before A by number, C before B by number, and A before C by recall. That cycle is not a valid total order.

Running the comparator over different permutations produced different orders for the same rows, including an order where ordinary Nội number 4 remained ahead of returned Nội number 9. `peopleAhead` stops at the target in this unstable global result, so both call order and ETA can change without a queue-state change.

Build a total order rather than pair-dependent semantics. For example, order each specialty independently by priority, true recall state, recall time, and number, then merge specialty heads with an explicit cross-specialty rule. Permutation tests should require one result for every input order while preserving each specialty’s sequence.

### Remote registration still trusts offline-only fields

**confirmed.** The request schema accepts `arrivedAt` and `proposedNumber`, while the new `remote` branch only replaces priority (`services/bff/src/routes/clinical.ts:44-53,158-172`). `plausibleClientTime` accepts any valid past timestamp; `MedplumClinicStore.checkIn` derives the visit day from it and honors a proposal at or below the next number (`services/bff/src/medplum.ts:215-226`).

A caller can submit `remote:true` with an old `arrivedAt`, creating the encounter on a past day. The route then reloads `vnDay(now)`, cannot find that encounter, and returns it without ETA (`services/bff/src/routes/clinical.ts:182-188`). A `proposedNumber` can fill an earlier vacancy, contrary to the remote workflow’s “next number today” contract. This remains a trust-boundary gap because every staff role can call the endpoint.

Reject or ignore both fields when `remote` is true, and pass server time with no proposal to the store. Integration coverage should send both fields and require either a validation error or a current-day, next-number response with ETA.

### Invalid stored telecom data is advertised as SMS-capable

**confirmed.** The preview chooses SMS with `pickChannel(!!context.patient.phone, false)` (`services/bff/src/routes/clinical.ts:238-248`), but validity is checked later by `maskPhone`. A non-empty invalid value therefore selects SMS, produces no recipient, and skips the branch that adds `channel: null` plus the required “sẽ không gửi được” note.

Patient creation validates phones, but `toPatientSummary` passes existing FHIR telecom values through unchanged, so legacy or directly imported resources reach this path. Select the channel from `normalizePhone` or another shared validator, and test a non-empty invalid telecom value.

### Bounded admin-login retry and coverage boundaries

The 429 handling retries only `/auth/login`, stops after three requests, waits at most 122 seconds, and does not retry a 400 credential failure. Integration files add that maximum to their existing `beforeAll` budget instead of inflating every hook. This matches the PR’s 429 explanation and the successful integration run.

**confirmed, not tested:** normal remote arrivals preserving assigned-number order; queue-sort permutation invariance across specialties; rejection of offline fields on `remote:true`; and invalid non-empty telecom handling. These gaps correspond directly to the issues above.

### Rebase conflict resolutions preserve the authentication baseline

The range comparison shows conflict-specific adjustments in the README, `DemoBanner`, and the remote integration fixture. The banner retains the base branch’s `AUTH_MODE=real` and `AUTH_MODE=demo` distinction while adding simulated reminder wording, and the integration fixture includes the required `mode: 'demo'`.

</details>

<details>
<summary>File map</summary>

- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/2026-10-15-155742-review.md` — stores the earlier task review report.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/design-review.json` — stores machine-readable design-review findings.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/design-review.md` — stores the narrative design review.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/design.md` — specifies the remote queue, ETA, and reminder design.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/plan.md` — records the implementation plan.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/requirements.md` — records behavioral and non-functional requirements.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/review-logic.json` — stores machine-readable logic-review results.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/review-logic.md` — stores the logic-review narrative.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/review-security.json` — stores machine-readable security-review results.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/review-security.md` — stores the security-review narrative.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/review.json` — stores the prior consolidated review verdict.
- `.agents/tasks/phongmach-dat-lich-nhac-gio-2026-10-14/verification.md` — records prior verification evidence.
- `README.md` — documents remote registration and simulated reminders alongside real/demo authentication.
- `apps/clinic-web/e2e/visit.mjs` — extends the browser journey through registration, preview, arrival, and no-show return.
- `apps/clinic-web/src/api.ts` — exposes remote registration, arrival, no-show, and reminder-preview contracts.
- `apps/clinic-web/src/components/DemoBanner.tsx` — labels wait reminders as simulated in both auth modes.
- `apps/clinic-web/src/components/PatientDetail.tsx` — embeds remote registration in the patient workflow.
- `apps/clinic-web/src/components/Queue.tsx` — renders remote states, ETAs, warnings, and actions.
- `apps/clinic-web/src/components/Scope.tsx` — separates real remote queuing from simulated messaging.
- `apps/clinic-web/src/format.ts` — adds age calculation for specialty suggestion.
- `apps/clinic-web/src/queue/ReminderPreview.tsx` — displays a non-sending reminder dialog.
- `apps/clinic-web/src/queue/RemoteRegister.tsx` — implements idempotent staff-side remote registration.
- `apps/clinic-web/src/queue/labels.ts` — provides web-local queue and specialty labels.
- `docs/ke-hoach-trien-khai.md` — updates the M0 scope and tracker.
- `packages/clinical/src/dto.ts` — extends queue status and ETA/reminder fields.
- `packages/clinical/src/eta.ts` — calculates people ahead and two-layer ETA.
- `packages/clinical/src/index.ts` — exports ETA and reminder APIs.
- `packages/clinical/src/queue.ts` — maps remote encounters and changes queue ordering.
- `packages/clinical/src/reminder.ts` — builds safe messages and anti-spam state transitions.
- `packages/clinical/test/eta.test.ts` — tests specialty-aware ETA behavior.
- `packages/clinical/test/queue.remote.test.ts` — tests remote encounter mapping and recall ordering.
- `packages/clinical/test/reminder.test.ts` — tests message safety and anti-spam decisions.
- `packages/fhir-vn-model/src/identifiers.ts` — defines remote and reminder Encounter extensions.
- `services/bff/scripts/medplum-admin.ts` — adds bounded retry for admin-login throttling.
- `services/bff/src/audit.ts` — adds remote and reminder audit actions.
- `services/bff/src/medplum.ts` — persists remote transitions and derives doctor p50 values.
- `services/bff/src/routes/clinical.ts` — adds remote APIs, ETA enrichment, and reminder preview.
- `services/bff/src/store.ts` — extends the clinic-store contract for remote workflows.
- `services/bff/test/integration/bff.test.ts` — budgets admin-login retry time in setup.
- `services/bff/test/integration/clinical.test.ts` — budgets admin-login retry time in setup.
- `services/bff/test/integration/conflict.test.ts` — budgets admin-login retry time in setup.
- `services/bff/test/integration/real-auth.test.ts` — budgets admin-login retry time in setup.
- `services/bff/test/integration/remote.test.ts` — verifies remote behavior against real Medplum.
- `services/bff/test/integration/tenant.test.ts` — budgets admin-login retry time in setup.
- `services/bff/test/unit/helpers.ts` — extends the in-memory store used by route tests.
- `services/bff/test/unit/medplum-admin.test.ts` — verifies bounded 429 retry and non-retryable failures.

Full diff: [PR #35 files](https://github.com/hunglv3h-svg/phongmach/pull/35/files) or `gh pr diff 35`.

</details>
