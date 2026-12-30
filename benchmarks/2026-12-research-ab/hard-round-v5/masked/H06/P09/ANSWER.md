# H06: Android 14 (Target SDK 34) Exact Reminders Analysis

## 1. Permission Eligibility & Comparison of Install/Upgrade Scenarios

Because this is an ordinary team-productivity app on Google Play targeting SDK 34 (Android 14) with no power allowlist exemption, platform signature, privileged status, or alarm-clock/calendar eligibility:
- It **must not** declare `USE_EXACT_ALARM` (which is restricted by Google Play policy to alarm clock/timer and calendar apps).
  - Source: [Schedule exact alarms are denied by default — Calendar and alarm clock apps should declare USE_EXACT_ALARM](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#calendar-alarm-clock); [Schedule alarms — Set an exact alarm](https://developer.android.com/develop/background-work/services/alarms#exact).
- It must declare **`SCHEDULE_EXACT_ALARM`** in its manifest. On Android 14 for apps targeting API 33+, its initial grant state differs across the three scenarios:
  1. **Fresh install on Android 14**: **Denied by default** (`canScheduleExactAlarms()` returns `false`).
  2. **Android 13 backup restored onto a new Android 14 device**: **Denied by default** — transferring app data to an Android 14 device via backup-and-restore does **not** carry over the grant.
  3. **OS upgrade from Android 13 with previously granted access**: **Pre-granted / retained** — if the existing app already held `SCHEDULE_EXACT_ALARM` before the OS upgrade, it remains granted after upgrading to Android 14.
  - Source: [Schedule exact alarms are denied by default (intro & Affected apps)](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#affected-apps); [Schedule alarms — Set an exact alarm](https://developer.android.com/develop/background-work/services/alarms#exact).

## 2. Recommended Permission & Scheduling Workflow

### A. Time-Critical One-Time Reminder (14:03, Surviving Process Death)
1. **Persist reminder state** (target timestamp, ID, metadata) in local storage so it can be rescheduled after permission grants or reboots.
2. **Check access before every exact schedule**: Call `AlarmManager.canScheduleExactAlarms()`. Calling `setExact(PendingIntent)`, `setExactAndAllowWhileIdle(PendingIntent)`, or `setAlarmClock(PendingIntent)` without permission throws `SecurityException`.
   - Source: [Schedule exact alarms are denied by default (intro & Migration steps)](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration).
3. **If granted**: Schedule using a **`PendingIntent`** (which survives app process termination) with `AlarmManager.setExactAndAllowWhileIdle(RTC_WAKEUP, triggerAtMillis, pendingIntent)` so it fires near 14:03 even if the device enters Doze (note: Doze still throttles frequent `setExactAndAllowWhileIdle` dispatches; if strict Doze-bypassing user-visible alarm-clock behavior is required, `setAlarmClock()` is never adjusted by the OS).
   - Source: [Schedule alarms — Set an exact alarm](https://developer.android.com/develop/background-work/services/alarms#exact); [AlarmManager API reference — setExactAndAllowWhileIdle](https://developer.android.com/reference/android/app/AlarmManager#setExactAndAllowWhileIdle(int,%20long,%20android.app.PendingIntent)).
4. **If denied**: Explain in-app why exact reminder access is needed, then send the user to **Alarms & reminders** settings via `Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)` with the app's package URI (`package:<packageName>`). Re-check `canScheduleExactAlarms()` in `onResume()`. If the user declines, **gracefully degrade** (e.g., use inexact `setWindow()` with a minimum 10-minute window or `setAndAllowWhileIdle()`).
   - Source: [Schedule exact alarms are denied by default — Migration steps & Gracefully degrade](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration); [Schedule alarms — Ask users to grant the SCHEDULE_EXACT_ALARM permission](https://developer.android.com/develop/background-work/services/alarms#using-schedule-exact-permission).

### B. Background Housekeeping Job (~30-Minute Delay Tolerance)
- Do **not** use exact alarms or [redacted] this job on `SCHEDULE_EXACT_ALARM`. Use **`WorkManager`** (which supports persistent, deferrable background work with flexible intervals / 15-minute minimum flexInterval), or an inexact alarm (`setWindow()` / `setAndAllowWhileIdle()`) if clock-based triggering is needed.
  - Source: [Schedule exact alarms are denied by default — Use cases that might not require exact alarms](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#use-cases); [Schedule alarms — System resource consumption](https://developer.android.com/develop/background-work/services/alarms#exact).

### C. Revocation, Next Launch, and Grant Handling
- **On revocation**: Both the user (via Settings → Special app access → Alarms & reminders) and the system can revoke `SCHEDULE_EXACT_ALARM`. When revoked, the system **deletes all pending exact alarms** scheduled via `setExact(PendingIntent)`, `setExactAndAllowWhileIdle(PendingIntent)`, and `setAlarmClock(PendingIntent)`. Crucially, **`ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` is NOT sent on revocation**.
  - Source: [AlarmManager API reference — ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED](https://developer.android.com/reference/android/app/AlarmManager#ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED).
- **On next launch (and `onResume()`)**: Re-check `canScheduleExactAlarms()`. Never assume a prior `true` remains valid across the app lifecycle. If `false`, update UI state, avoid exact-alarm calls (preventing `SecurityException`), and apply the inexact fallback or re-prompt when the user creates/edits a time-critical reminder.
  - Source: [Schedule exact alarms are denied by default — Migration steps](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration); [Schedule alarms — Using the SCHEDULE_EXACT_ALARM permission](https://developer.android.com/develop/background-work/services/alarms#using-schedule-exact-permission).
- **On grant**: The system sends the foreground broadcast **`AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`** to both manifest and runtime receivers (and allows starting a foreground service). The receiver must **re-verify `canScheduleExactAlarms()`** (in case the user immediately revoked it again) and then **reschedule** all persisted pending exact reminders (analogous to `ACTION_BOOT_COMPLETED`).
  - Source: [AlarmManager API reference — ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED](https://developer.android.com/reference/android/app/AlarmManager#ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED); [Schedule alarms — Using the SCHEDULE_EXACT_ALARM permission](https://developer.android.com/develop/background-work/services/alarms#using-schedule-exact-permission).

## 3. Assessment of Teammate's Direct-Callback (`OnAlarmListener`) Proposal

The teammate is **partially right about permissions on Android 14, but wrong about delivery while the app isn't running — the design fails the requirement**:
- **Permission (true on Android 14)**: Scheduling an exact alarm via a direct callback (`AlarmManager.setExact(int, long, String, AlarmManager.OnAlarmListener, Handler)`) does **not** require `SCHEDULE_EXACT_ALARM` on Android 14 (it was required on Android 12–13, but not on Android 14+).
  - Source: [Schedule alarms — Set an exact alarm (Note)](https://developer.android.com/develop/background-work/services/alarms#exact); [AlarmManager API reference — setExact(int, long, String, OnAlarmListener, Handler)](https://developer.android.com/reference/android/app/AlarmManager#setExact(int,%20long,%20java.lang.String,%20android.app.AlarmManager.OnAlarmListener,%20android.os.Handler)).
- **Delivery after process death (false — disqualifying)**: `AlarmManager.OnAlarmListener` is an **in-process direct callback**. The requester must remain running continuously from the time the alarm is set until delivery, or delivery fails. Listener-based alarms may be canceled whenever the calling process has no active components (`Activity`, `Service`, `ContentProvider`), and specifically starting with **Android 14 (`Build.VERSION_CODES.UPSIDE_DOWN_CAKE`), the system explicitly drops any alarms set via `setExact(..., OnAlarmListener, ...)` when the calling app goes out of lifecycle**. To fire at 14:03 after the app process is gone, a `PendingIntent`-based API (requiring `SCHEDULE_EXACT_ALARM`) is mandatory.
  - Source: [AlarmManager API reference — AlarmManager.OnAlarmListener & setExact(int, long, String, OnAlarmListener, Handler)](https://developer.android.com/reference/android/app/AlarmManager#setExact(int,%20long,%20java.lang.String,%20android.app.AlarmManager.OnAlarmListener,%20android.os.Handler)).

## 4. Material Unknowns

- OEM-specific background execution restrictions beyond stock Android 14 (e.g., aggressive manufacturer task killers) are outside official AOSP/Android documentation and can still affect background delivery in the field.
