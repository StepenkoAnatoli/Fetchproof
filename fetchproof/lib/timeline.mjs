// timeline.mjs - the derived chronological review aid, and the diagnostics log.
//
// `research/TIMELINE.md` is deliberately OUTSIDE the chain and never part of a gate
// decision: it exists so a person can read what happened in order.

import { PATHS, resolve, writeText, nowIso, appendLine, documentCommand, compareText, ownPath } from './core.mjs';
import { readCorpus, codeSpan } from './corpus.mjs';
import { printsInCommand } from './render.mjs';

/**
 * The gate records through here, so nothing else has to know where the log lives. The log is the project's own file or
 * nothing is appended (`ownPath`, ADR-0270): the commit gate appended its line through a clone's link to the file it named,
 * on every commit (the phase-2 review of the locks, round 7, 2026-11-13, F1's class); the gate goes on without the line.
 */
export function recordDiagnostic(root, event) {
  return appendLine(ownPath(root, resolve(root, PATHS.diagnostics)), JSON.stringify({ at: nowIso(), ...event }));
}

/**
 * One ledger entry in words. A fetch names its page and capture; a migration and a prior have
 * neither, and rendered as "undefined -> undefined" (found 2026-09-29) - a migration says why
 * the chain was rewritten, in its own reason or note, and a prior names its file.
 */
function detailOf(entry) {
  if (entry.op === 'fail') return `${entry.url} - ${entry.error ?? 'unknown failure'}`;
  if (entry.op === 'migration') return String(entry.reason || entry.note || 'no reason recorded').replace(/\s+/g, ' ').trim();
  if (!entry.url) return entry.raw || '-';
  return `${entry.url} -> ${entry.raw}${entry.transport ? ` (${entry.transport})` : ''}`;
}

export function buildTimeline(root, { corpus = null } = {}) {
  const snapshot = corpus ?? readCorpus(root);
  const events = [];

  for (const entry of snapshot.ledger.entries) {
    events.push({
      at: entry.at ?? '',
      kind: entry.op === 'fail' ? 'fetch failed' : entry.op,
      detail: detailOf(entry),
    });
  }
  for (const row of snapshot.evidence) {
    events.push({ at: row.retrieved, kind: 'evidence', detail: `${row.id} ${row.url}` });
  }
  for (const override of snapshot.overrides) {
    events.push({ at: override.at, kind: 'override', detail: `${override.kind} ${override.detail}`.trim() });
  }

  events.sort((a, b) => compareText(a.at, b.at));
  return events;
}

/**
 * One readable form per moment. The collector stamps a fetch with the real time it happened
 * (`nowIso(now)`; it wrote midnight of the day until rank 9 of the 2026-10-04 gap audit fixed
 * that), evidence rows carry a date, and overrides and diagnostics carry a real time - the
 * column once mixed day-precision and real-time values (found 2026-09-27). A bare day is
 * written as a date, a real time as `YYYY-MM-DD HH:MM UTC`. Sorting still uses the raw value.
 */
function when(at) {
  const text = String(at ?? '');
  if (!text) return '-';
  const m = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?Z)?$/.exec(text);
  if (!m) return text;
  if (!m[2] || (m[2] === '00' && m[3] === '00' && /T00:00:00(\.0+)?Z$/.test(text))) return m[1];
  return `${m[1]} ${m[2]}:${m[3]} UTC`;
}

/**
 * One cell of the table: text from outside - a URL as requested, a vendor's error, and a ledger entry's `at` and `op`,
 * which a hand-made, received or hostile ledger holds as any text and nothing validates - written as one line with no
 * `|` left unescaped, and as a code span where it holds a `[`, a `<` or a backtick, so that no link, image or raw HTML is
 * read in it. A failure's detail always is one (`code`): it quotes the page's own title, and `![](https://...)` in a title
 * was an image each preview of the timeline fetched (Fable's review, 2026-12-24, F-97). An error holding
 * `<?x > <!-- ?>` hid the rest of the timeline on GitHub (the class of the fresh-eyes re-review of ab08129, F1-F3); and
 * the When and What cells took `at` and `op` as they stood, beside the Detail cell's escaped form of the same text, so
 * an `op` holding a line feed and a row of its own wrote that row into the table, and an `at` holding `<?x > <!-- ?>`
 * stood raw (the phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 7).
 */
function cell(text, code = false) {
  const line = String(text).replace(/\s+/g, ' ').trim();
  return (code || /[[<`]/.test(line) ? codeSpan(line) : line).replace(/\|/g, '\\|');
}

export function renderTimeline(root, { corpus = null } = {}) {
  const snapshot = corpus ?? readCorpus(root);
  const events = buildTimeline(root, { corpus: snapshot });
  const lines = [
    '# Timeline',
    '',
    'Derived, chronological, and deliberately outside the chain: a review aid, never part',
    `of a gate decision. Regenerate with \`${documentCommand('timeline.mjs', '', { root, printsInCommand })}\`.`,
    '',
    '| When | What | Detail |',
    '|---|---|---|',
    ...events.map((e) => `| ${cell(when(e.at))} | ${cell(e.kind)} | ${cell(e.detail, e.kind === 'fetch failed')} |`),
    '',
  ];
  // The project's own file, or nothing is written (`ownPath`, ADR-0270).
  writeText(ownPath(root, resolve(root, PATHS.timeline)), `${lines.join('\n')}\n`);
  return { file: PATHS.timeline, events: events.length };
}
