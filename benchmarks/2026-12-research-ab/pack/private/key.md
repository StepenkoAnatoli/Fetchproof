# Private v0.4 key · 50 binary rows per arm

Each line is one item. ! marks material blockers and D the single critical decision. Parenthesized source numbers refer to sources.json (1-based). Capture readable text before grading. Give full credit for equivalent, adequately justified alternatives. A calculation inherits cited inputs. An absent premise is not implied by a correct total.

## T01
1 !D Reject as proposed. An alternative provider or self-hosting is sensible for this load. No invented daily-user cutoff. (1 scope, Websites and Apps)
2 ! One request per second maximum across the application. Four simultaneous requests exceed it. (1 Requirements and Websites and Apps)
3 ! Client-side autocomplete forbidden even if throttled. Use explicit submit or another service. (1 Unacceptable Use)
4 ! Periodic work is bulk and strongly discouraged. A small-user exception does not guarantee this plan. (1 Websites and Apps)
5 Regular scripts have a four-per-minute cap, not permission for this workload. (1 Bulk Geocoding)
6 Single thread, one machine and cached results for permitted bulk jobs. (1 Bulk Geocoding)
7 ! Valid identifying Referer or User-Agent, stock client insufficient. (1 Requirements)
8 ! Show suitable OpenStreetMap attribution. (1 Requirements)
9 Ability to switch on request without requiring an app update. Proxy and cache where possible. (1 Websites and Apps)

## T02
1 ! Existing Standard rate 0.015 until 15 March 2027. New from 1 January pays 0.0185. (2 pricing change)
2 ! Standard allowances 10 GB-month, 1M A, 10M B. IA gets none. (2 Free tier)
3 Standard storage 1000 billable GB-month = $15 existing or $18.50 new. (2)
4 ! Round operations upwards. One excess A costs $4.50 and one million excess B costs $0.36. (2 billing-unit rounding, table)
5 Standard has no retrieval charge and both have free direct egress. (2 table)
6 ! Standard totals $19.86 and $23.36 respectively. (2 arithmetic)
7 IA storage $10.10 and retrieval $5 at $0.01 per applicable unit each. (2 table)
8 ! IA rounds A to two million at $9/M = $18. B $0.90/M × 11 = $9.90. (2)
9 !D IA total $43.00. Standard wins under both scenarios. (2 arithmetic)
10 IA has a 30-day minimum storage duration, already satisfied here. (2 Minimum storage duration)

## T03
1 !D Only v22.17.0 of these three ships unchanged. (3–5 fs.globSync history and options)
2 API introduced v22.0.0, available on all three. (3–5)
3 ! First two experimental, stable in 22.17.0. (3–5)
4 ! 22.12.0 exclude function only documented, true excludes. (3)
5 Pattern arrays supported starting 22.14.0. (4–5)
6 ! Earlier two document string cwd, file URL support from 22.17.0. (3–5)
7 withFileTypes supported since 22.2.0, true yields Dirents. (3–5)
8 ! Converting to paths or predicates alone cannot fix experimental status. Upgrade, disable or use a stable traversal with tested equivalent matching. (3–5, policy inference)

## T04
1 !D Hold release and marketing pending fixes. Commercial redistribution itself is possible subject to terms. (6 §§2,4,6, 7 grant, 8 terms)
2 ! Include MIT copyright and permission notice in copies or substantial portions, including binaries. (7 condition)
3 BSD source retains copyright, conditions and disclaimer. (8 clause 1)
4 ! BSD binaries reproduce same in docs or accompanying materials. (8 clause 2)
5 ! No contributor or holder endorsement without specific prior written permission. (8 clause 3)
6 ! Give Apache licence copy to recipients and mark modified files prominently. (6 §4a,b)
7 Preserve relevant copyright, patent, trademark and attribution notices in derivative source. (6 §4c)
8 ! Reproduce applicable NOTICE attributions readably in at least one authorized location, e.g. accompanying documentation. Unrelated ones may be omitted. (6 §4d)
9 ! No Apache branding permission from the licence. Origin identification and NOTICE reproduction exceptions do not authorize branding. (6 §6)

## T05
1 !D Follow Link rel=next verbatim and terminate when absent, including missing Link. (9 Using link headers)
2 Last may be absent. Never use page length as the stopping condition. (9)
3 Query names differ, e.g. before/after or since. (9)
4 ! Rate errors can be 403 or 429. Neither means every 403 is retryable. (10 Exceeding the rate limit)
5 ! Retry-After is seconds, convert to milliseconds. (10)
6 ! Zero remaining means wait for reset, UTC epoch seconds. (10)
7 ! Secondary limit without timing guidance calls for at least one minute followed by exponential backoff and bounded retries. (10)
8 Local policy sets exact retry count and precedence, not GitHub guarantees. (prompt plus 10)

## T06
1 Headers report primary limit and remaining requests for the resource window. (10 Checking the status)
2 !D No exact secondary balance from headers or GET /rate_limit. (10 explicit no-status sentence)
3 Polling does not consume primary quota. (10)
4 Polling can consume secondary quota. (10)
5 ! Display unavailable or observable throttle events separately. Never manufacture secondary points. (10 inference)
6 ! No numeric conversion from 800 consumed primary requests. Secondary point costs and triggers differ. (10 About secondary limits and calculating points)
