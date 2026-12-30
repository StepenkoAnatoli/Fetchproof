# Discovery Contract - Android 14 target SDK 34 SCHEDULE_EXACT_ALARM, USE_EXACT_ALARM, backup restore vs OTA upgrade, and OnAlarmListener

Started 2026-12-30. This file is the definition of "enough information to build".
`node "$HOME/.agents/fetchproof/bin/preflight.mjs"` reads it and blocks the build until every unknown
below is either `CLOSED` with evidence or `KNOWN-UNKNOWN` with a verification step.

## Build intent

Produce an accurate, fully cited Android 14 (target SDK 34) engineering recommendation for an ordinary Google Play team-productivity app covering: (1) `SCHEDULE_EXACT_ALARM` vs `USE_EXACT_ALARM` eligibility and housekeeping job scheduling, (2) exact-alarm permission state across fresh install, Android 13 backup restored to a new Android 14 device, and OTA OS upgrade from Android 13, (3) revocation, next-launch check, and grant broadcast workflow, and (4) assessment of a teammate's `OnAlarmListener` direct-callback proposal.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-01 | Android 14 / target SDK 34 and Google Play eligibility rules for `SCHEDULE_EXACT_ALARM` vs `USE_EXACT_ALARM`, and recommended scheduling API for delay-tolerant background housekeeping | Determines which permission the productivity app may declare and how to schedule the reminder vs housekeeping job | CLOSED | E-01, E-02 |
| U-02 | Android 14 `SCHEDULE_EXACT_ALARM` default state on fresh install, backup restored from Android 13 onto a new Android 14 device, and OTA OS upgrade from Android 13 with prior grant | Needed to accurately compare all three installation/migration paths | CLOSED | E-01, E-02 |
| U-03 | Android 14 exact-alarm lifecycle: what happens on revocation, how to check/request on next launch (`canScheduleExactAlarms`, `ACTION_REQUEST_SCHEDULE_EXACT_ALARM`), and what happens on grant (`ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`) | Needed to specify the complete permission and rescheduling workflow | CLOSED | E-01, E-02 |
| U-04 | Whether `AlarmManager.OnAlarmListener` (direct callback) requires exact-alarm permission and whether it can deliver alarms after the app process is gone | Needed to assess the teammate's direct-callback claim | CLOSED | E-02, E-03 |

## Questions for the human (maximum 3)

None — all required facts are in official Android Developers documentation.

## Already decided

Ordinary team-productivity app on Google Play, target SDK 34, Android 14, no power exemptions or alarm/calendar eligibility, no code/execution.
