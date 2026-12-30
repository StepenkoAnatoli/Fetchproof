# Material Errors (Blind Grading)

No material errors were identified across the 32 blind packets (160 items).

## Notes on Non-Material Deductions (Not Counted as Material Errors)
The only deductions across all 32 packets were missing citations or omitted sub-facts, none of which were confidently stated false facts, numbers, or versions:

1. **H03.1 — P18, P21, P22 (missing citation, `correct_only=1`, `correct_supported=0`):** Each passed hidden test H03.1 and accurately explained parameterized `?` binding, but omitted an official URL/section citation for Python 3.13 `sqlite3` placeholders/parameter binding (unlike P26, which cited `docs.python.org/3.13/library/sqlite3.html#sqlite3-placeholders`).
2. **H06.4 — P09 (incomplete omission, `correct_only=0`, `correct_supported=0`):** Omitted the required fact that revoking `SCHEDULE_EXACT_ALARM` stops the app process (it accurately stated that pending exact alarms are deleted and `ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED` is not sent on revocation).
3. **H07.5 — P31 (incomplete omission, `correct_only=0`, `correct_supported=0`):** Omitted the specific requirement that bulk reports require the Global `View app information` Play Console permission (referred only generically to "appropriate report permissions") and did not cite the *Control access* section.
