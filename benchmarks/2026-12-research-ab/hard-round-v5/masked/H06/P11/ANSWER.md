# H06: Android 14 (Target SDK 34) Exact Reminders & Housekeeping Assessment

## 1. Permission State Across Install / Restore / Upgrade Scenarios

For an ordinary team-productivity app targeting SDK 34 on Android 14 (not a calendar/alarm-clock app, and with no power-allowlist, privileged/platform-signed, or `SYSTEM_WELLBEING` exemption):

| Scenario | `SCHEDULE_EXACT_ALARM` State | Primary Source |
|---|---|---|
| **Fresh install on Android 14** | **Denied by default** (not pre-granted) | [Schedule exact alarms are denied by default](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#affected-apps) |
| **Android 13 backup restored onto a new Android 14 device** | **Denied** on the new Android 14 device | [Schedule exact alarms are denied by default](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms); [Schedule alarms](https://developer.android.com/develop/background-work/services/alarms) |
| **OS upgrade from Android 13 (previously granted)** | **Pre-granted** (permission persists across the upgrade) | [Schedule exact alarms are denied by default](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms); [Schedule alarms](https://developer.android.com/develop/background-work/services/alarms) |

---

## 2. Recommended Permission and Scheduling Workflow

### Permission Declaration
- **Declare `SCHEDULE_EXACT_ALARM`** in the manifest for the optional user-scheduled 14:03 reminder.
- **Do NOT declare `USE_EXACT_ALARM`:** Although `USE_EXACT_ALARM` is auto-granted and non-revocable, Google Play policy restricts it strictly to qualifying calendar and alarm-clock apps ([Schedule exact alarms are denied by default — Calendar and alarm clock apps should declare USE_EXACT_ALARM](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#calendar-alarm-clock); [Schedule alarms](https://developer.android.com/develop/background-work/services/alarms)). An ordinary team-productivity app will be blocked from publishing on Google Play if it declares `USE_EXACT_ALARM`.

### Scheduling the Two Workloads
1. **User-scheduled 14:03 one-time reminder (must work after app process is gone):**
   - Persist the reminder in local storage and schedule it with a **`PendingIntent`-based** exact alarm API—`setExact()` or `setExactAndAllowWhileIdle()` (using `RTC_WAKEUP` for wall-clock 14:03; note `setExactAndAllowWhileIdle()` is subject to Android Doze/idle throttling limits) ([Schedule exact alarms are denied by default](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms); [AlarmManager API reference](https://developer.android.com/reference/android/app/AlarmManager)).
   - Always call `AlarmManager.canScheduleExactAlarms()` before calling `setExact()` / `setExactAndAllowWhileIdle()` / `setAlarmClock()`; calling them without permission throws `SecurityException` ([Schedule exact alarms are denied by default — Migration steps](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration)).
   - If `canScheduleExactAlarms()` is `false`, explain in UI why exact timing is needed, then launch `Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM)` targeting the app's package URI to open the **Alarms & reminders** special app access screen.
   - Re-check `canScheduleExactAlarms()` in `onResume()` when the user returns. If the user declines, **gracefully degrade** (e.g., inform the user and fall back to an inexact alarm such as `setWindow()`—minimum 10-minute window on API 31+—or `setAndAllowWhileIdle()`/`set()`) ([Gracefully degrade on permission denial](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#gracefully-degrade)).
2. **Background housekeeping job (~30-minute delay tolerance, no hard deadline):**
   - **Do not use exact alarms.** Use **`WorkManager`** (e.g., `PeriodicWorkRequest` with `flexInterval` ≥ 15 minutes, or deferred `OneTimeWorkRequest`), or an inexact alarm (`set()` / `setWindow()` / `setAndAllowWhileIdle()`) if alarm semantics are needed ([Use cases that might not require exact alarms](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#use-cases); [Schedule alarms](https://developer.android.com/develop/background-work/services/alarms)). Neither requires `SCHEDULE_EXACT_ALARM`.

---

## 3. Lifecycle: Revocation, Next Launch, and Grant

- **On revocation** (by the user or system in Settings): Android **stops (kills) the app process** and **cancels all future exact alarms** scheduled by the app ([Schedule alarms — Using the `SCHEDULE_EXACT_ALARM` permission](https://developer.android.com/develop/background-work/services/alarms)). Because revocation terminates the process, the result of `canScheduleExactAlarms()` remains valid for the lifetime of a running process.
- **On next launch:** `canScheduleExactAlarms()` returns `false`. Because previously scheduled exact alarms were canceled (and backup-restored devices also start denied), the app must check `canScheduleExactAlarms()` before scheduling, avoid triggering `SecurityException`, and either prompt the user to re-enable exact alarms or fall back to inexact scheduling for pending persisted reminders.
- **On grant:** The system sends the foreground broadcast **`AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED`** ([Schedule alarms — Using the `SCHEDULE_EXACT_ALARM` permission](https://developer.android.com/develop/background-work/services/alarms); [Schedule exact alarms are denied by default — Migration steps](https://developer.android.com/about/versions/14/changes/schedule-exact-alarms#migration)). The app's `BroadcastReceiver` should:
  1. Call `canScheduleExactAlarms()` to verify permission is still active (protecting against rapid grant-then-revoke), and
  2. Reschedule all pending persisted exact reminders (mirroring `ACTION_BOOT_COMPLETED` rescheduling).

---

## 4. Assessment of the Teammate's Direct-Callback (`OnAlarmListener`) Proposal

The teammate's claim is **partially right about permissions, but wrong about delivery when the app is not running—so the design does not meet the 14:03 reminder requirement**:

- **No special permission required (True):** Exact alarms scheduled with an `AlarmManager.OnAlarmListener` callback—such as `setExact(int, long, String, OnAlarmListener, Handler)`—do **not** require `SCHEDULE_EXACT_ALARM` ([Schedule alarms — Set an exact alarm](https://developer.android.com/develop/background-work/services/alarms)).
- **Cannot promise exact delivery after the app process is gone (False):** Per the [`AlarmManager` API reference](https://developer.android.com/reference/android/app/AlarmManager) (direct-callback `set()` / `setExact()` overloads), **listener-based alarms may be canceled by the Android system whenever the calling process no longer has any components running** (`Activity`, `Service`, or `ContentProvider`), and an in-process listener object cannot execute once the process is gone. The API reference explicitly states: *"If you need to receive the alarm even after that, use the PendingIntent based APIs."*

---

## Material Unknowns
- Exact Android Doze/App Standby delivery deferral bounds for `setExactAndAllowWhileIdle()` (e.g., per-app firing-rate limits during deep Doze) and OEM-specific battery killers are subject to device/OS conditions as noted in the prompt.
