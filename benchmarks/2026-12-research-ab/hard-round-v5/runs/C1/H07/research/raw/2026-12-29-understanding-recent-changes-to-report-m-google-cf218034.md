---
url: https://support.google.com/googleplay/android-developer/answer/9419939?hl=en
retrieved: 2026-12-29
command: firecrawl scrape https://support.google.com/googleplay/android-developer/answer/9419939?hl=en --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: Understanding recent changes to report metrics - Play Console Help
---
# Understanding recent changes to report metrics

As of July 2019, we made major updates to our metrics to make your stats more comprehensive and useful. The changes give you a broader set of options when configuring your reports.

The changes impact all User and Device metrics and may affect the way you set up and understand your reports. Use the table below to learn how you can map the old metric names to new metric configurations to generate reports that are compatible with your previous data.

You can find out more about these updates on the [Android Developers site](https://android-developers.googleblog.com/2019/07/make-stronger-decisions-with-new-google-play.html).

**Tip:** Remember to click **Save report** if you want to regularly revisit these statistics.

| Old metric name | New metric configuration | Notes |
| --- | --- | --- |
| Installs by user | Users > User acquisitions > New users |  |
| Uninstalls by user | Users > User loss > All users | You may notice an increase as we can now more accurately pinpoint when a user becomes inactive and if a user is lost more than once in a day.<br>**Tip:** For directly comparable total numbers, select **Loss mechanism** as your dimension and look at “Uninstalls.” |
| Installs on active devices | Devices > Active devices | You may see an increase as we are using a greater number of signals to generate a more accurate measure. |
| Installs by device | Devices > Device acquisition > New devices |  |
| Uninstalls by device | Devices > Lost devices > All devices | You may notice an increase as we can more accurately identify when devices become inactive and if a device is lost more than once in a day. |
| Updates by device | Devices > Device updates |  |
| Install events | Devices > Install events |  |
| Uninstall events | Devices > Uninstall events | There may be an increase as we can more accurately identify when users become inactive |

## Frequently asked questions

Why are we making this change?

I regularly check the current (pre-July 2019) data and it's an important part of my workflow. What should I do?

Is my old data going to change?

Is there a counterpart in the new paradigm for all metrics that existed previously?

What’s the difference between events, actives, and uniques?

Will the metrics be changing in any of the downloadable and/or programmatically-accessible reports?

Are there any metrics that are non-combinable?

Are there a few basic reports that you’d suggest configuring and saving?

Are saved reports viewable across all my Play Console account users?

Is everything available from day one?

## Was this helpful?

How can we improve it?
