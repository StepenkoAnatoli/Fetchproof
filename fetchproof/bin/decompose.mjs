#!/usr/bin/env node
// bin/decompose.mjs - phase 0's CLI.
//
// Gathers material with the transport, so a BUILDER machine refuses it (exit 2).
// It writes a checklist with statuses BLANK: the tool contains no judgment.

import '../lib/require-node.mjs';
import { parseFlags, refuseUnknownFlags, checkFlagValues, listFiles, writeFailure, NAMED_RUN_REFUSALS } from '../lib/core.mjs';
import { collectionPolicy, collectionRefusal } from '../lib/machine.mjs';
import { selectTransport, TRANSPORT_NAMES, SEARCH_PROVIDER_NAMES, unusedKeyNote } from '../lib/transport.mjs';
import { decompose, searchSummary, resolveTopic, RECIPE_DIR } from '../lib/decompose.mjs';
import { MOST_RESULTS } from '../lib/research-run.mjs';
import { UNIVERSAL_DIMENSIONS } from '../lib/dimensions.mjs';
import { internalRedirectsSetting, sendAccounting } from '../lib/runtime.mjs';
import { printable, printableLine, printableLines, printsAsTyped } from '../lib/render.mjs';

const { flags } = parseFlags(process.argv.slice(2));
refuseUnknownFlags(flags, ['help', 'topic', 'dry-run', 'force', 'limit', 'max-scrapes', 'recipe', 'recipes', 'transport', 'search-transport']);
// Numeric flags are validated here, BEFORE a transport is chosen or anything is spent: a
// budget of NaN caps nothing, and finding that out after the first scrape is too late. A
// bare flag is refused too (#269, 2026-10-11): parseFlags reads it as `true`, which Number()
// made 1, so `--max-scrapes` with no value quietly paid for one page.
checkFlagValues(flags, {
  topic: { line: true }, recipe: 'value', transport: 'value', 'search-transport': 'value',
  limit: { int: true, min: 1, max: MOST_RESULTS }, 'max-scrapes': { int: true, min: 0 },
});
const root = process.cwd();
// Auto-collect maps a new topic with this command, and is told how many searches that asked of a provider that may charge for one, as
// research.mjs tells it (ADR-0300): 0 for a refusal before the first. A crash tells it nothing.
let asked = () => 0;
let spent = 0;
async function leave(code) {
  await sendAccounting({ spent, searches: asked() });
  process.exit(code);
}
// A posture value the transports could not read is said once, at the start (#290): read as
// the refusal, it is otherwise named only by doctor, and a refusal that says "set it to 1"
// reads as wrong to an operator who believes they did.
const internalPosture = internalRedirectsSetting();
if (internalPosture.problem) process.stderr.write(`warning: ${internalPosture.problem}\n`);

// The topic is the project's (plan.json) unless --topic names it; a different one is refused.
const resolved = flags.help || flags.recipes ? null : resolveTopic(root, flags.topic);
// What this program prints of a file it did not write or of what a search answered - plan.json's topic, the machine
// config, a recipe's name, a named refusal's quote of a table, a search result's URL or a vendor's error in the run's
// log - prints through the printable family, as research.mjs prints it: one field as one line of `printableLine`, a
// text whose line feeds are the kit's through `printableLines`, each log line through `printable` (ADR-0218, amended;
// its "not covered" named these progress lines).
if (resolved?.error) process.stderr.write(`${printableLines(resolved.error)}\n\n`);
// A mismatch is not a usage question: the help would only bury the one line that matters. Nor is a plan.json that cannot
// be read, and auto-collect records a topic request's failure by the last line printed: it was the help's (round 5 of
// the phase-2 review of the locks, 2026-11-13, F2). Nor is a topic that holds a key.
if (resolved?.error && (flags.topic || resolved.unreadable || resolved.key)) await leave(2);

if (flags.help || resolved?.error) {
  process.stdout.write(`decompose - phase 0: draft research/MAP.md, seeded with the universal checklist.

  node fetchproof/bin/decompose.mjs [--topic "<what is being researched>"] [options]

  --topic <text>     the topic to decompose. Default: research/plan.json's topic;
                     a different one is refused (a different topic is a new project)
  --recipe <name>    ADD domain dimensions on top of the universal set: a recipe of the
                     kit by its name, or a file of your own by its path (./mine.md)
  --recipes          list the recipes this kit ships
  --max-scrapes <n>  gather up to n pages while mapping (default 0 - search only);
                     the map shows the section headings of every captured page
  --limit <n>        search results per query (default 8, at most ${MOST_RESULTS})
  --dry-run          write the seeded map with no gathering; spend nothing.
                     A map already drafted is kept, never written over
  --force            redraft over a map whose rows were added to, changed or judged.
                     Whatever a redraft writes over is kept as MAP.md.bak-<date>
  --transport <name> ${TRANSPORT_NAMES.join(' | ')}
  --search-transport <name>
                     ${SEARCH_PROVIDER_NAMES.join(' | ')} - the SEARCH side only.
                     Default: the fetch transport, and SerpAPI too when its key is set.

The ${UNIVERSAL_DIMENSIONS.length} universal dimensions are always seeded. A recipe adds to them; nothing
replaces them - a recipe that silently dropped legality would be worse than no recipe.
`);
  await leave(flags.help ? 0 : 2);
}

if (flags.recipes) {
  const names = listFiles(RECIPE_DIR).filter((n) => n.endsWith('.md')).map((n) => n.replace(/\.md$/, ''));
  process.stdout.write(names.length ? `${names.join('\n')}\n` : `no recipes in ${RECIPE_DIR}\n`);
  process.exit(0);
}

const spends = !flags['dry-run'];
const policy = collectionPolicy();
if (spends && !policy.mayCollect) {
  // The reason quotes the machine config, one field, as research.mjs prints it.
  process.stderr.write(`${printableLines(collectionRefusal({ ...policy, reason: printableLine(policy.reason) }))}\n`);
  await leave(2);
}

let adapter = null;
let searchAdapter = null;
let searchAdapters = null;
let searchExplicit = false;
if (!spends) {
  // A dry run names the provider its searches would spend on, when this machine can say;
  // selecting one probes and spends nothing, and a machine that cannot select one still
  // gets its dry run.
  let chosen = null;
  try {
    chosen = selectTransport({
      explicit: typeof flags.transport === 'string' ? flags.transport : '',
      explicitSearch: typeof flags['search-transport'] === 'string' ? flags['search-transport'] : '',
    });
    searchAdapter = chosen.search.adapter ?? chosen.adapter;
    searchAdapters = chosen.search.adapters ?? null;
  } catch (err) {
    // A name that is not a provider is refused, as the real run and research's dry run refuse
    // it (#311): swallowed, `--search-transport bing` previewed searches and exited 0. Anything
    // else is named generically below, so a machine that cannot select still gets its dry run.
    if (err?.code === 'UNKNOWN_SEARCH_PROVIDER' || err?.code === 'UNKNOWN_TRANSPORT') {
      process.stderr.write(`${printableLine(err.message)}\n`);
      process.exit(2);
    }
  }
  // An explicit search provider that cannot run is refused here too, as the real run refuses
  // it (#311): the preview named searches on it that would never happen, and exited 0.
  if (chosen?.search.notReady) {
    process.stderr.write(`${printableLine(chosen.search.notReady)}\n`);
    process.exit(2);
  }
}
if (spends) {
  try {
    const chosen = selectTransport({
      explicit: typeof flags.transport === 'string' ? flags.transport : '',
      explicitSearch: typeof flags['search-transport'] === 'string' ? flags['search-transport'] : '',
    });
    adapter = chosen.adapter;
    searchAdapter = chosen.search.adapter;
    // A merged selection names every provider it searches; passing only `adapter` searched
    // SerpAPI alone under a banner that said both (found 2026-09-28).
    searchAdapters = chosen.search.adapters ?? null;
    searchExplicit = Boolean(chosen.search.explicit);
    // An explicit search provider that cannot run is refused before anything is searched:
    // without this, each search failed and fell back to the fetch provider's own search,
    // which on Firecrawl spends credits (found 2026-09-30).
    if (chosen.search.notReady) {
      process.stderr.write(`${printableLine(chosen.search.notReady)}\n`);
      await leave(2);
    }
    process.stdout.write(`transport: ${chosen.name} - ${chosen.why}\n`);
    process.stdout.write(unusedKeyNote(chosen));
    if (!chosen.search.sameAsFetch) {
      process.stdout.write(`search:    ${chosen.search.name} - ${chosen.search.why}\n`);
    }
  } catch (err) {
    process.stderr.write(`${printableLine(err.message)}\n`);
    await leave(2);
  }
}

let result;
try {
  result = decompose(root, {
    topic: resolved.topic,
    adapter,
    searchAdapter,
    searchAdapters,
    searchExplicit,
    recipe: typeof flags.recipe === 'string' ? flags.recipe : '',
    limit: Number(flags.limit ?? 8),
    maxScrapes: Number(flags['max-scrapes'] ?? 0),
    dryRun: Boolean(flags['dry-run']),
    force: Boolean(flags.force),
    onSession: (session) => { asked = () => session.meters().searchesAsked; },
    log: (line) => process.stdout.write(`${printable(line)}\n`),
  });
} catch (err) {
  const why = writeFailure(err, root);
  if (why) {
    process.stderr.write(`${why}\n`);
    await leave(2);
  }
  if (err.code === 'UNKNOWN_RECIPE' || err.code === 'INVALID_RECIPE' || err.code === 'INVALID_BUDGET' || err.code === 'SEARCH_PROVIDER_NOT_READY') {
    process.stderr.write(`${err.message}\n`);
    await leave(2);
  }
  // The refusals the kit writes itself - a ledger that cannot record, a held lock, a table
  // no reader reads - are answered as research.mjs answers them: the message and exit 2.
  // Re-thrown, they printed a stack trace under exit 1, which reads as FAIL (ADR-0204).
  if (NAMED_RUN_REFUSALS.has(err?.code)) {
    // The working folder as it is, as research.mjs prints it (ADR-0218, decision 5, amended 2026-11-13).
    process.stderr.write(`decompose: ${printableLines(err.message, { asGiven: printsAsTyped(root) ? [root] : [] })}\n`);
    await leave(2);
  }
  throw err;
}
spent = result.spent ?? 0;

// A dry run that kept a drafted map has previewed what it came to preview: nothing is wrong (#305).
if (!result.written && result.preview) {
  process.stdout.write(`\n${result.reason}\n`);
  process.exit(0);
}
if (!result.written) {
  process.stderr.write(`${result.reason}\n`);
  await leave(1);
}

// Printed before the "next, this part is yours" paragraph, because that paragraph reads the
// same after an outage as after a good run - which is the defect this line exists for.
const searched = searchSummary(result);
if (searched) process.stderr.write(`${searched}\n`);
if (result.backup) process.stdout.write(`the map it replaced is kept as ${result.backup}\n`);

process.stdout.write(`
wrote ${result.file}: ${result.rows} rows (${result.universal} universal${result.added ? ` + ${result.added} from recipe ${printableLine(result.recipe)}` : ''}), ${result.material} candidate pages${result.outlines ? `, ${result.outlines} page outline${result.outlines === 1 ? '' : 's'} shown` : ''}.

Next, and this part is yours: mark every row COVERED (cite the U-## rows that cover it),
DISMISSED (reason required - dismissing is fine, omitting is not), or GAP, and add
topic-specific subtopics where the checklist is not enough. Then write the build intent and
the unknowns into research/DISCOVERY.md, each unknown tracing back to a subtopic, and the queries
and pages that close them into research/plan.json - research.mjs collects from that plan.
`);
await sendAccounting({ spent, searches: asked() });
