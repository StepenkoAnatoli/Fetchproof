# H06: Android 14 Exact Reminders (Target SDK 34)

## 1. Permission State Across the Three Install / Migration Scenarios

Because this is an ordinary team-productivity app distributed on Google Play (targeting SDK 34, running on Android 14, with no power allowlist exemption and no alarm/calendar-app eligibility), it **cannot** use `USE_EXACT_ALARM` (which is restricted by Google Play policy to calendar and alarm clock apps) and must declare **`SCHEDULE_EXACT_ALARM`** ([`https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#calendar-alarm-clock`](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#calendar-alarm-clock), section *Calendar and alarm clock apps should declare USE_EXACT_ALARM*; and [`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule), section *Declare the appropriate exact alarm permission*).

| Scenario (Android 14, target SDK 34) | `SCHEDULE_EXACT_ALARM` State | Citation |
|---|---|---|
| **Fresh install** on Android 14 | **Denied by default** (not pre-granted to newly installed apps targeting API 33+) | [`https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#affected-apps`](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#affected-apps) (*Affected apps*); [`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule) (*Declare the appropriate exact alarm permission*) |
| **Android 13 backup restored** onto a new Android 14 device | **Denied** on the new Android 14 device (permission is not carried over by backup-and-restore) | [`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule) (*Declare the appropriate exact alarm permission*) |
| **OS upgrade (OTA) from Android 13** to Android 14 with previously granted access | **Pre-granted / preserved** (existing granted permission carries across the OS upgrade) | [`https://developer.android.com/about/versions/14/changes/schedule-exact-alarms`](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms) (intro); [`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule) (*Declare the appropriate exact alarm permission*) |

---

## 2. Recommended Permission & Scheduling Workflow

### Separate the Two Workloads
1. **User-scheduled 14:03 one-time time-critical reminder**:
   - Declare `android.permission.SCHEDULE_EXACT_ALARM` in the manifest (never `USE_EXACT_ALARM`).
   - Schedule with a **`PendingIntent`-based** exact alarm API — specifically **`AlarmManager.setExactAndAllowWhileIdle()`** (or `setExact()` if Doze delay is acceptable, though `setExactAndAllowWhileIdle()` is recommended for time-critical user-facing reminders that must fire even in low-power idle modes, subject to Android Doze throttling limits) targeting a manifest `BroadcastReceiver` so it delivers even after the app process is gone ([`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule), section *Ways to set an exact alarm*).
   - Persist pending reminder metadata (e.g., in Room/DataStore) so reminders can be recreated if permission is revoked and later re-granted (or after reboot).
2. **Background housekeeping job (~30-minute delay tolerance, no hard deadline)**:
   - **Do NOT use an exact alarm** (and do not request `SCHEDULE_EXACT_ALARM` for it).
   - Use **`WorkManager`** (e.g., `PeriodicWorkRequest` with a `flexInterval` ≥ 15 minutes, or one-time `WorkRequest`), which is Android's recommended API for deferrable/delay-tolerant scheduled background work ([`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule), section *Use cases* / *Schedule alarms*).

### Lifecycle: Revocation, Next Launch, and Grant
- **On revocation** (by the user in Settings or by the system):
  - **The app process stops**, and **all future exact alarms scheduled by the app are canceled** ([`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule), section *Using the `SCHEDULE_EXACT_ALARM` permission*).
  - Because the process is stopped on revocation, the value of `AlarmManager.canScheduleExactAlarms()` remains valid for the entire lifetime of a running process, and no `ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` broadcast is sent on revocation.
- **On next launch (and before any exact-alarm call)**:
  - Always check `AlarmManager.canScheduleExactAlarms()` before calling `setExact()` or `setExactAndAllowWhileIdle()` — calling them without the permission throws **`SecurityException`** ([`https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration`](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration), section *Migration steps to continue using exact alarms*).
  - If `false`, explain in-app why exact reminder timing needs **Alarms & reminders** access, then launch `Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM` with the app's package URI (`package:<your.package>`).
  - Re-check `canScheduleExactAlarms()` in `onResume()`. If the user still declines, **gracefully degrade** (e.g., fall back to an inexact alarm such as `setWindow()` with a ≥10-minute window or `setAndAllowWhileIdle()`, and inform the user that 14:03 timing may be approximate) ([`https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#gracefully-degrade`](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#gracefully-degrade), section *Gracefully degrade on permission denial*).
- **On grant**:
  - The system sends the foreground broadcast **`AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`** ([`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule), section *Using the `SCHEDULE_EXACT_ALARM` permission*; and [`https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration`](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration)).
  - Implement a `BroadcastReceiver` for this action that (1) re-confirms `canScheduleExactAlarms()` is `true` (guarding against a rapid grant-then-revoke race) and (2) reschedules any persisted future reminders (such as the 14:03 reminder).

---

## 3. Assessment of the Teammate's Direct-Callback (`OnAlarmListener`) Proposal

The teammate's claim is **partially true on permission, but fatally false on delivery after process death — so the design does NOT meet the requirement**:

1. **Permission part — TRUE**: Setting an exact alarm with an `AlarmManager.OnAlarmListener` direct callback (e.g., `setExact(..., OnAlarmListener, Handler)` or `setExactAndAllowWhileIdle(..., Executor, OnAlarmListener)`) **does not require `SCHEDULE_EXACT_ALARM`** ([`https://developer.android.com/develop/background-work/services/alarms/schedule`](https://developer.android.com/develop/background-work/services/alarms/schedule), Note under *Declare the appropriate exact alarm permission*).
2. **Delivery while the app isn't running — FALSE**:
   - `AlarmManager.OnAlarmListener` is documented as: *"Direct-notification alarms: **the requester must be running continuously from the time the alarm is set to the time it is delivered, or delivery will fail.**"* ([`https://developer.android.com/reference/android/app/AlarmManager`](https://developer.android.com/reference/android/app/AlarmManager), summary for `AlarmManager.OnAlarmListener`).
   - Furthermore, the `setExact` / `setExactAndAllowWhileIdle` listener overloads state that **listener-based alarms may be canceled by Android whenever the calling process no longer has any running components** (`Activity`, `Service`, or `ContentProvider`), and explicitly instruct: *"If you need to receive the alarm even after that, use the PendingIntent based APIs."* ([`https://developer.android.com/reference/android/app/AlarmManager`](https://developer.android.com/reference/android/app/AlarmManager), `setExactAndAllowWhileIdle` listener overload).
3. **Verdict**: Because the 14:03 reminder must fire **even after the app process is gone**, `OnAlarmListener` cannot be used. You must use a `PendingIntent`-based exact alarm with `SCHEDULE_EXACT_ALARM`.

## Material Unknowns
- None. All behaviors are explicitly documented in official Android 14 / API 34 documentation.
