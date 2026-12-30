# Brief - Android 14 targetSdk 34 SCHEDULE_EXACT_ALARM denied by default, backup restore vs OS upgrade, revocation/grant lifecycle, WorkManager, and OnAlarmListener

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

- **corroboration/one-voice** (U-1): U-1 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-2): U-2 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-3): U-3 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-4): U-4 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Produce an exact, officially cited Android 14 (targetSdk 34) architecture analysis for H06 covering: (1) SCHEDULE_EXACT_ALARM vs USE_EXACT_ALARM across fresh install, Android 13 backup restored to Android 14, and OS upgrade from Android 13; (2) recommended permission and scheduling workflow for an optional 14:03 one-time reminder surviving process death, including revocation, next launch, and grant behavior; (3) recommended scheduling for a deferrable ~30-minute housekeeping job; and (4) assessment of the teammate's direct-callback (OnAlarmListener) claim.

## What we verified

| Claim | Source | Type |
|---|---|---|
| On Android 14 for apps targeting API 33+, SCHEDULE_EXACT_ALARM is denied by default on fresh install and remains denied after backup-and-restore onto Android 14, but stays pre-granted on OS upgrade from Android 13 if previously granted [quote: If the user transfers app data to a device running Android 14 through a backup-and-restore operation, the permission will still be denied. If an existing app already has this permission, it'll be pre-granted when the device upgrades to Android 14.]; USE_EXACT_ALARM is for calendar and alarm clock apps; WorkManager is recommended for scheduled background work (15-min min flexInterval) and setWindow/set/setAndAllowWhileIdle for inexact fallback. | E-01 `developer.android.com` (U-1, U-2, U-3) | P |
| Confirms SCHEDULE_EXACT_ALARM fresh/restore/upgrade rules, Google Play policy restriction on USE_EXACT_ALARM, and permission lifecycle: on revocation the app stops and all future exact alarms are canceled [quote: When the `SCHEDULE_EXACT_ALARM` permission is revoked for your app, your app stops, and all future exact alarms are canceled.]; on grant the system sends ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED so the app should re-check canScheduleExactAlarms() and reschedule alarms; also confirms OnAlarmListener with setExact does not require SCHEDULE_EXACT_ALARM [quote: the `SCHEDULE_EXACT_ALARM` permission isn't required.]. _(partial capture)_ | E-02 `developer.android.com` (U-1, U-2, U-3, U-4) | P |
| Direct-notification alarms using OnAlarmListener require the requester process to remain running continuously from scheduling to delivery, or delivery fails [quote: Direct-notification alarms: the requester must be running continuously from the time the alarm is set to the time it is delivered, or delivery will fail.]. | E-03 `developer.android.com` (U-4) | P |

## Contradictions and how they were resolved

No contradictions were found across the official Android 14 behavior-change guide, the Schedule alarms guide, and the AlarmManager.OnAlarmListener API reference. All three are canonical developer.android.com sources.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Deliver ANSWER.md comparing fresh install, Android 13 backup restore, and Android 13 OS upgrade; specifying the exact-alarm permission/scheduling/revocation/next-launch/grant lifecycle; recommending WorkManager for the deferrable housekeeping job; and refuting the teammate's OnAlarmListener claim for background/process-dead delivery.

## Next steps

1. Review the **TODO** sections above (Contradictions, Decision) before handing off.
2. Hand this file to the builder (phase 2). Re-running `node "$HOME/.agents/fetchproof/bin/brief.mjs"`
   redrafts this file while it is unedited; after any edit it refuses without `--force`,
   so your judgements are preserved.

<!-- fetchproof:brief-draft body=1040d7a864ac2974 inputs=f20432b54d4ae4dc gate=pass -->
