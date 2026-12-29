# Owner only: grader and preregistration commitment

Do not give this ZIP to any benchmark agent or upload it where an agent can read it. Open ANSWER-KEY.md to verify each of the forty items. For the two code tasks, run hidden_tests.py on the candidate module in an offline disposable sandbox with no secrets, bounded runtime and memory. Reference implementations and their local positive/negative control test receipt are enclosed; they are not benchmark submissions.

Example (inside the sandbox): `python3.13 hidden_tests.py H03 /sandbox/importer.py`; `python3.13 hidden_tests.py H05 /sandbox/amounts.py`. Grade citations by the answer key after running the groups, and mask arm labels before reviewing. This harness does not itself grade the prose.

The separate agent-pack ZIP contains only task prompts, arm instructions and preregistration (give a worker one assigned task and its arm instructions only). Do not publish hidden fixtures or reference implementations until scoring is finished. Freeze both ZIP hashes and chosen model/provider, limits, and run count first.
