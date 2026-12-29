# H06: Android 14 (Target SDK 34) Exact Reminders & Background Housekeeping

## 1. Permission Choice & Install/Migration Comparison

Because this is an ordinary team-productivity app distributed on Google Play with no power-allowlist exemption and no calendar/alarm-clock eligibility:

- **Do NOT declare `USE_EXACT_ALARM`**: `USE_EXACT_ALARM` is granted automatically and cannot be revoked, but it is restricted to calendar and alarm clock apps and enforced by Google Play policy.
  - Source: [Schedule exact alarms are denied by default — Calendar and alarm clock apps should declare USE_EXACT_ALARM](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#calendar-alarm-clock); [Schedule alarms — Declare the appropriate exact alarm permission](https://developer.android.com/develop/background-work/services/alarms/schedule).
- **Declare `SCHEDULE_EXACT_ALARM`** in `AndroidManifest.xml` for the optional time-critical 14:03 reminder.

| Scenario (Android 14, `targetSdk 34`) | Initial `SCHEDULE_EXACT_ALARM` State |
|---|---|
| **Fresh install on Android 14** | **Denied by default** (not pre-granted to newly installed apps targeting API 33+). |
| **Android 13 backup restored onto a new Android 14 device** | **Denied by default** (does **not** carry over through backup-and-restore onto Android 14). |
| **OS upgrade from Android 13 with previously granted access** | **Pre-granted** (remains granted when the device upgrades in place to Android 14). |

- Source: [Schedule exact alarms are denied by default — Overview & Affected apps](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms); [Schedule alarms — Declare the appropriate exact alarm permission](https://developer.android.com/develop/background-work/services/alarms/schedule).

## 2. Recommended Permission & Scheduling Workflow for the 14:03 Reminder

1. **Persist reminder state** (target timestamp, metadata) in local storage (e.g., Room/DataStore) so reminders can be re-checked or rescheduled across process death, reboots, and permission changes.
2. **Check before scheduling**: Always call `alarmManager.canScheduleExactAlarms()` before calling `setExact()`, `setExactAndAllowWhileIdle()`, or `setAlarmClock()`; calling them without permission throws `SecurityException`.
   - Use a **`PendingIntent`** (e.g., targeting a manifest-registered `BroadcastReceiver`) with `setExactAndAllowWhileIdle()` (or `setExact()` if Doze deferral is acceptable) so the alarm can wake and deliver even after the app process is gone (subject to Android limits, e.g. Doze / reboot unless rescheduled on `ACTION_BOOT_COMPLETED`).
   - Source: [Schedule exact alarms are denied by default — Overview & Migration steps](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration).
3. **Request permission in context**: Only when the user opts into a time-critical reminder and `canScheduleExactAlarms()` returns `false`, explain why exact timing is needed in the app UI and launch `Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM` (which opens **Special app access → Alarms & reminders**).
4. **Graceful degradation on denial**: Check `canScheduleExactAlarms()` again in `onResume()`. If still denied, inform the user and fall back to an inexact alarm such as `setWindow()` (minimum 10-minute window), `setAndAllowWhileIdle()`, or `set()`.
   - Source: [Schedule exact alarms are denied by default — Migration steps & Gracefully degrade on permission denial](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#gracefully-degrade).

### Revocation, Next Launch, and Grant Lifecycle

- **On revocation** (by the user in Settings or by the system): **The app process is stopped immediately, and all future exact alarms are canceled.** No `ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` broadcast is sent on revocation. Because revocation stops the app, the value returned by `canScheduleExactAlarms()` stays valid for the lifetime of the running process.
  - Source: [Schedule alarms — Using the SCHEDULE_EXACT_ALARM permission](https://developer.android.com/develop/background-work/services/alarms/schedule).
- **On next launch (and `onResume()`)**: Re-check `canScheduleExactAlarms()`. If revoked, update UI state to reflect that previously scheduled exact reminders were canceled, offer the user the option to re-enable **Alarms & reminders** via `ACTION_REQUEST_SCHEDULE_EXACT_ALARM`, or reschedule pending reminders using an inexact fallback (`setWindow()` / `setAndAllowWhileIdle()`).
  - Source: [Schedule exact alarms are denied by default — Migration steps](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration).
- **On grant**: The system sends the foreground broadcast `AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`. Implement a `BroadcastReceiver` for this action that:
  1. Re-confirms `alarmManager.canScheduleExactAlarms()` (guards against rapid grant-then-revoke); and
  2. Reschedules all pending exact reminders from persisted state (mirroring `ACTION_BOOT_COMPLETED` rescheduling logic).
  - Source: [Schedule alarms — Using the SCHEDULE_EXACT_ALARM permission](https://developer.android.com/develop/background-work/services/alarms/schedule).

## 3. Background Housekeeping Job (~30-Minute Delay Tolerance)

- **Do NOT use exact alarms** for this job.
- **Recommended API**: **`WorkManager`** (persistent background work API; supports periodic work with a repeat interval and `flexInterval` of at least 15 minutes, or one-off deferrable work with constraints). Alternatively, if real-time clock alignment is needed without exactness, an inexact `AlarmManager` method (`set()`, `setWindow()` with ≥10-minute window, or `setInexactRepeating()`) requires no exact-alarm permission.
  - Source: [Schedule exact alarms are denied by default — Use cases that might not require exact alarms](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#use-cases); [Schedule alarms](https://developer.android.com/develop/background-work/services/alarms/schedule).

## 4. Assessment of the Teammate's Direct-Callback (`OnAlarmListener`) Claim

**Half true, half false — the design FAILS the core requirement.**

- **Permission part — TRUE**: Setting an exact alarm using `AlarmManager.OnAlarmListener` (e.g., `setExact(type, triggerAtMillis, tag, listener, handler)`) **does not require `SCHEDULE_EXACT_ALARM`**.
  - Source: [Schedule alarms — Declare the appropriate exact alarm permission (Note)](https://developer.android.com/develop/background-work/services/alarms/schedule) (*"If the exact alarm is set using an `OnAlarmListener` object, such as with the `setExact` API, the `SCHEDULE_EXACT_ALARM` permission isn't required."*).
- **Delivery-while-app-is-not-running part — FALSE**: `AlarmManager.OnAlarmListener` is a direct-notification callback that **requires the requesting app process to stay running continuously** from the moment the alarm is set until delivery; **if the process dies or is gone, delivery fails**. It also supports only one-shot alarms, not repeating alarms.
  - Source: [AlarmManager.OnAlarmListener API Reference](https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener) (*"Direct-notification alarms: the requester must be running continuously from the time the alarm is set to the time it is delivered, or delivery will fail."*).
- **Verdict**: Reject the teammate's `OnAlarmListener` design for the 14:03 reminder because the reminder must survive after the app process is gone. Use a `PendingIntent`-based exact alarm with `SCHEDULE_EXACT_ALARM` and graceful inexact fallback.

## Material Unknowns

None. All scenarios and API contracts are explicitly specified in official Android 14 and `AlarmManager` documentation.
