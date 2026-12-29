# MAP - topic decomposition

## Topic

Android 14 targetSdk 34 SCHEDULE_EXACT_ALARM denied by default, backup restore vs OS upgrade, revocation/grant lifecycle, WorkManager, and OnAlarmListener

## Subtopics

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public official Android developer documentation | DISMISSED | Documentation-only architectural review |
| D-2 | Auth and credentials | App permission model (SCHEDULE_EXACT_ALARM vs USE_EXACT_ALARM) | COVERED | U-1, U-2 |
| D-3 | Rate limits and quotas | Alarm / background execution quotas and Doze limits | COVERED | U-2, U-3 |
| D-4 | ToS, licensing, legality of the intended use | Google Play policy restricting USE_EXACT_ALARM to calendar/alarm apps | COVERED | U-1 |
| D-5 | Data schema and its stability | AlarmManager API contracts (PendingIntent vs OnAlarmListener, broadcasts) | COVERED | U-2, U-4 |
| D-6 | Freshness and staleness | Android 14 (API 34) specific behavior changes | COVERED | U-1, U-2 |
| D-7 | Cost at expected volume | Usage economics | DISMISSED | No cloud billing involved |
| D-8 | Runtime and platform limits | Fresh install vs backup restore vs OS upgrade; process death; revocation behavior | COVERED | U-1, U-2, U-3, U-4 |
| D-9 | Output obtainability | Official Android 14 behavior-change and AlarmManager docs | COVERED | U-1, U-2, U-3, U-4 |

## Coverage notes (per dimension)

- D-2..D-6, D-8, D-9: Covered by U-1 through U-4.
- D-1, D-7: Dismissed for this documentation-only Android architecture assessment.
