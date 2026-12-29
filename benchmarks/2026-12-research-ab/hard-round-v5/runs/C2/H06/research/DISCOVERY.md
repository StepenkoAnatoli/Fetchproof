# Discovery Contract - Android 14 Exact Reminders (H06)

Started 2026-12-30.

## Build intent

Produce an exact, officially cited Android 14 (targetSdk 34) architecture analysis for H06 covering: (1) SCHEDULE_EXACT_ALARM vs USE_EXACT_ALARM across fresh install, Android 13 backup restored to Android 14, and OS upgrade from Android 13; (2) recommended permission and scheduling workflow for an optional 14:03 one-time reminder surviving process death, including revocation, next launch, and grant behavior; (3) recommended scheduling for a deferrable ~30-minute housekeeping job; and (4) assessment of the teammate's direct-callback (OnAlarmListener) claim.

## Unknowns

| ID | Unknown | Why it blocks the build | Status | Evidence |
|---|---|---|---|---|
| U-1 | On Android 14 targeting SDK 34 (ordinary Play app), how does SCHEDULE_EXACT_ALARM behave on fresh install, Android 13 backup restored to a new Android 14 device, and OS upgrade from Android 13 with prior grant? And why is USE_EXACT_ALARM disallowed? | Determines exact permission state across all three install/migration paths | CLOSED | E-01, E-02 |
| U-2 | Recommended permission/scheduling workflow for optional 14:03 exact reminder surviving process death, and exact behavior on revocation, next launch, and grant (including ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED) | Determines resilient alarm scheduling and permission lifecycle handling | CLOSED | E-01, E-02 |
| U-3 | Recommended scheduling mechanism for a background housekeeping job tolerating ~30 minutes delay | Avoids misusing exact alarms for deferrable work | CLOSED | E-01, E-02 |
| U-4 | Does a direct callback (AlarmManager.OnAlarmListener) avoid needing SCHEDULE_EXACT_ALARM, and can it promise exact delivery while the app process is not running? | Directly assesses teammate's design claim | CLOSED | E-02, E-03 |

## Questions for the human (maximum 3)

None.

## Already decided

No code or execution; cite official Android documentation.
