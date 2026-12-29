---
url: https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener
retrieved: 2026-12-29
command: firecrawl scrape https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: AlarmManager.OnAlarmListener  |  API reference  |  Android Developers
---
- On this page
- [Summary](https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener#summary)
  - [Public methods](https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener#public-methods)
- [Public methods](https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener#public-methods_1)
  - [onAlarm](https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener#onAlarm())


Added in [API level 24](https://developer.android.com/guide/topics/manifest/uses-sdk-element#ApiLevels)

# AlarmManager.OnAlarmListener    Stay organized with collections      Save and categorize content based on your preferences.

* * *

[Kotlin](https://developer.android.com/reference/kotlin/android/app/AlarmManager.OnAlarmListener "View this page in Kotlin") \|Java

`
public
static

interface
AlarmManager.OnAlarmListener
`

`

`

|     |
| --- |
| android.app.AlarmManager.OnAlarmListener |

* * *

Direct-notification alarms: the requester must be running continuously from the
time the alarm is set to the time it is delivered, or delivery will fail. Only
one-shot alarms can be set using this mechanism, not repeating alarms.

## Summary

| ### Public methods |
| --- |
| `<br>        abstract<br>        void` | `<br>      onAlarm()<br>`<br>Callback method that is invoked by the system when the alarm time is reached. |

## Public methods

### onAlarm

Added in [API level 24](https://developer.android.com/guide/topics/manifest/uses-sdk-element#ApiLevels)

```
public abstract void onAlarm ()
```

Callback method that is invoked by the system when the alarm time is reached.

Was this helpful?

No recommendations at this time.

Try [signing in](https://developer.android.com/reference/android/app/AlarmManager.OnAlarmListener#) to your Google account.
