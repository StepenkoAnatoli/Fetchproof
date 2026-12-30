# Brief - Android 14 target SDK 34 SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, backup restore vs OTA upgrade, and OnAlarmListener

_Auto-drafted 2026-12-29 by `bin/brief.mjs` from the corpus. Sections marked **TODO**
require the reviewing agent's judgement; everything else is assembled from evidence already
in `research/`. While a **TODO** remains, this brief is **not reviewed** and the
handoff is **not approved** - a structurally valid corpus, a reviewed one, and an
approved handoff are three different states._

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/one-voice** (U-01): U-01 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-02): U-02 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-03): U-03 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-04): U-04 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an accurate, fully cited Android 14 (target SDK 34) engineering recommendation for an ordinary Google Play team-productivity app covering: (1) `SCHEDULE_EXACT_ALARM` vs `USE_EXACT_ALARM` eligibility and housekeeping job scheduling, (2) exact-alarm permission state across fresh install, Android 13 backup restored to a new Android 14 device, and OTA OS upgrade from Android 13, (3) revocation, next-launch check, and grant broadcast workflow, and (4) assessment of a teammate's `OnAlarmListener` direct-callback proposal.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Establishes for Android 14 / target SDK 33+: (1) `SCHEDULE_EXACT_ALARM` is denied by default for most newly installed apps unless exempt/pre-granted or calendar/alarm clock; (2) `USE_EXACT_ALARM` is restricted to calendar and alarm clock apps under Google Play policy; (3) Calling `setExact()`, `setExactAndAllowWhileIdle()`, or `setAlarmClock()` without permission throws `SecurityException`; (4) Migration workflow: check `canScheduleExactAlarms()`, request via `ACTION_REQUEST_SCHEDULE_EXACT_ALARM` with package name, re-check in `onResume()`, listen for `ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` on grant, and gracefully degrade (e.g. `setWindow()`) if denied. | E-01 `developer.android.com` (U-01, U-02, U-03) | P |
| Establishes: (1) Under "Declare the appropriate exact alarm permission", `SCHEDULE_EXACT_ALARM` is denied on fresh install and denied when app data is transferred via backup-and-restore from Android 13 to a new Android 14 device, but is pre-granted on OS upgrade to Android 14 if already held; (2) Under the Note in the same section, exact alarms set via `OnAlarmListener` do NOT require `SCHEDULE_EXACT_ALARM`; (3) Under "Using the SCHEDULE_EXACT_ALARM permission", when revoked the app stops and all future exact alarms are canceled (so `canScheduleExactAlarms()` stays valid for the process lifecycle), and on grant the system sends `ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` where the receiver should re-verify `canScheduleExactAlarms()` and reschedule; (4) Recommends `WorkManager` for delay-tolerant scheduled background work and `setExactAndAllowWhileIdle()` for user-facing time-critical reminders. _(partial capture)_ | E-02 `developer.android.com` (U-01, U-02, U-03, U-04) | P |
| Establishes under `AlarmManager.OnAlarmListener` and `setExact`/`setExactAndAllowWhileIdle` listener overloads: direct-notification `OnAlarmListener` alarms require the calling process to run continuously until delivery (or delivery fails) and may be canceled by Android whenever the process no longer has running components (`Activity`, `Service`, `ContentProvider`); apps needing delivery after components/process finish must use `PendingIntent`-based APIs. | E-03 `developer.android.com` (U-04) | P |

## Contradictions and how they were resolved

No contradictions were found across the Android 14 exact-alarms behavior change doc (E-01), the Schedule alarms guide (E-02), and the `AlarmManager` API reference (E-03). All three are authoritative first-party `developer.android.com` sources (single vendor voice, appropriate for Android OS API contracts) and agree on default denial, backup-restore vs. OTA upgrade behavior, revocation/grant lifecycle, and the `OnAlarmListener` permission exception vs. process-lifetime limitation.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver `ANSWER.md` with the comparison of fresh install, Android 13 backup restore to Android 14, and Android 13→14 OTA upgrade; the recommended permission (`SCHEDULE_EXACT_ALARM`, not `USE_EXACT_ALARM`) and scheduling workflow (PendingIntent-based `setExactAndAllowWhileIdle()` for the 14:03 reminder, `WorkManager` for the 30-minute housekeeping job, plus revocation/next-launch/grant handling); and a two-part assessment of the teammate's `OnAlarmListener` claim. Code and execution are out of scope.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=8361b9d80bc26f5f inputs=977d8d4199ee2f76 gate=pass -->
