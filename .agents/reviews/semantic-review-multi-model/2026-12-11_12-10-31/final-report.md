# Final consolidated issues report — remote queue registration, specialty-aware ETA, and simulated wait reminders (PR #35 (https://github.com/hunglv3h-svg/phongmach/pull/35): full diff origin/main...feat/dat-lich-nhac-gio (head 22cb5e7), with extra attention to rebase conflict resolutions and the 429 retry commits 25ba116 and 22cb5e7 in services/bff/scripts/medplum-admin.ts and integration test timeouts)

Issues are sorted from highest to lowest combined importance/confidence.

---

## 1. `sortQueue` comparator is non-transitive, so queue order depends on Medplum's result order

**Severity: High** · *(cluster: queue ordering — see also #2, #5)*

- **User impact:** The same set of waiting patients can be displayed and called in different orders between two 5-second polls. The "Tiếp theo" chip can point at the wrong patient, `peopleAhead` and the ETA shown to the patient shift without any queue change, and a patient who returned after a missed turn can silently fall behind patients with higher numbers.
- **Issue:** In `packages/clinical/src/queue.ts` (`sortQueue`, roughly lines 108–134) the comparator compares the `recall` key only when two waiting rows share a specialty, and falls back to queue number across specialties. Those two rules form cycles: with A = Nội no. 9 holding `checkedInAt`, B = Nhi no. 7, C = Nội no. 5 without `checkedInAt`, the comparator yields A < C, C < B, B < A, which is not a valid total order. `Array.prototype.sort` therefore returns different results per input permutation, and `listQueue` passes no `_sort` to `medplum.search('Encounter', dayQuery(...))`, so the input order is whatever Medplum returns and changes whenever any encounter of the day is updated. `peopleAhead` stops at the target inside this unstable list, so the ETA inherits the instability. The existing `M3`/`M3b` tests only check relative order of one filtered set in one input order, so they pass.
- **Recommendation:** Build a total order instead of pair-dependent semantics: precompute one sort key per item (for example, for a waiting row with a real recall signal, substitute `min(number of waiting rows in the same specialty and priority) - 1` for its number) and sort by `(group, priority, key)`; or sort each specialty independently and merge specialty heads with an explicit cross-specialty rule. Add a permutation test that runs the sort over every ordering of a sample set and asserts a single identical result.

## 2. Every remote check-in is promoted as if the patient had missed a turn

**Severity: High** · *(cluster: queue ordering — see also #1, #5)*

- **User impact:** Any phone-registered patient jumps to the front of the waiting group of their specialty the moment they reach the counter, ahead of same-priority patients with lower numbers who are physically waiting. Among remote patients the effective order becomes arrival-at-counter time rather than assigned number, so number 20 arriving at 8:00 is called before number 5 arriving at 8:05. This contradicts both the README and the "Phạm vi" page, which promise the promotion only for patients who missed their turn and that the assigned number is never lost.
- **Issue:** `MedplumClinicStore.arriveRemote` (`services/bff/src/medplum.ts:278-288`) strips both `noShowAt` and any previous `checkedInAt` and writes `checkedInAt = now` on every `planned → arrived` transition. `recallRank` in `packages/clinical/src/queue.ts` (lines ~108–130) derives recall precedence purely from the presence of `checkedInAt` (`(i) => (i.checkedInAt ? 0 : 1)`), and the tie-break below it compares `checkedInAt` ascending. After check-in no durable marker distinguishes a return-after-no-show from a first arrival, because `noShowAt` has been deleted. A walk-in encounter marked `priority='appointment'` is likewise pushed behind every checked-in remote patient of the same specialty.
- **Recommendation:** Persist a distinct "returned after no-show" signal — either write the ordering timestamp only when `noShowAt` was present, or add a separate extension and keep `checkedInAt` as the physical-arrival time — and have `recallRank` use that signal only, without `arriveRemote` erasing it. Add tests proving ordinary remote arrivals keep assigned-number order while real returns are promoted within their priority and specialty. If front-of-queue placement for all remote arrivals is actually intended, change the README and "Phạm vi" wording to say so.

## 3. `remote:true` registration still trusts the offline-only `arrivedAt` and `proposedNumber` fields

**Severity: High**

- **User impact:** Any authenticated staff role can create a remote registration dated to a past day, or take an earlier vacant number ahead of patients already queued, breaking the "next number today" contract. A backdated registration also comes back without an ETA, so the confirmation screen shows no estimated time and the staff member has nothing to read to the patient on the phone.
- **Issue:** The request schema in `services/bff/src/routes/clinical.ts:44-53` accepts `arrivedAt` and `proposedNumber`, and the new `remote` branch at lines 158–172 only overrides `priority`. `plausibleClientTime` accepts any valid past timestamp, and `MedplumClinicStore.checkIn` (`services/bff/src/medplum.ts:215-226`) derives the visit day from that timestamp and honors any proposal at or below the next number. The route then re-reads `vnDay(now)`, cannot find the backdated encounter, and returns it without ETA enrichment (lines 182–188). Because every staff role can call this endpoint, it is a trust-boundary gap, not just an input-validation nit.
- **Recommendation:** Reject or ignore `arrivedAt` and `proposedNumber` whenever `remote` is true, and pass server time with no number proposal into the store. Add integration coverage that sends both fields and requires either a validation error or a current-day, next-number response that includes an ETA.

## 4. `doctorP50` runs a 14-day, 1001-row Encounter query on every queue poll

**Severity: High**

- **User impact:** With a few workstations showing the queue, the clinic generates a 1000-row FHIR query roughly every two seconds per tenant, against the machine account's FHIR rate limit. Once the limit is reached the queue screen starts failing for everyone, and nothing about the feature degrades gracefully.
- **Issue:** `Queue.tsx` polls `GET /api/queue` every 5 seconds; each request runs `listQueue(day)` plus `doctorP50(day-13, 1000)`, which calls `finishedVisits(fromDay, 1000)` — a `search Encounter status=finished&_sort=-date&_count=1001` over 14 days — and computes the percentile in memory with no cache and no TTL. `POST /api/queue` with `remote:true` adds another `listQueue` + `doctorP50` pass after creation, so one registration costs three round trips. The underlying value is a per-doctor p50 that changes by the day, not by the second.
- **Recommendation:** Cache the p50 per tenant with a TTL of tens of seconds, or recompute it when `completeVisit` runs, and reuse the cached value in both the queue read and the remote registration path. Observable behavior does not need to change.

## 5. ETA quoted on the phone contradicts the order the patient will actually be called in

**Severity: Medium** · *(cluster: queue ordering — see also #1, #2)*

- **User impact:** The estimated time read to a remote patient is systematically later than their real turn, and when they arrive they are called ahead of people who were quoted earlier times. Staff at the counter get the complaints.
- **Issue:** `peopleAhead` in `packages/clinical/src/eta.ts` deliberately excludes `planned-remote` rows and `statusGroup` places `planned-remote` after all `waiting` rows, so the ETA for a remote registration assumes the patient is seen after everyone currently waiting. The recall key in `sortQueue` then moves that same encounter to the front of the waiting group as soon as it checks in, so the two models disagree by the length of the waiting group.
- **Recommendation:** Make both models share one assumption. If the recall promotion stays as designed, compute `peopleAhead` for a remote registration from its post-check-in position; if the ETA assumption stays, do not promote ordinary remote arrivals (see #2).

## 6. Anti-spam cap and quiet window are evaluated before the milestone, so the `missed` message can be suppressed

**Severity: Medium** · *(cluster: reminder pipeline — see also #9, #10, #16)*

- **User impact:** The one reminder that asks the patient to act — "đã tới lượt số N, mời Quý khách quay lại quầy" — can be dropped for exactly the patients who need it: anyone who already received four messages, or who missed their turn within 15 minutes of a `delayed` message. Those patients are never called back.
- **Issue:** `decideReminder` in `packages/clinical/src/reminder.ts` checks in the order `cap → quiet → missed → soon → delayed`, while the documented milestone priority is `missed > soon > delayed`. A visit that received `registered` + `soon` + two `delayed` messages hits `maxPerVisit` before `missed` is ever considered. The effect is latent today because no runtime caller invokes `decideReminder`, but it is the policy the T5 worker will inherit.
- **Recommendation:** Select the milestone first, then apply throttling, and exempt `missed` from the quiet window while giving it a slot outside `maxPerVisit`. Settle this policy before wiring the sending worker.

## 7. A non-empty but invalid stored phone number is advertised as an SMS channel

**Severity: Medium**

- **User impact:** For a patient whose stored telecom value is invalid (legacy or imported records), the reminder preview claims SMS will be used, shows no recipient, and omits the "sẽ không gửi được" warning. Staff believe the patient will be reached when they will not.
- **Issue:** `services/bff/src/routes/clinical.ts:238-248` chooses the channel with `pickChannel(!!context.patient.phone, false)`, i.e. on string presence alone; validity is only checked later by `maskPhone`, which yields a null recipient and skips the branch that sets `channel: null` plus the warning note. Patient creation validates phone numbers, but `toPatientSummary` passes existing FHIR telecom values through unchanged, so invalid values do reach this path. The `channel: null` branch has no coverage at any level — every patient in `services/bff/test/integration/remote.test.ts` has a valid `PHONE`.
- **Recommendation:** Derive the channel from `normalizePhone` (or another shared validator) rather than string presence, and add tests for both an empty telecom list and a non-empty invalid value, asserting `channel: null` and the warning note.

## 8. Waiting time on the queue is counted from the phone registration, not from arrival at the counter

**Severity: Medium**

- **User impact:** A patient who registered at 8:00 and reaches the counter at 11:00 is shown as "chờ 3 giờ" the instant they check in, which makes the queue screen useless for judging who has actually been waiting.
- **Issue:** `arriveRemote` intentionally leaves `period.start` at the registration time, but `Queue.tsx` renders `chờ {waitText(i.arrivedAt, now)} (từ {formatClock(i.arrivedAt)})` for every `waiting` row. `checkedInAt` is already present on `QueueItem` and returned to the web app, but no component reads it.
- **Recommendation:** Use `checkedInAt ?? arrivedAt` for the waiting-duration line (and the "từ …" clock) in `Queue.tsx`.

## 9. Two independent sources decide which reminder milestone applies

**Severity: Medium** · *(cluster: reminder pipeline — see also #6, #10, #16)*

- **User impact:** The preview can show staff a message the real sending path would never send, so what staff tell the patient and what the system does will diverge once sending is enabled.
- **Issue:** The preview route uses its own `milestoneFor` in `services/bff/src/routes/clinical.ts` (noShow → `missed`; `ahead <= 2` → `soon`; otherwise `registered`), without reading `ReminderState` or calling `decideReminder`. The two rule sets disagree: `decideReminder` never returns `registered`, and `milestoneFor` knows nothing about cap, quiet window, or `sentSoon`.
- **Recommendation:** Collapse both onto one milestone-selection function before the T5 worker is wired, with the preview calling the same code path as sending (in dry-run mode) so the two cannot drift.

## 10. The "lệch > 15 phút" ETA warning badge can never appear

**Severity: Medium** · *(cluster: reminder pipeline — see also #6, #9, #16)*

- **User impact:** Staff see a queue row affordance that is documented but dead: no patient will ever be flagged as having been quoted an ETA that has since slipped, so staff cannot act on it.
- **Issue:** Nothing in `services/` or `apps/` writes `reminderLastEtaAt` outside tests (`decideReminder`, `applyReminder`, and `readReminderState` have no runtime callers), so `item.lastNotifiedEtaAt` is always `undefined`, `etaWarn` in `enrichEta` is always `false`, and the `row-eta-warn` element never renders.
- **Recommendation:** Either hide the badge until the reminder write path exists, or wire the write of `reminderLastEtaAt` in this change so the badge reflects real state.

## 11. Remote registration can silently return without an ETA

**Severity: Medium** · *(cluster: remote registration response — see also #3)*

- **User impact:** The confirmation screen loses the "Giờ khám ước tính" line with no explanation, and the staff member has nothing to read to the patient on the phone.
- **Issue:** In the `remote` branch of `POST /api/queue` (`services/bff/src/routes/clinical.ts:182-188`) the just-created item is located with `sorted.find((i) => i.id === result.item.id)`; when that lookup misses — read-after-write lag on the Medplum search, or a backdated `arrivedAt` as in #3 — the route returns `result.item` without `etaAt` and without any indication that the ETA is missing.
- **Recommendation:** Return an explicit "ETA not available" flag instead of an absent field, and have the UI say so rather than omitting the line.

## 12. The default `pnpm test` gate does not touch the new routes or the no-phone branch

**Severity: Medium**

- **User impact:** Regressions in the remote endpoints, the ETA enrichment, and the `priority` override can reach a release without any check failing, because the only tests covering them need a live Medplum.
- **Issue:** `services/bff/package.json` sets `test: vitest run test/unit`, with `test:integration` separate. The only change under `test/unit` is `helpers.ts` adding `arriveRemote`/`markNoShow`/`doctorP50`/`reminderContext` to `FakeStore` to satisfy the interface — no test calls them. Uncovered at the default gate: `enrichEta` (both layers and `etaWarn`), `milestoneFor`, the forced `priority='appointment'` invariant closed in an earlier review round, the 409 paths of `checkin`/`no-show`/`reminder-preview`, the 403 path of `no-show` for assistants, and the `channel: null` branch (uncovered everywhere, see #7). The new e2e steps for the remote flow were also not re-run after the rebase; the green 29/29 run is from pre-rebase code.
- **Recommendation:** Add route-level tests under `test/unit` using the now-sufficient `FakeStore` for the ETA enrichment, the milestone selection, the `priority` override, and the 403/409 paths, plus the no-phone branch; and re-run the e2e journey on the rebased head before merge.

## 13. The 429 login backoff has no jitter and ignores `Retry-After`

**Severity: Medium** · *(cluster: admin-login retry — see also #14)*

- **User impact:** CI stays green for today's six integration files, but adding a seventh or eighth makes several files hit the throttle at once, sleep the same fixed 61 seconds, wake together, and contend for the same five-request window — turning into a hard failure with a misleading message (#14).
- **Issue:** `adminClient` in `services/bff/scripts/medplum-admin.ts` retries `/auth/login` at most three times with a fixed 61-second wait, without jitter and without reading the `Retry-After` header, and each integration `beforeAll` simply adds the exported 122-second maximum to its own budget.
- **Recommendation:** Add jitter and honor `Retry-After`; better, share one super-admin login across the suite (a `globalSetup` that writes the token to a temp file) so login attempts stop scaling with the number of test files.

## 14. The error raised after the 429 retries are exhausted points at the wrong cause

**Severity: Low** · *(cluster: admin-login retry — see also #13)*

- **User impact:** Whoever reads the CI log is sent to check whether the Medplum stack is running and whether credentials match, when the real cause is rate limiting — wasted debugging time on an already-slow failure.
- **Issue:** After three attempts still returning 429, `services/bff/scripts/medplum-admin.ts` throws the generic message `Đăng nhập siêu quản trị thất bại (HTTP 429). Stack Medplum đã chạy chưa? Thông tin đăng nhập ... không khớp`.
- **Recommendation:** Branch on status 429 and throw a dedicated message naming the login rate limit and the number of attempts and total wait already spent.

## 15. The demo banner dropped the appointment gap from its "Chưa có" list while the Scope page still lists it

**Severity: Low**

- **User impact:** The demo banner now under-reports what the product cannot do: a viewer reading the banner concludes appointment scheduling exists, while the "Phạm vi" page still lists it as missing.
- **Issue:** `apps/clinic-web/src/components/DemoBanner.tsx` changed `Chưa có: thu tiền, đặt lịch` to `Chưa có: thu tiền` in both auth modes, but the MISSING block in `Scope.tsx` still contains `khung giờ hẹn cứng`. This feature delivers remote number issuance, not fixed appointment slots, so the gap is still real. The M0-5 criterion requires banner and Scope page to agree, but the e2e assertions only check that for Zalo and reminders.
- **Recommendation:** Restore an appointment item in the banner's "Chưa có" list, and add an e2e assertion that every MISSING entry on the Scope page appears (in short form) in the banner.

## 16. `ACTION_LABEL` has no entry for `reminder-send`

**Severity: Low** · *(cluster: reminder pipeline — see also #6, #9, #10)*

- **User impact:** As soon as the sending worker starts writing that audit action, the activity log shows the raw action code instead of a Vietnamese label.
- **Issue:** `apps/clinic-web/src/format.ts` labels four of the five new audit actions; `reminder-send` is missing while `services/bff/src/audit.ts` already defines it.
- **Recommendation:** Add the `reminder-send` label alongside the other four.

## 17. `queue/labels.ts` duplicates `SPECIALTY_LABEL` and its stated rationale does not match the code

**Severity: Low**

- **User impact:** None today, but the clinic now has two label tables that can drift, so the same specialty can eventually render with different wording on different screens.
- **Issue:** The new `apps/clinic-web/src/queue/labels.ts` is justified as keeping the web app off the shared package's runtime, yet `Queue.tsx` (line 1), `PatientDetail.tsx`, and `Visit.tsx` still import `PRIORITY_LABEL, SPECIALTY_LABEL` as runtime values from `@phongmach/clinical`. The boundary actually enforced in the repo is "web does not import `@medplum/*`", which still holds. The result is a second `SPECIALTY_LABEL` (used by `RemoteRegister`) with no boundary gained, and item 2 of `verification.md` claims `Queue.tsx` is now type-only, which the code contradicts.
- **Recommendation:** Either move all web screens onto the local labels or drop the local copy and keep importing from the shared package, then correct the `verification.md` note.
