---
url: https://support.google.com/googleplay/android-developer/thread/208932735/meaning-of-data-fields-given-by-google-play-store-for-app-download-install-statistics?hl=en
retrieved: 2026-12-29
command: firecrawl scrape https://support.google.com/googleplay/android-developer/thread/208932735/meaning-of-data-fields-given-by-google-play-store-for-app-download-install-statistics?hl=en --only-main-content --max-age 0 --format markdown,rawHtml --json
statusCode: 200
transport: firecrawl-cli
completeness: full
title: Meaning of data fields given by Google Play Store for app download/install statistics - Google Play Developer Community
---
[Kishore K\
\
Original Poster](https://support.google.com/profile/20775713)

Apr 1, 2023

# Meaning of data fields given by Google Play Store for app download/install statistics

I am downloading data from the Google Play Store console of my app download statistics. It has these fields:

(1) Daily Device Installs,

(2) Daily Device Uninstalls,

(3) Total User Installs,

(4) Daily User Installs,

(5) Daily User Uninstalls,

(6) Active Device Installs

There seems to be no documentation anywhere on Google for what exactly all these fields mean. So I asked ChatGPT, and this is what I got:

1. Daily Device Installs - This represents the number of times your app was installed on a device in a single day. It includes both new installations as well as re-installations.
2. Daily Device Uninstalls - This represents the number of times your app was uninstalled from a device in a single day.
3. Total User Installs - This represents the total number of unique users who have ever installed your app on their device.
4. Daily User Installs - This represents the number of new unique users who installed your app on their device in a single day.
5. Daily User Uninstalls - This represents the number of unique users who uninstalled your app from their device in a single day.
6. Active Device Installs - This represents the number of unique devices that have your app installed and have been used at least once in the last 30 days. This metric can give you an idea of how many devices are currently using your app.

I would like to know from the experts here if the definitions above are all correct, or if some are off.

A second issue: I also seem to see something weird. For all of the past 30 days, the "Total User Installs" field is always zero in my report, though the "Daily Device Install" and "Daily User Installs" are both always showing 2-digit numbers. So why is the "Total User Installs" zero for every day?

The third issue: The "Daily Device Uninstalls" field is also always zero, though the "Daily User Uninstalls" is never zero. Why this discrepancy?

The fourth issue: The "Active Device Installs" on any day should IMO be equal to "Active Device Installs" the previous day, plus "Daily Device Installs" for that day, minus "Daily Device Uninstalls" (which, like I said, is always zero) for that day. It is not even close. Even if I substitute "Daily Device Uninstalls" with "Daily User Uninstalls", the issue is still the same - it doesn't add up.

I will be really grateful for anyone who takes their precious time out to offer me some pointers to all this internally inconsistent data. Thank you!

Details

[Google Play Console](https://support.google.com/googleplay/android-developer/threads?hl=en&thread_filter=%28category%3Adevcom_google_play_console%29), [Fix an issue](https://support.google.com/googleplay/android-developer/threads?hl=en&thread_filter=%28detail%3Adevcom_specialquestion%3Adevcom_fixanissue%29)

Locked

Informational notification.

This question is locked and replying has been disabled.

Community content may not be verified or up-to-date. [Learn more](https://support.google.com/communities/answer/7424249).

All Replies

[BenMcc\
\
Diamond Product Expert\
\
PE: Play Console - Here for the fun of it!](https://support.google.com/profile/186792243)

Apr 1, 2023

Hi Kishore,

The definitions look about right but there is more to stats than just that for example device installs could just be new users, returning users, all users. Almost all of the 6 headings you have can be broken down much further.

This also answers your other questions because it all depends on how stats are configured. As an example your second issue says total users installs is 0 while device installs is more. Its possible what you are looking at is daily new users 0 because 2 are returning users while device installs could be set at all installs.

Have a look at this page [https://play.google.com/console/about/stats/](https://play.google.com/console/about/stats/) where you will also find a link to free training about the stats.

Hope this helps

Ben

[Kishore K\
\
Original Poster](https://support.google.com/profile/20775713)

Apr 2, 2023

Thank you very much again for your response, Ben. Apologies for the delayed response - I am in a different time zone (India).

Your points are quite helpful. I will try the approaches you have mentioned. A point to note here is that even if some metrics are there on the website (developer area) of the Play Store, my objective is to get them via an API to insert daily (automatically) into my own database for my own reports through my own customm interfaces. If the same metrics are not available via the API Google provides, then it means I would need to go to the Play Store website each day and do the insertions manually (I have many apps). I was hoping that there was a way to avoid that - we did not find that when we researched the stats section in the Play Console developer area. I will research that once again to see if there is something I may have missed.

Thank you again for your time, Ben. Have a good day.

[BenMcc\
\
Diamond Product Expert\
\
PE: Play Console - Here for the fun of it!](https://support.google.com/profile/186792243)

Apr 2, 2023

Hi,

You have probably seen this page in your research [Open in a new window](https://support.google.com/googleplay/android-developer/answer/6135870)[https://support.google.com/googleplay/android-developer/answer/6135870](https://support.google.com/googleplay/android-developer/answer/6135870) but yet the stats are limited in what you can get via the API. I think your best option for what you are trying to do is put analytics into your app to get what you are looking for.

Ben
