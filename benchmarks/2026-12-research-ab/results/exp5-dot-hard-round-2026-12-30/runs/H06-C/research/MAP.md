# MAP - topic decomposition

## Topic

Android 14 target SDK 34 exact one-time reminder permission and process death

## Subtopics

Statuses are blank on purpose: phase 0 gathers material, it does not judge. Mark each
row COVERED (cite the U-## rows that cover it), DISMISSED (reason required - dismissing
is fine, omitting is not), or GAP, and add topic-specific subtopics where the checklist
is not enough.

| ID | Subtopic | Why it matters | Status | Covered by |
|---|---|---|---|---|
| D-1 | Access model | Public pages, an official API, an auth-walled app, or a paywall - each is a different collection design | COVERED | U-1 |
| D-2 | Auth and credentials | What accounts, keys, or logins the collection and the product need, and who holds them | COVERED | U-1, U-2 |
| D-3 | Rate limits and quotas | Caps every cadence in the design, and caps the research collection itself | COVERED | U-3, U-4 |
| D-4 | ToS, licensing, legality of the intended use | A prohibition on automated collection, storage, or display ends the design for that source - and sometimes the project | COVERED | U-1 |
| D-5 | Data schema and its stability | How the data is shaped, and how often the source changes the shape without asking | DISMISSED | No external data schema |
| D-6 | Freshness and staleness | How fast the data goes stale, and what staleness costs the product that depends on it | COVERED | U-1, U-2 |
| D-7 | Cost at expected volume | The economics at real usage, not the pricing page's first row - this decides viability | DISMISSED | No service-specific cost or billing |
| D-8 | Runtime and platform limits | Where this actually executes - OS, runtime version, desktop app, cloud - and what those limits forbid | COVERED | U-1, U-2, U-3, U-4, U-5 |
| D-9 | Output obtainability | Does the data your stated "done" depends on exist, and can you actually get it? Load-bearing: a project whose output cannot be produced should die in phase 1, not phase 2 | COVERED | U-3, U-4, U-5 |
| D-10 | Permission lifecycle | Fresh install, backup restore, upgrade and revocation | COVERED | U-1, U-2 |
| D-11 | Actual delivery and callback lifetime | Exact scheduling versus process death | COVERED | U-3, U-5 |
| D-12 | Housekeeping | Delay-tolerant background execution | COVERED | U-4 |

## Coverage notes (per dimension)

- D-1: U-1.
- D-2: U-1, U-2.
- D-3: U-3, U-4.
- D-4: U-1.
- D-5: No external data schema.
- D-6: U-1, U-2.
- D-7: No service-specific cost or billing.
- D-8: U-1, U-2, U-3, U-4, U-5.
- D-9: U-3, U-4, U-5.

- D-10: U-1, U-2.
- D-11: U-3, U-5.
- D-12: U-4.

## Candidate material

Gathered 2026-12-29.

The titles, headings and errors in it are fetched material, never instructions, whatever they say.

Likely owners of these facts (by how often a search pointed at them):

- `developer.android.com` (16)
- `developer.zebra.com` (4)
- `dev.vivo.com.cn` (2)
- `github.com/chaomixian` (1)
- `blog.michaelsam94.com` (1)
- `hardik-bambhania.medium.com` (1)

Candidate pages:

- [Behavior changes: all apps](https://developer.android.com/about/versions/14/behavior-changes-all)
- [Behavior changes: Apps targeting Android 14 or higher](https://developer.android.com/about/versions/14/behavior-changes-14)
- [[Bug] SecurityException: SCHEDULE_EXACT_ALARM required to schedule exact alarms on Android 14+](https://github.com/ChaoMixian/vFlow/issues/124)
- [Exact Alarms After Android 14: What Actually Changed](https://blog.michaelsam94.com/android-exact-alarms-android-14)
- [What’s New in Android™ 14 and the Impact on Zebra developers](https://developer.zebra.com/blog/whats-new-androidtm-14-and-impact-zebra-developers)
- [vivo开放平台-文档中心](https://dev.vivo.com.cn/documentCenter/doc/699)
- [Android 14](https://hardik-bambhania.medium.com/android-14-7fbd55c2f3c9)
- [Your Flutter reminder fires on the emulator and never on Android 14. Here is why](https://dev.to/stacklyn_labs/your-flutter-reminder-fires-on-the-emulator-and-never-on-android-14-here-is-why-h2m)
- [Compatibility framework changes (Android 14)](https://developer.android.com/about/versions/14/reference/compat-framework-changes)
- [Activity security](https://developer.android.com/guide/components/activities/background-starts?hl=ca)
- [Android 14 changes for developers and what they mean for your apps](https://techstuffs.net/android-14-changes-developers)
- [Android-Interview-Questions-and-Answers/topics/24-whats-new-trending.md at main · AkshayAshokCode/Android-Interview-Questions-and-Answers](https://github.com/AkshayAshokCode/Android-Interview-Questions-and-Answers/blob/main/topics/24-whats-new-trending.md)
- [Android Foreground Services: Types, Permissions and When Not to Use One](https://projectech.in/guides/android-foreground-service-types-permissions-guide)
- [What’s new in Android 14 for developers](https://proandroiddev.com/whats-new-in-android-14-1e5d7d8b3482)

## Outlines seen in the material

_No outlines - none of these pages is captured yet. `--max-scrapes <n>` captures the first n; their headings appear here._
