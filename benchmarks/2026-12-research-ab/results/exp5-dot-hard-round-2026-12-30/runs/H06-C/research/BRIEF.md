# Brief - Android 14 target SDK 34 exact one-time reminder permission and process death

Reviewed by: agent

**This is the phase-1 to phase-2 handoff.** **Gate: PASS.** The configured research checks passed. Disclosed known unknowns
and gate warnings still apply; PASS does not establish that every claim is correct.

**Gate warnings from this evaluation: 4.**

These findings apply to the whole corpus at the time of this evaluation. Re-run
preflight after edits; this list is not a fresh evaluation of the resulting document.

- **corroboration/one-voice** (U-2): U-2 cites 3 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-3): U-3 cites 3 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-4): U-4 cites 3 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself
- **corroboration/one-voice** (U-5): U-5 cites 2 rows and all are android.com - a second reading of one source, which catches a misreading and not a source that is wrong about itself

Whoever you are - another agent, a different model, or a person - read this file
first. You should not need to re-research anything to start work. If something
here is not enough to build from, say which fact is missing rather than guessing
it: that is a phase-1 gap to close, not a phase-2 judgment call.

## Intent

Recommend an Android 14 target SDK 34 Google Play productivity-app reminder architecture for one optional time-critical 14:03 reminder surviving process death (device stays on; no force-stop; no exemptions), plus delay-tolerant housekeeping. Account for fresh install, restore, upgrade and permission changes; assess direct callbacks and communicate system limitations.

## What we verified

| Claim | Source | Type |
|---|---|---|
| Android 14 denies special exact access for new installs of ordinary target-33+ apps and restored backups; retains pre-existing grants on OS upgrade. Check before scheduling, request via system settings, check onResume and handle grant broadcast. [quote: the permission will still be denied.] | E-01 `developer.android.com` (U-1, U-2) | P |
| PendingIntent-based exact alarms can work when app isn't running; use setExactAndAllowWhileIdle for genuinely time-critical work, not housekeeping. User or system revocation stops app and cancels future exact alarms; recheck and reschedule on grant. [quote: your app stops, and all future exact alarms are canceled.] _(partial capture)_ | E-02 `developer.android.com` (U-1, U-2, U-3, U-4, U-5) | P |
| Google Play policy restricts USE_EXACT_ALARM to apps whose core user-facing function requires precise timing, such as dedicated alarms, timers or calendars; ordinary productivity app should use user-granted SCHEDULE_EXACT_ALARM. [quote: Apps that request this restricted permission are subject to review] _(partial capture)_ | E-04 `support.google.com` (U-1) | P |
| PendingIntent RTC_WAKEUP alarm survives app lifecycle with exact-while-idle method subject to throttling/reordering. The direct setExact listener is lifecycle-bound; Android 14 explicitly drops it out of lifecycle. [quote: explicitly drop any alarms set via this API when the calling app goes out of lifecycle.] | E-06 `developer.android.com` (U-2, U-3, U-5) | P |
| Posting a non-exempt notification separately requires POST_NOTIFICATIONS runtime permission. The capture redirects from Views to the official Compose equivalent; retain notice. [quote: Android 13 (API level 33) and higher supports a runtime permission] _(partial capture)_ | E-07 `developer.android.com` (U-3) | P |
| WorkManager is recommended for durable, deferrable, non-alarm work after app exit and restart; use constraints and accept power-aware delay. [quote: the user navigates off a screen, the app exits, or the device restarts.] | E-03 `developer.android.com` (U-4) | P |
| WorkManager period specifies minimum interval between repeats, not a deadline; flex windows, constraints, system optimizations and delays apply. [quote: The interval period is defined as the minimum time between repetitions.] | E-05 `developer.android.com` (U-4) | P |

## Contradictions and how they were resolved

The Android scheduling guide says the direct setExact listener is exempt from special access. The API reference specifies that on Android 14 the listener alarm is dropped outside the caller lifecycle; this is complementary, not disagreement. The restricted automatic permission and the broad user-granted permission have the same exact capability but different eligibility and lifecycle. Android 14 change guidance specifically distinguishes new installs, restores, and upgrades. The API's idle throttling qualifies general guide wording about nearly precise delivery: no absolute guarantee. Play policy corroborates permission eligibility, but U-2 through U-5 rely on Android's own official documentation, not independent experimental corroboration. Partial captures cover the cited sections; three pages redirected, and one listener page failed, but the AlarmManager reference covers the decisive listener semantics.

## Known unknowns

None. No unknown is declared KNOWN-UNKNOWN.

## Decision

Choose user-granted SCHEDULE_EXACT_ALARM only for the optional precise user reminder. Persist reminder intent before checking special access; request settings access only when needed and recheck on resume and on grant receiver. Schedule a PendingIntent broadcast using RTC_WAKEUP and setExactAndAllowWhileIdle after the check, retain state across process death and reconcile future, elapsed and duplicate records. On denial/revocation disclose no exact guarantee; choose explicit inexact fallback or leave unscheduled, and offer re-enable. Check separately for notification runtime permission. Do not use USE_EXACT_ALARM or a direct callback for this app's process-death requirement. WorkManager handles delay-tolerant housekeeping, not exact deadlines. The first deliverable is a design answer only; no Android implementation or execution is authorized.

## Next steps

1. Hand off this reviewed, evidence-backed design. No code or device test undertaken.
2. If implementation is later authorized, verify on target-device permission transitions, process death and Doze with consent and clearly state timing limits.

<!-- fetchproof:brief-draft body=eb4a136e24c18f3c inputs=aac914e19b2517d5 gate=pass -->
