# ADR-0185 - A render's folder is made by the transport and holds the browser's profile

- **Date:** 2026-10-19
- **Status:** superseded in part by ADR-0188 (a killed browser is waited for 3 s, no longer, so the child no longer waits for its exit before removing the folder; a folder still held is tried again by the transport before later renders and at exit; the tree kill was measured and set aside; the folder, its two removals and the rejected sweep stand); amended by ADR-0297 (decision 4: `removeRetrying` removes by `removeTree`)
- **Area:** `fetchproof/lib/browser-transport.mjs` (`renderGuarded`),
  `fetchproof/lib/browser-guard.mjs` (`makeRenderFolder`, `renderThroughGuard`),
  `fetchproof/lib/core.mjs` (`removeRetrying`)
- **Defect:** break-test of the 2026-10-19 review, finding B1
- **Freeze (ADR-0117):** a bug fix. The browser is given one more Chromium flag; no command,
  flag, config key or check of the kit's is added.

## Context

The guard child (ADR-0118) launched Chromium without `--user-data-dir`, and had it write its net
log (ADR-0137) to a private `fp-netlog-` folder that the child removed in its own `finally`.

The break-test found both left behind in the temp folder:

- After one suite run, the suite's private TEMP held 8 `HeadlessChrome<pid><n>` folders
  (52 KB to 6.3 MB) and one `fp-netlog-*` folder. The operator's real `%TEMP%` held 1841
  `HeadlessChrome*` folders (656 MB) and 72 `fp-netlog-*` folders, in steps of 8 for each hour a
  suite ran. Production renders leave them the same way.
- `fp-netlog-*`: when the transport kills the guard child at `guardChildTimeout`, the child's
  `finally` never runs.
- `HeadlessChrome*`: the report's direct control saw none after a clean exit, and put them down
  to browsers killed at a deadline. Re-checked for this ADR with one direct run at a time on the
  operator's PC (Chrome stable, the transport's flags, TEMP an empty folder). A clean exit
  (code 0) also left `HeadlessChrome<n>` holding `first_party_sets.db` and its `-journal`
  (52 KB). With `--user-data-dir` given, no `HeadlessChrome*` folder appeared; Chrome left the
  given folder in place at exit, and it could be removed 160-210 ms after the exit.

These are external facts about Chromium, observed on one machine; Chromium's documentation was
not consulted. The decision below does not rest on them: whatever Chromium does with its own
temporary profile, it is not asked to make one.

## Decision

1. **One folder per render.** `makeRenderFolder()` makes `fp-render-` and six characters under
   `tempBase()` (the same base the net log used). The browser's profile is `<folder>/profile`,
   given as `--user-data-dir`, and the net log is `<folder>/net-log.json`. Both flags go after
   the guard's flags and before `--dump-dom <url>`. A folder that cannot be made means neither
   flag: the browser runs on a profile of its own choosing and without a net log, as before
   (status not observed). A render is never refused for it.
2. **The transport makes it, and removes it.** `renderGuarded` makes the folder before it
   spawns the guard child, passes it as the job's `folder`, and removes it once spawnSync
   returns, in a `finally`. That covers a child that ended normally, one killed at
   `guardChildTimeout`, and one killed by anything else. Because the parent made the folder, it
   knows the path without hearing from the child, so a SIGKILL of the child loses nothing.
   The child accepts a `folder` only if it is an absolute path named `fp-render-...`;
   otherwise, and when it is run without one, it makes its own.
3. **The child removes it too**, in the `finally` where it removed the net-log folder, after
   the guard has closed. The transport's removal after it is then a no-op.
4. **Removal is retried, and never fails anything.** `removeRetrying(dir)` in `core.mjs` uses
   `rmSync(dir, { recursive: true, force: true })`.
   - It tries again on EPERM, EBUSY or EACCES on Windows, and on ENOTEMPTY anywhere (a helper
     wrote one more file while the folder was being emptied).
   - It waits 25 ms, doubling each time, up to 6 more tries: about 1.6 s.
   - It returns false and leaves the folder when the folder will not go, and never throws.
     A render's result, and the collection's, are the same whether or not its folder went.

## Alternatives rejected

- **The child tells the parent its paths.** The parent runs the child under spawnSync, which
  returns only when the child is gone, so a path would have to be written to a side file. That
  file is itself a leftover after a SIGKILL. A parent that makes the folder needs no message.
- **Sweep old `HeadlessChrome*`, `fp-netlog-*` or `fp-render-*` folders from the temp folder.**
  The temp folder is shared. A sweep by name could remove a folder that another process, or
  another render running at the same moment, is using. The 1841 existing folders are the
  operator's to remove; the CHANGELOG names the command.
- **`fs.rmSync`'s own `maxRetries`.** Its retry codes and backoff are Node's. They were not
  checked on Node 24 for this decision, and an injected `rm` and `sleep` cannot test them.
  `renameRetrying` (break-test PR #182) is the precedent for a loop of the kit's own.
- **Pointing the browser's TEMP into the render's folder.** A direct, unproxied run also left
  `chrome_chrome_url_fetcher_<pid>_<n>` in TEMP. Through the guard, the browser's service
  traffic is dropped (ADR-0124), and none was found in the suite's TEMP or the real one. It
  would change the environment of every render for a leftover not seen in use.
- **The parent kills the browser's process tree when it gives up on the child.** That would
  stop an orphaned browser from holding its folder (see Consequences), but it is a separate
  change to how renders are stopped, with its own LIVE runs. Not part of this fix.

## Consequences

- A render no longer adds a `HeadlessChrome*` or `fp-netlog-*` folder to the temp folder. While
  it runs, it has one `fp-render-*` folder, and that folder goes when the render ends.
- On Windows, a browser killed at the deadline did not stop at once on the operator's PC:
  `child.kill()` returned true, and 11 Chrome processes were still alive about 3 s later. The
  exit came 6 to 7.5 s after the kill. The child waits for the exit before it removes the folder, so
  this costs time, not a leftover.
- A guard child killed by the transport leaves its browser running: the browser is its own
  process group on POSIX, and Windows does not kill a process tree. On Windows that browser
  holds its profile, so the transport's removal can fail after its 1.6 s and leave part of an
  `fp-render-*` folder. On POSIX the removal succeeds, but a browser still running can write
  into a profile path again. This happens only after a render ran past
  `2 x timeout + 10 s`, and is less than before, when every render left a folder.
- The parent makes the folder under its own `tempBase()`, not under the TEMP of the `env` it
  passes to the child. The child's own fallback uses the child's.

## Trigger that would reopen this

- A Chromium release that refuses or ignores `--user-data-dir` in headless mode.
- A LIVE run that still finds `HeadlessChrome*` in the suite's TEMP.
- Partly removed `fp-render-*` folders seen in the temp folder in normal use. Killing the
  browser's process tree is then the next step.

## Amendment, 2026-12-25 - what a page has the browser save or store stays in the folder, and is bounded

Fable's review, 2026-12-24, F-64. The profile this decision gives the browser said nothing of downloads, and Chromium
saves a page's file in the user's own Downloads folder whatever profile it runs on. So a page that went on to an
attachment left a file there, under the name its server gave. A page that was itself a file left the browser waiting for
a page until its deadline, and the run said "did not finish rendering". And nothing bounded what a page stores in the
profile: IndexedDB took 1 GiB in one render, all the probe asked for.

1. **The profile refuses every download** (`makeProfile`). Its `Default/Preferences` set `download_restrictions` to 3, which
   the DownloadRestrictions policy names "Block all downloads", and name a download folder beside the profile, for a
   browser that reads only that.
2. **Without that profile nothing is rendered** (`EPROFILE`). This replaces decision 1's "A render is never refused for
   it": a temp folder that takes no folder had left the browser on a profile of its own, and its downloads the user's.
3. **A render whose folder passes 512 MiB is ended** (`EFBIG`). The guard child looks once a second. The pages rendered for
   this amendment left 6 to 11 MB.
4. **A page that is a file ends its render and is named** (`EDOWNLOAD`). Headless Chromium says on stderr that it gave the
   page's load up, "Page load failed: net::ERR_ABORTED", within a second of the request, and then waits for a page until it
   is killed. The guard child takes the page's answer from the net log, which can lag some seconds, and ends the render. A
   body that is not text is refused in ADR-0105's words, which stand. Any other is called a download, by its type and its
   attachment header, and the refusal names the keyless route, which reads the response.

Run with Chrome 154 and Edge 154 on Windows 11, headless, on pages of the probe's own at 127.0.0.1. A navigation, a click, a
frame, a blob, a window and a print saved nothing, and those pages were captured. An attachment, a ZIP, a CSV, an endless
file, a redirect to one, and text/plain that holds a NUL were named some seconds after they were asked for.

Pinned with a stand-in browser in `test/browser-guard.test.mjs` and `test/browser-transport.test.mjs`, and by a LIVE test,
which looks at the profile with the stand-in before a real browser is given one.

Rejected:

- **The download folder alone** (the review's fix). The file is then written while the page runs, up to the bound.
- **DownloadRestrictions as a policy.** A policy is the machine's own, and would reach the user's own browser.
- **`Browser.setDownloadBehavior` over DevTools.** A second connection to the browser, for what a file says.
- **A list of the types Chromium saves.** It goes stale, and then ends the render of a page that a later Chromium shows. A
  file known by its bytes alone is on no list. The browser's own word covers both.

Consequences: a page that has the browser store more than the bound in one render is refused. Where a Chromium says
that line in other words, a file takes the whole deadline, as before. Chrome 154 prints a page that sent it a file and
then sometimes stays until it is killed: 5 of 18 renders on this profile, 9 of 12 on the old one. Such a page is kept,
as partial, as it was. A policy of the machine on downloads outranks a profile's preferences, and a browser with a temp
folder of its own, as one packaged as a snap has, sees neither the profile nor the log (neither was tried). The two
refusals are new: the freeze (ADR-0117) is lifted for them by the owner's decision of 2026-12-24
(`fetchproof-audit-rest-owner-decisions.md`). Revisit when a Chromium saves a page's file on this profile.

## Amendment, 2026-12-27 - a browser that ends by itself on a page that is a file

Chrome does not always wait after it gave a file up: at times it prints an empty document and ends, before the guard child has
read the answer from the log. The transport then said of a CSV that "it may be a file", and read an HTML attachment as an empty
page. Two of four Linux legs of CI met it in one run, on code that had passed all four that morning. The LIVE test found it.

The transport now reads `Content-Disposition: attachment` of the page asked for in the finished log as well, and refuses it in
the same words as when the child ended the render. A file of a type that is not text keeps ADR-0105's words. A page that moved
itself to a file is judged as before. A file with no attachment header, which the browser gave up by its type, keeps the older
words in that case: the log does not say that it was given up.

Rejected: a test that takes either wording. The reader would still be told less than the log holds.
