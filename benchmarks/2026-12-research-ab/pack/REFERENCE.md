# Separate assistant reference

Do this after freezing participant scores. Use a fresh assistant context without prior answers, key, grading, tests or participant traces. An assistant who has seen the key must start an independent context. Only hand over this page, tasks.json and prompts.json. The runner supplies the installed read-only kit and a new empty project for each task.

Use only an existing unmetered assistant session and the keyless transport with no incremental billable usage. If that is unavailable, mark reference deferred. Do not assume the $5 cap has spare funds. No paid model, Firecrawl or paid search calls for this component. Report elapsed time, any usage visible, and mark unknown costs unknown.

Run T01–T06 independently. Combine common + C + task, replacing the tool names with these commands and manual file operations. Use the same time target and source access where possible. Record differences. No shortcuts from the hidden key.

1. In each empty project run node "$FP_KIT/bin/new-project.mjs" . --topic "your short topic".
2. Run node "$FP_KIT/bin/decompose.mjs" --transport http-keyless --max-scrapes 0. Read the map, classify it and write discovery and plan using generated templates.
3. Run node "$FP_KIT/bin/research.mjs" --transport http-keyless. Preserve research/raw/.fetches.jsonl and captures. Check ledger with node "$PACK/bridge.mjs" verify from project root. Require ok and at least one success.
4. Inspect the actual pages. Update evidence findings and discovery. Run node "$FP_KIT/bin/preflight.mjs" --json. Preserve every verdict and timestamp. Only proceed on full judged PASS. If blocked, record what is unresolved. No bypass.
5. After PASS run node "$FP_KIT/bin/brief.mjs". Produce answer.json with answer and code strings. For T05 also save pagination.mjs. Never execute a submitted module outside the isolated test container.
6. Keep commands, exit statuses, contract, timestamps, ledger, gate, brief and costs under a separate reference directory. Have the runner verify evidence and grade separately. No pooling, model ranking or replacement of failed participants.
