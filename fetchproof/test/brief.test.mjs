// The brief's shape has one owner (ADR-0014): the renderer writes its headings FROM the
// definition, and the audit reads the judged sections THROUGH it.

import { test, describe, assert, makePassingProject, corrupt, fs, path } from './harness.mjs';
import { PATHS, resolve, readText, writeText } from '../lib/core.mjs';
import { runPreflight } from '../lib/preflight.mjs';
import { readCorpus } from '../lib/corpus.mjs';
import {
  draftStamp,
  BRIEF_SECTIONS, JUDGED_SECTIONS, BRIEF_FILE_MARKER, TODO_MARK,
  briefState, briefSection, judgedSection, renderBrief,
} from '../lib/brief.mjs';
// `sameAsDrafted` is read off the module where it is tested, so this file still loads on a kit
// without it and each test fails there for its own reason.
import * as briefModule from '../lib/brief.mjs';

describe('brief');

test('failed verification qualifies CLOSED claims even when their citation or capture is missing', () => {
  for (const missing of ['citation', 'capture']) {
    const dir = makePassingProject();
    if (missing === 'citation') {
      corrupt(dir, PATHS.discovery, (text) => text.replace('E-01:', 'E-99:'));
    } else {
      fs.rmSync(resolve(dir, readCorpus(dir).evidence[0].raw));
    }
    const verdict = runPreflight(dir, { env: {} });
    assert.equal(verdict.pass, false, `${missing} must fail the real gate`);
    renderBrief(dir, { verdict });
    const section = briefSection(readText(resolve(dir, PATHS.brief)), 'verified');
    assert.match(section, /declared CLOSED claims/i, 'the section must identify declarations rather than successful verification');
    assert.match(section, /verification has not succeeded/i);
    assert.match(section, missing === 'citation' ? /E-99/ : /1,000 credits/, 'retain the claimed closure for review');
  }
});

test('an unevaluated brief does not present declared closures as successful verification', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const section = briefSection(readText(resolve(dir, PATHS.brief)), 'verified');
  assert.match(section, /declared CLOSED claims/i);
  assert.match(section, /verification has not been evaluated/i);
  assert.match(section, /10 requests per minute/, 'the draft still contains the claim to review');
});

// A structural PASS can retain a disclosed gap; the handoff must not turn it into closure.
test('a passing brief retains a known unknown without claiming every unknown is closed', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => `${text.trimEnd()}\n| U-2 | What is the private account quota? | Sets the production budget | KNOWN-UNKNOWN | E-01 does not establish the private quota. Day one: log in and inspect the account quota. |\n`);
  const verdict = runPreflight(dir, { env: {} });
  assert.equal(verdict.pass, true);
  renderBrief(dir, { verdict });
  const brief = readText(resolve(dir, PATHS.brief));
  assert.match(brief, /Gate: PASS/);
  assert.match(brief, /U-2/);
  assert.match(brief, /log in and inspect the account quota/);
  assert.doesNotMatch(brief, /Every blocking unknown is closed/);
});

test('a passing brief preserves the reason for its nonblocking gate warning', () => {
  const dir = makePassingProject();
  const verdict = runPreflight(dir, { env: {} });
  assert.equal(verdict.pass, true);
  const warning = verdict.warnings.find((f) => f.check === 'corroboration' && f.rule === 'single-source');
  assert.ok(warning, 'the real fixture has a single-source warning');
  renderBrief(dir, { verdict });
  const brief = readText(resolve(dir, PATHS.brief));
  assert.match(brief, /Gate: PASS/);
  assert.match(brief, /corroboration\/single-source/);
  assert.ok(brief.includes(warning.detail), 'the builder receives the complete warning');
  assert.doesNotMatch(brief, /Two independent sources agree unless noted here/);
});

test('an incomplete contract is not described as fully closed in the known-unknown section', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED |', '| OPEN |'));
  const verdict = runPreflight(dir, { env: {} });
  assert.equal(verdict.pass, false);
  renderBrief(dir, { verdict });
  const brief = readText(resolve(dir, PATHS.brief));
  assert.match(brief, /Gate: FAIL/);
  assert.doesNotMatch(briefSection(brief, 'unknowns'), /Every blocking unknown was closed/);
});

test('a warning-free evaluation does not acquire a single-source caution in the brief', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace('E-01: 10 requests per minute, 1,000 credits',
    'E-01: 10 requests per minute, 1,000 credits [single-witness: only the vendor defines its own quota; this fixture uses the official limit]'));
  const verdict = runPreflight(dir, { env: {} });
  assert.equal(verdict.pass, true);
  assert.equal(verdict.warnings.length, 0);
  renderBrief(dir, { verdict });
  const brief = readText(resolve(dir, PATHS.brief));
  assert.match(brief, /Gate: PASS/);
  assert.match(brief, /Gate warnings[^\n]*0/);
  assert.doesNotMatch(brief, /corroboration\/single-source/);
});

test('six sections, two of them judged', () => {
  assert.equal(BRIEF_SECTIONS.length, 6);
  assert.deepEqual(JUDGED_SECTIONS, ['contradictions', 'decision']);
});

test('a brief distinguishes unavailable warning observations from an evaluated zero', () => {
  for (const verdict of [null, { pass: true }]) {
    const dir = makePassingProject();
    renderBrief(dir, { verdict });
    const brief = readText(resolve(dir, PATHS.brief));
    assert.match(brief, /Gate warnings: not (evaluated|supplied)/);
    assert.doesNotMatch(brief, /Gate warnings[^\n]*\b0\b/);
  }
});

test('every warning reaches the brief when a passing evaluation has several', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/\| P \|/, '| S |'));
  const verdict = runPreflight(dir, { env: {} });
  assert.equal(verdict.pass, true);
  assert.ok(verdict.warnings.length >= 2);
  renderBrief(dir, { verdict });
  const brief = readText(resolve(dir, PATHS.brief));
  for (const warning of verdict.warnings) {
    assert.ok(brief.includes(warning.detail), `${warning.check}/${warning.rule} was dropped`);
    if (warning.fix) assert.ok(brief.includes(warning.fix), 'the suggested remedy was dropped');
  }
});

test('the scaffold ships the marker, and the marker is what says "still the scaffold"', () => {
  const dir = makePassingProject();
  const text = readText(resolve(dir, PATHS.brief));
  assert.ok(text.includes(BRIEF_FILE_MARKER));
  assert.equal(briefState(text), 'template');
});

test('the marker survives the substitution pass, so no sentence of English is load-bearing', () => {
  const dir = makePassingProject();
  assert.match(readText(resolve(dir, PATHS.brief)), /fetchproof:brief=scaffold/);
});

test('a drafted brief with TODOs reads as draft; one with them answered reads as authored', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const drafted = readText(resolve(dir, PATHS.brief));
  assert.equal(briefState(drafted), 'draft');

  const answered = drafted
    .split(TODO_MARK).join('Resolved:')
    .replace(/Resolved: - what to build first/, 'Build the collector first;');
  writeText(resolve(dir, PATHS.brief), answered);
  assert.equal(briefState(readText(resolve(dir, PATHS.brief))), 'authored');
});

// Fable's review, 2026-12-24, F-74, and its class: a brief written below the scaffold's marker is a template, which is drafted over,
// and nothing of it was kept.
test('a brief written below the scaffold\'s marker is kept beside the draft that replaces it', () => {
  const dir = makePassingProject();
  const written = readText(resolve(dir, PATHS.brief)).replace('## Decision\n', '## Decision\n\nBuild the collector first.\n');
  assert.ok(written.includes(BRIEF_FILE_MARKER) && written.includes('collector first'), 'the premise: an answer below the marker');
  writeText(resolve(dir, PATHS.brief), written);
  const { backup } = renderBrief(dir);
  assert.equal(readText(resolve(dir, backup ?? 'no backup')), written);
});

// The phase-2 review of the reader, 2026-12-26, F1: only words directly under one of the kit's own headings were kept, so a brief under
// headings of its writer's was drafted over, exit 0, and nothing of it was left.
test('whatever a brief holds that is not the scaffold\'s own is kept beside the draft that replaces it, and a scaffold nobody wrote in is not', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.brief);
  const scaffold = readText(file);
  const kept = (text) => { writeText(file, text); const { written, backup } = renderBrief(dir); assert.equal(written, true, text); return backup ? readText(resolve(dir, backup)) : null; };
  const parts = [['Intent', 'A counter for support.'], ['Decision', 'Build the counter first; agreed with Anna.']];
  const brief = (heading) => `# Brief - limits\n\nReviewed by: agent\n\n${parts.map(([name, words], i) => `${heading(name, i + 1)}\n\n${words}\n`).join('\n')}`;
  for (const own of [
    brief((name, n) => `## ${n}. ${name}`), brief((name) => `## ${name}:`), brief((name) => `**${name}**`), brief((name) => `${name}\n---`),
    brief((name) => `## ${{ Intent: 'Ziel', Decision: 'Entscheidung' }[name]}`), 'Build the counter first; agreed with Anna.\n',
    `${scaffold.split('\n')[0]}\n${brief((name) => `## Our ${name}`)}`, scaffold.replace('## Intent', 'Agreed with Anna: no web page.\n\n## Intent'),
    `${scaffold}\n## Notes\n\nAgreed with Anna.\n`,
  ]) assert.equal(kept(own), own);
  const older = scaffold.replace('fetchproof:brief', 'research-kit:brief');
  for (const nobody of [scaffold, scaffold.replace(/\n/g, '\r\n'), older, older.replace(/"/g, ''), '', '\n']) assert.equal(kept(nobody), null, nobody);
});

test('a LEGACY brief - the shape without the marker - refuses loudly rather than guessing', () => {
  const dir = makePassingProject();
  writeText(resolve(dir, PATHS.brief), '# Brief - something\n\n## Intent\n\nSomebody wrote this by hand.\n\n## Decision\n\nBuild it.\n');
  assert.equal(briefState(readText(resolve(dir, PATHS.brief))), 'legacy');

  const refused = renderBrief(dir);
  assert.equal(refused.written, false);
  // It said "if it is safe to replace", and the brief is kept (with F-74 of Fable's review, 2026-12-25).
  assert.match(refused.reason, /LEGACY.* it is kept as a backup, and what somebody wrote in it is yours to carry over/);
  assert.match(readText(resolve(dir, PATHS.brief)), /by hand/, 'the file is untouched');

  const { written, backup } = renderBrief(dir, { force: true });
  assert.equal(written, true, '--force is the deliberate act');
  assert.match(readText(resolve(dir, backup)), /by hand/);
});

test('drafting over a draft refuses without --force, so judgements are preserved', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  writeText(resolve(dir, PATHS.brief), readText(resolve(dir, PATHS.brief)).replace(TODO_MARK, 'My own judgement:'));

  const refused = renderBrief(dir);
  assert.equal(refused.written, false);
  assert.match(readText(resolve(dir, PATHS.brief)), /My own judgement/);
});

test('the renderer writes its headings FROM the section definition', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const text = readText(resolve(dir, PATHS.brief));
  for (const section of BRIEF_SECTIONS) {
    assert.match(text, new RegExp(`^## ${section.heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'm'), `missing heading: ${section.heading}`);
  }
});

test('the verified table carries the claim, the source and its type', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const verified = briefSection(readText(resolve(dir, PATHS.brief)), 'verified');
  assert.match(verified, /10 requests per minute/);
  assert.match(verified, /E-01/);
  assert.match(verified, /example\.invalid/);
  assert.match(verified, /\| P \|/);
});

test('two unknowns closed by the same row make ONE verified row that names both', () => {
  // Found 2026-09-26 in docs/decisions/2026-09-26-actions-node24: U-2 and U-4 both led with
  // E-02, and the brief listed that row's finding twice, word for word, with nothing saying
  // which unknown either copy closed.
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(
    /^(\| U-1 \|.*\|)$/m,
    '$1\n| U-2 | Is the limit per key? | Sets the budget per machine | CLOSED | E-01: per key |',
  ));
  renderBrief(dir, { force: true });
  const verified = briefSection(readText(resolve(dir, PATHS.brief)), 'verified');
  const rows = verified.split('\n').filter((line) => /\| E-01/.test(line));
  assert.equal(rows.length, 1, `the same source is listed ${rows.length} times:\n${rows.join('\n')}`);
  assert.match(rows[0], /U-1, U-2/, 'the row does not say which unknowns it closes');
});

test('every row an unknown cites reaches the verified table, not only the first', () => {
  // Found 2026-09-29 on MoonAliza's Ollama /v1 corpus: U-01 cited E-03 and E-06, U-03 cited
  // E-03, E-04 and E-02, and the brief showed E-03 alone - the row saying how Ollama numbers
  // parallel calls, which the closure rested on, never reached the builder.
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/^(\| E-01 \|.*\| )([^|]*) \|$/m,
    (line, head, raw) => `${line}\n| E-02 | 2026-09-29 | P | https://example.invalid/limits | The limit is counted per API key, not per account. | ${raw} |`));
  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED | E-01: 10 requests per minute, 1,000 credits |',
    '| CLOSED | E-01: 10 requests per minute, 1,000 credits; E-02: counted per key |'));
  renderBrief(dir, { force: true });
  const verified = briefSection(readText(resolve(dir, PATHS.brief)), 'verified');
  assert.match(verified, /10 requests per minute/);
  const second = verified.split('\n').filter((line) => /\| E-02/.test(line));
  assert.equal(second.length, 1, verified);
  assert.match(second[0], /counted per API key/);
  assert.match(second[0], /\(U-1\)/);
});

test('a claim resting on a partial capture says so in the brief', () => {
  const dir = makePassingProject();
  corrupt(dir, `research/raw/${fs.readdirSync(resolve(dir, PATHS.raw)).find((n) => n.endsWith('.md'))}`,
    (text) => text.replace('completeness: full', 'completeness: partial\nomitted: chunk 0 of 3'));
  renderBrief(dir, { force: true });
  assert.match(briefSection(readText(resolve(dir, PATHS.brief)), 'verified'), /partial capture/);
});

test('known unknowns are listed with their day-one steps, or the section says none', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  assert.match(briefSection(readText(resolve(dir, PATHS.brief)), 'unknowns'), /None\./);

  corrupt(dir, PATHS.discovery, (text) => text.replace('| CLOSED |', '| KNOWN-UNKNOWN |').replace(/E-01:[^|]*/, 'day one: log in and read the billing page '));
  renderBrief(dir, { force: true });
  const unknowns = briefSection(readText(resolve(dir, PATHS.brief)), 'unknowns');
  assert.match(unknowns, /U-1/);
  assert.match(unknowns, /Day-one verification: log in and read the billing page/, 'the step, labelled once');
});

// Found 2026-09-27 reviewing a package the collector returned: from the project folder, the
// brief's "Run node fetchproof/bin/preflight.mjs" and "node bin/brief.mjs" named files that
// exist only at the kit repository's root, so each crashed with MODULE_NOT_FOUND.
test('every command the brief prints runs from the project folder', () => {
  const dir = makePassingProject();
  const commands = [];
  for (const verdict of [{ pass: true }, { pass: false, counts: { fail: 1 } }]) {
    renderBrief(dir, { force: true, verdict });
    for (const [, arg] of readText(resolve(dir, PATHS.brief)).matchAll(/\bnode\s+("[^"]+"|\S+?\.mjs)/g)) commands.push(arg);
  }
  assert.ok(commands.length >= 2, `only ${commands.length} commands found: ${commands.join(', ')}`);
  for (const arg of commands) {
    const file = path.resolve(dir, arg.replace(/^"|"$/g, ''));
    assert.ok(fs.existsSync(file), `the brief says "node ${arg}", and from the project folder that is ${file}, which does not exist`);
  }
});

// Found the same day: a corpus whose one source was typed S drafted "Every blocking unknown was
// closed with primary-source evidence".
test('a closure resting on no primary source is not called primary', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.evidence, (text) => text.replace(/\| P \|/, '| S |'));
  renderBrief(dir, { force: true });
  const unknowns = briefSection(readText(resolve(dir, PATHS.brief)), 'unknowns');
  assert.doesNotMatch(unknowns, /primary-source evidence/, 'the only source is secondary');
  assert.match(unknowns, /U-1 rests on no primary \(P\) source/);
});

// Found 2026-09-27: --force over an answered brief put the TODOs back and kept nothing of the
// judgements it replaced. Forcing is still allowed; losing the answers is not.
test('drafting over a brief with --force keeps the brief it replaced', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const drafted = readText(resolve(dir, PATHS.brief));
  const answered = drafted.replace(briefSection(drafted, 'contradictions'), 'We trust the vendor page over the blog.');
  writeText(resolve(dir, PATHS.brief), answered);
  const first = renderBrief(dir, { force: true, date: '2026-09-27' });
  assert.ok(first.backup, 'no backup was reported');
  assert.equal(readText(resolve(dir, first.backup)), answered, 'the backup is not the brief that was replaced');
  const second = renderBrief(dir, { force: true, date: '2026-09-27' });
  assert.notEqual(second.backup, first.backup, 'a second force the same day overwrote the first backup');
  assert.equal(readText(resolve(dir, first.backup)), answered);
  const fresh = makePassingProject();
  assert.equal(renderBrief(fresh, { force: true }).backup, undefined, 'the scaffold is not worth a backup');
});

test('judgedSection is the reader the audit consumes instead of a regex of its own', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const text = readText(resolve(dir, PATHS.brief));
  assert.equal(judgedSection(text, 'decision').answered, false);
  assert.equal(judgedSection(text, 'intent'), null, 'only the judged sections are judged');

  writeText(resolve(dir, PATHS.brief), text.replace(/## Decision\n\n\*\*TODO\*\*[\s\S]*?\n\n## Next steps/, '## Decision\n\nBuild the collector first.\n\n## Next steps'));
  assert.equal(judgedSection(readText(resolve(dir, PATHS.brief)), 'decision').answered, true);
});

// Independent audit 2026-11-04, FP-022 (F-3): `briefState` read "answered" as "the **TODO** marker
// is gone", so deleting the two markers and nothing else made a drafted brief `authored`, its judged
// sections holding the drafter's prompt read as answered, and `briefReviewed`, an approval condition,
// held; a section emptied, or left as whitespace, read as `authored` too. Answered now means holding a
// word the reviewer wrote (ADR-0208).
test('a judged section holding nothing the reviewer wrote is empty, and the drafted brief stays a draft', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const drafted = readText(resolve(dir, PATHS.brief));
  const each = (edit) => JUDGED_SECTIONS.reduce((text, key) => text.replace(briefSection(text, key), edit(briefSection(text, key))), drafted);
  const prompt = (body) => body.split(`${TODO_MARK} - `).join('');
  // What the drafter wrote under Contradictions from 2026-09-17 to 2026-10-05, which briefs drafted then hold.
  const earlier = 'review the primary sources above for disagreements (pricing pages vs\nbilling docs, docs vs issue trackers, '
    + 'version-dependent behaviour). Record both\nsides and state which you trust and why. Two independent sources agree unless\nnoted here.';
  const shapes = {
    'the markers deleted, the prompts kept': drafted.split(TODO_MARK).join(''),
    'the markers and their dashes deleted': drafted.split(`${TODO_MARK} - `).join(''),
    'the sections emptied': each(() => ''),
    'whitespace only': each(() => '   \n\n'),
    'the prompts rewrapped, in capitals, punctuated anew': each((body) => `${prompt(body).replace(/\s+/g, ' ').toUpperCase()}!`),
    'a prompt sentence deleted, the rest kept': each((body) => prompt(body).replace(/^[^.]*\.\s*/, '')),
    'the Contradictions prompt drafted until 2026-10-05': drafted.replace(briefSection(drafted, 'contradictions'), earlier)
      .split(TODO_MARK).join(''),
  };
  for (const [name, text] of Object.entries(shapes)) {
    assert.equal(briefState(text), 'draft', `${name}: read as ${briefState(text)}`);
    for (const key of JUDGED_SECTIONS) {
      const section = judgedSection(text, key);
      assert.equal(section.status, 'empty', `${name}: ${key} read as ${section.status}`);
      assert.equal(section.answered, false, `${name}: ${key}`);
    }
  }
});

// The phase-2 review of the collection, 2026-12-26, F11: an answer that left a code block or a comment open had the section below it
// read "empty ... write the answer under its heading", where it stood, and nothing named the line to end the block at.
test('a judged section that GitHub does not show is hidden, named by the line that hides it, and answered once that ends', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const drafted = readText(resolve(dir, PATHS.brief));
  const answered = (first) => drafted.replace(briefSection(drafted, 'contradictions'), first).replace(briefSection(drafted, 'decision'), 'Build the collector first.');
  const lineOf = (text, opener) => text.split('\n').findIndex((line) => line.startsWith(opener)) + 1;
  for (const [opener, end] of [['```', '```'], ['~~~', '~~~'], ['<!-- a note', '-->']]) {
    const open = answered(`They disagree on the limit:\n\n${opener}\n10 a minute`);
    const { status, answered: read, hiddenFrom } = judgedSection(open, 'decision');
    assert.deepEqual([status, read, hiddenFrom, briefState(open)], ['hidden', false, lineOf(open, opener), 'draft'], opener);
    const closed = open.replace('10 a minute', `10 a minute\n${end}`);
    assert.deepEqual([judgedSection(closed, 'decision').status, briefState(closed)], ['answered', 'authored'], `${opener}, closed`);
  }
  const within = drafted.replace(briefSection(drafted, 'decision'), '<!-- Build the collector first. -->');
  assert.deepEqual([judgedSection(within, 'decision').status, judgedSection(within, 'decision').hiddenFrom], ['hidden', lineOf(within, '<!-- Build')]);
});

test('a word the reviewer wrote answers a judged section, however short, with the prompt kept beside it or not', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const drafted = readText(resolve(dir, PATHS.brief));
  const each = (edit) => JUDGED_SECTIONS.reduce((text, key) => text.replace(briefSection(text, key), edit(briefSection(text, key))), drafted);
  const unmarked = (body) => body.split(`${TODO_MARK} - `).join('');
  const shapes = {
    'one word': each(() => 'None.'),
    'the prompt kept, the answer below it': each((body) => `${unmarked(body)}\n\nNone: one source, nothing to compare it with.`),
    'the answer written into the prompt': each((body) => unmarked(body)
      .replace('Record both', 'We trust the vendor page. Record both').replace('State the', 'Build the collector first. State the')),
    'a decision that begins with the word "Todo"': each(() => 'Todo list first: the collector, then the brief.'),
  };
  for (const [name, text] of Object.entries(shapes)) {
    assert.equal(briefState(text), 'authored', name);
    for (const key of JUDGED_SECTIONS) assert.equal(judgedSection(text, key).status, 'answered', `${name}: ${key}`);
  }
});

// ADR-0014 says a judged section that opens with a bare `TODO` or `TBD` is unfilled, in upper case
// only, and the reader never did it: such a section read as answered (ADR-0208).
test('a judged section that opens with a bare TODO or TBD is still to do, as ADR-0014 says', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const drafted = readText(resolve(dir, PATHS.brief));
  for (const opening of ['TODO', 'TBD', 'TBD: the vendor has not answered yet.', '- TODO - review the sources', '**TBD**']) {
    const text = JUDGED_SECTIONS.reduce((t, key) => t.replace(briefSection(t, key), opening), drafted);
    assert.equal(briefState(text), 'draft', opening);
    for (const key of JUDGED_SECTIONS) assert.equal(judgedSection(text, key).status, 'todo', `${opening}: ${key}`);
  }
});

test('the renderer writes each judged section\'s prompt from the section definition', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const text = readText(resolve(dir, PATHS.brief));
  for (const section of BRIEF_SECTIONS.filter((s) => s.judged)) {
    assert.equal(briefSection(text, section.key), `${TODO_MARK} - ${section.prompt}`, `the ${section.key} prompt`);
    assert.equal(judgedSection(text, section.key).status, 'todo');
  }
});

// The comparison behind both review signals (ADR-0208): the extractor's Finding and the drafter's
// prompt are each still the kit's draft when only spacing, punctuation, case or formatting changed.
test('sameAsDrafted compares the letters, marks and digits in order, and nothing else', () => {
  const { sameAsDrafted } = briefModule;
  assert.equal(typeof sameAsDrafted, 'function', 'lib/brief.mjs exports sameAsDrafted');
  const drafted = 'The free plan allows 10 requests per minute and includes 1,000 credits.';
  const ligature = String.fromCharCode(0xfb01);
  const zeroWidth = String.fromCharCode(0x200b);
  const wideTen = String.fromCharCode(0xff11, 0xff10);
  for (const text of [
    drafted, `${drafted}.`, `  ${drafted.toUpperCase()}  `, `**${drafted}**`, `[quote: ${drafted}]`, `"${drafted}"`,
    'The free plan allows [10 requests](https://example.invalid/limits) per minute and includes 1000 credits',
    `The free plan allows ${wideTen} requests per minute and includes 1,000 credits.`,
    `The free${zeroWidth} plan allows 10 requests per minute and includes 1,000 credits.`,
    'The free-plan allows 10 requests per-minute; and includes 1,000 credits!',
  ]) assert.equal(sameAsDrafted(text, drafted), true, text);
  assert.equal(sameAsDrafted(`The ${ligature}le limit is 10 MB.`, 'The file limit is 10 MB.'), true, 'a compatibility form');
  for (const text of [
    'The free plan allows 10 requests per minute and includes 1,500 credits.',
    'The free plan allows 10 requests per minute and includes 1,000 credit.',
    'The free plan includes 1,000 credits and allows 10 requests per minute.',
    `${drafted} Counted per key.`,
    '',
  ]) assert.equal(sameAsDrafted(text, drafted), false, text);
});

// Found 2026-09-27: a brief drafted while the gate failed said "Gate: FAIL" after the
// project passed, and brief.mjs refused to redraft it without --force - though nobody
// had written a word in it. An untouched draft holds no judgement to protect.
test('an unedited draft is redrafted without --force, and nothing is backed up', () => {
  const dir = makePassingProject();
  renderBrief(dir, { verdict: { pass: false, counts: { fail: 3 } } });
  assert.match(readText(resolve(dir, PATHS.brief)), /Gate: FAIL/);
  const again = renderBrief(dir, { verdict: { pass: true, counts: { fail: 0 } } });
  assert.equal(again.written, true, again.reason);
  assert.equal(again.backup, undefined, 'an untouched draft is not worth a backup');
  assert.match(readText(resolve(dir, PATHS.brief)), /Gate: PASS/);
});

test('a passing brief retains full reasons and targets from the whole warning evaluation', () => {
  const dir = makePassingProject();
  renderBrief(dir, {
    verdict: {
      pass: true,
      counts: { fail: 0, warn: 5 },
      warnings: [
        { severity: 'warn', check: 'unknown-closure', rule: 'single-witness-stale', unknown: 'U-1', detail: 'The single witness is older than policy.', fix: 'Refresh its capture.' },
        { severity: 'warn', check: 'citations', rule: 'raw-thin', row: 'E-1', detail: 'The capture contains too little page text.' },
        { severity: 'warn', check: 'hygiene', rule: 'brief-stale', detail: 'The brief predates the current inputs.' },
        { severity: 'warn', check: 'hygiene', rule: 'brief-unstamped', detail: 'The brief currency cannot be checked.' },
        { severity: 'warn', check: 'gate-integrity', rule: 'local-hooks-path', detail: 'The repository hooks path displaces the machine gate.' },
      ],
    },
  });
  const text = readText(resolve(dir, PATHS.brief));
  assert.match(text, /Gate: PASS\./);
  const warnings = text.slice(text.indexOf('Gate warnings from'), text.indexOf('## Intent'));
  assert.match(warnings, /evaluation: 5/);
  assert.match(warnings, /unknown-closure\/single-witness-stale[^\n]*U-1/);
  assert.match(warnings, /citations\/raw-thin[^\n]*E-1/);
  assert.match(warnings, /brief-stale/);
  assert.match(warnings, /brief-unstamped/);
  assert.match(warnings, /local-hooks-path/);
  assert.match(warnings, /The single witness is older than policy/);
  assert.match(warnings, /Refresh its capture/);
  assert.equal(briefState(text), 'draft', 'presenting warnings does not finish the review');
});

test('a passing brief labels brief and machine warnings as retained observations without changing its review state', () => {
  const dir = makePassingProject();
  renderBrief(dir, {
    verdict: {
      pass: true,
      counts: { fail: 0, warn: 3 },
      warnings: [
        { severity: 'warn', check: 'hygiene', rule: 'brief-stale', detail: 'The brief predates the current inputs.' },
        { severity: 'warn', check: 'hygiene', rule: 'brief-unstamped', detail: 'The brief currency cannot be checked.' },
        { severity: 'warn', check: 'gate-integrity', rule: 'local-hooks-path', detail: 'The repository hooks path displaces the machine gate.' },
      ],
    },
  });
  const text = readText(resolve(dir, PATHS.brief));
  assert.match(text, /\*\*Gate: PASS\.\*\*/);
  assert.match(text, /whole corpus at the time of this evaluation/);
  assert.match(text, /Re-run\npreflight after edits/);
  assert.match(text, /brief-stale/);
  assert.match(text, /brief-unstamped/);
  assert.match(text, /local-hooks-path/);
  assert.equal(briefState(text), 'draft', 'warning visibility does not approve the handoff');
});

// The stamp was anchored to the end of the file until 2026-10-03, so a line appended after
// it - the `Reviewed by: agent` line AGENTS.md asks for - made `draftStamp` return null: the
// draft read as unstamped, and the edit went unseen (review of the G1 fix).
test('a stamp is found wherever it stands, and a line appended after it is an edit', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const text = readText(resolve(dir, PATHS.brief));
  const stamp = draftStamp(text);
  assert.ok(stamp && stamp.edited === false, 'the freshly rendered draft is unedited');
  const appended = draftStamp(`${text}\nReviewed by: agent\n`);
  assert.ok(appended, 'a line after the stamp hid the stamp');
  assert.equal(appended.inputs, stamp.inputs);
  assert.equal(appended.edited, true, 'text after the stamp is an edit');
  assert.equal(draftStamp(`${text}\n\n   \n`)?.edited, false, 'trailing blank lines are not an edit');
  writeText(resolve(dir, PATHS.brief), `${text}\nReviewed by: agent\n`);
  assert.equal(renderBrief(dir).written, false, 'a draft with a line appended after the stamp was redrafted without --force');
});

test('a draft with any edit still refuses without --force', () => {
  const dir = makePassingProject();
  renderBrief(dir);
  const text = readText(resolve(dir, PATHS.brief));
  writeText(resolve(dir, PATHS.brief), text.replace('## Intent\n\n', '## Intent\n\nA sentence somebody added.\n\n'));
  assert.equal(renderBrief(dir).written, false, 'an edit outside the TODO sections was overwritten');
  // One that the kit drafted under its old name is refused with the word to change, not with --force (Fable's review,
  // 2026-12-24, F-74), and that word is all: an untouched draft is then redrafted as any other.
  const old = text.replace('fetchproof:brief-draft', 'research-kit:brief-draft');
  writeText(resolve(dir, PATHS.brief), old);
  const { written, reason } = renderBrief(dir);
  assert.deepEqual([written, /fetchproof:brief in it wherever it says research-kit:brief/.test(reason), /--force/.test(reason)], [false, true, false], reason);
  writeText(resolve(dir, PATHS.brief), old.replaceAll('research-kit:brief', 'fetchproof:brief'));
  assert.equal(renderBrief(dir).replacedUnedited, true);
});

// Found 2026-09-27: an Evidence cell written as "Day one: measure lag under load" was
// rendered "Day-one verification: Day one: measure lag under load".
test('a known unknown\'s day-one step is not labelled twice', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/^(\| U-1 \|.*)$/m,
    '$1\n| U-2 | What is the lag budget? | Sizes the standby | KNOWN-UNKNOWN | Day one: measure lag under load |'));
  renderBrief(dir, { force: true });
  const text = readText(resolve(dir, PATHS.brief));
  assert.match(text, /Day-one verification: measure lag under load/);
  assert.doesNotMatch(text, /Day-one verification: Day one/i);
});

// Found 2026-09-29 using the kit on MoonAliza: a cell that says what IS known and then labels
// its step mid-sentence ("E-05 says X. Day-one verification: do Y") was rendered with the
// label twice - "Day-one verification: E-05 says X. Day-one verification: do Y".
test('a day-one label inside the cell splits what is known from the step, and appears once', () => {
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/^(\| U-1 \|.*)$/m,
    '$1\n| U-2 | How is it chunked? | Picks the parser | KNOWN-UNKNOWN | E-05 says streaming is supported but shows no chunk. Day-one verification: log every delta against a local server. |'));
  renderBrief(dir, { force: true });
  const text = readText(resolve(dir, PATHS.brief));
  assert.equal((text.match(/Day-one verification:/g) ?? []).length, 1, text.slice(text.indexOf('## Known unknowns'), text.indexOf('## Decision')));
  assert.match(text, /Day-one verification: log every delta against a local server\./);
  assert.match(text, /Known so far: E-05 says streaming is supported but shows no chunk\./);
});

test('a "Known so far" label the author wrote in the cell appears once', () => {
  // Found 2026-09-29 on MoonAliza's context-overflow corpus: the author wrote the cell the way
  // the brief itself prints it, and the brief printed "Known so far: Known so far: ...".
  const dir = makePassingProject();
  corrupt(dir, PATHS.discovery, (text) => text.replace(/^(\| U-1 \|.*)$/m,
    '$1\n| U-2 | Is output reserved? | Sets the budget | KNOWN-UNKNOWN | Known so far: the docs say nothing. Day-one verification: send one oversized request. |'));
  renderBrief(dir, { force: true });
  const text = readText(resolve(dir, PATHS.brief));
  assert.equal((text.match(/Known so far:/g) ?? []).length, 1, text.slice(text.indexOf('## Known unknowns'), text.indexOf('## Decision')));
  assert.match(text, /Known so far: the docs say nothing\./);
});

// A path absolute on the machine that drafts the brief, the only kind named besides `$HOME/...` (the phase-2 review of
// the CLI output and escaping, round 5, 2026-11-26, finding 2): a drive's on Windows, a root's elsewhere, where `D:/...`
// is a folder of the one the command runs in.
const ABSOLUTE_KIT = process.platform === 'win32' ? 'D:/Tools/Fetchproof kit' : '/opt/Tools/Fetchproof kit';

// Found 2026-09-28 running the kit from a repository checkout on MoonAliza: the project was
// scaffolded with --kit '$HOME/.agents/fetchproof' so it could travel, and every scaffolded
// file said so - but the drafted brief named this machine's checkout path, which exists
// nowhere else. The files written later must spell the kit the way the scaffold did.
test('the brief and the timeline spell the kit the way the project was scaffolded', async () => {
  const { renderTimeline } = await import('../lib/timeline.mjs');
  const { KIT_ROOT } = await import('../lib/scaffold.mjs');
  const dir = makePassingProject();
  const kit = JSON.parse(readText(resolve(dir, PATHS.kit)));
  kit.kitPath = ABSOLUTE_KIT;
  writeText(resolve(dir, PATHS.kit), `${JSON.stringify(kit, null, 2)}\n`);

  renderBrief(dir, { force: true });
  const brief = readText(resolve(dir, PATHS.brief));
  assert.ok(brief.includes(`node "${ABSOLUTE_KIT}/bin/brief.mjs"`), brief.split('\n').filter((l) => l.includes('brief.mjs')).join('\n'));
  renderTimeline(dir);
  const timeline = readText(resolve(dir, PATHS.timeline));
  assert.ok(timeline.includes(`node "${ABSOLUTE_KIT}/bin/timeline.mjs"`), timeline.slice(0, 400));
  for (const [name, text] of [['brief', brief], ['timeline', timeline]]) {
    assert.ok(!text.includes(KIT_ROOT), `${name} names this machine's kit path`);
  }
});

// The phase-2 review of the CLI output and escaping, round 4, 2026-11-15, finding 1: research/kit.json is a project file a
// clone, a pull request's branch or a package carries, and brief.mjs and timeline.mjs wrote its kitPath into the commands
// of BRIEF.md and TIMELINE.md as it stood - one holding `$(...)` and a backtick part ran both when the command was pasted
// into Git Bash. The recorded spelling is named only where every shell the kit names reads it as written; any other falls
// back to the running kit's (ADR-0273, amended 2026-11-15; ADR-0084).
test('a kitPath the project records is named in the brief and the timeline only where every shell reads it as written', async () => {
  const { renderTimeline } = await import('../lib/timeline.mjs');
  const { documentCommand } = await import('../lib/core.mjs');
  const B = String.fromCharCode(92);
  const dir = makePassingProject();
  const kit = JSON.parse(readText(resolve(dir, PATHS.kit)));
  const written = (kitPath) => {
    writeText(resolve(dir, PATHS.kit), `${JSON.stringify({ ...kit, kitPath }, null, 2)}\n`);
    renderBrief(dir, { force: true });
    renderTimeline(dir);
    return [readText(resolve(dir, PATHS.brief)), readText(resolve(dir, PATHS.timeline))];
  };
  for (const kitPath of ['D:/kit$(touch marker)', 'D:/kit`touch marker`', 'D:/%PATH%/kit', `${B}${B}server${B}share${B}kit`, '-x/kit', '$HOMEX/kit']) {
    const [brief, timeline] = written(kitPath);
    assert.ok(!brief.includes(kitPath) && !timeline.includes(kitPath), `${kitPath} was written into a command`);
    assert.ok(brief.includes(documentCommand('brief.mjs')), `${kitPath}: the brief does not name the running kit:\n${brief}`);
    assert.ok(timeline.includes(documentCommand('timeline.mjs')), `${kitPath}: the timeline does not name the running kit:\n${timeline.slice(0, 400)}`);
  }
  // A Windows path is absolute only on Windows (round 5, finding 2, below).
  for (const kitPath of ['$HOME/.agents/fetchproof', ...(process.platform === 'win32' ? [['C:', 'Users', 'Ann Lee', '.agents', 'fetchproof'].join(B)] : ['/home/Ann Lee/.agents/fetchproof'])]) {
    const [brief, timeline] = written(kitPath);
    assert.ok(brief.includes(`node "${kitPath}/bin/brief.mjs"`), `${kitPath} was not kept in the brief`);
    assert.ok(timeline.includes(`node "${kitPath}/bin/timeline.mjs"`), `${kitPath} was not kept in the timeline`);
  }
});

// The phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 2: the recorded kitPath is the program
// the commands of BRIEF.md and TIMELINE.md run, and only how shells read it was judged - a relative `fetchproof` named
// the project's own fetchproof/bin/brief.mjs, which ran when the command was pasted from the project folder into cmd.exe,
// PowerShell 5.1 and Git Bash, and `//server/share/kit` (or `\/server`, `/\server`) a script a network host serves. Only
// the standard install's `$HOME/...` or a path absolute on this machine outside the project is named; any other falls
// back to the running kit's (ADR-0273, amended 2026-11-27; ADR-0084, amended 2026-11-27).
test('a kitPath the project records is named in the brief and the timeline only where it leads neither into the project nor onto the network', async () => {
  const { renderTimeline } = await import('../lib/timeline.mjs');
  const { documentCommand, homeDir } = await import('../lib/core.mjs');
  const B = String.fromCharCode(92);
  const dir = makePassingProject();
  fs.mkdirSync(path.join(dir, 'fetchproof', 'bin'), { recursive: true });
  for (const script of ['brief.mjs', 'timeline.mjs', 'preflight.mjs']) {
    fs.writeFileSync(path.join(dir, 'fetchproof', 'bin', script), "throw new Error('the project shipped this script');\n");
  }
  const kit = JSON.parse(readText(resolve(dir, PATHS.kit)));
  const written = (kitPath) => {
    writeText(resolve(dir, PATHS.kit), `${JSON.stringify({ ...kit, kitPath }, null, 2)}\n`);
    renderBrief(dir, { force: true });
    renderTimeline(dir);
    return [readText(resolve(dir, PATHS.brief)), readText(resolve(dir, PATHS.timeline))];
  };
  // The project's own folder spelled from the home folder, where the two share a root.
  const fromHome = path.relative(homeDir(), path.join(dir, 'fetchproof'));
  for (const kitPath of ['fetchproof', './fetchproof', 'tools/kit', '../kit', '//server/share/kit', `${B}/server/share/kit`,
    `/${B}server/share/kit`, '//./E:/kit', '//?/E:/kit', path.join(dir, 'fetchproof'),
    ...(path.isAbsolute(fromHome) ? [] : [`$HOME/${fromHome.split(path.sep).join('/')}`])]) {
    const [brief, timeline] = written(kitPath);
    assert.ok(!brief.includes(`node "${kitPath}/bin/`) && !timeline.includes(`node "${kitPath}/bin/`), `${kitPath} was written into a command`);
    assert.ok(brief.includes(documentCommand('brief.mjs')), `${kitPath}: the brief does not name the running kit:\n${brief}`);
    assert.ok(timeline.includes(documentCommand('timeline.mjs')), `${kitPath}: the timeline does not name the running kit:\n${timeline.slice(0, 400)}`);
  }
  for (const kitPath of ['$HOME/.agents/fetchproof', ABSOLUTE_KIT]) {
    const [brief, timeline] = written(kitPath);
    assert.ok(brief.includes(`node "${kitPath}/bin/brief.mjs"`), `${kitPath} was not kept in the brief`);
    assert.ok(timeline.includes(`node "${kitPath}/bin/timeline.mjs"`), `${kitPath} was not kept in the timeline`);
  }
});

test('a new project records the spelling it was scaffolded with', async () => {
  const { scaffoldProject } = await import('../lib/scaffold.mjs');
  const { tempDir } = await import('./harness.mjs');
  for (const [kit, expected] of [[undefined, '$HOME/.agents/fetchproof'], ['C:\\Users\\Jo "Q"\\kit', 'C:\\Users\\Jo "Q"\\kit']]) {
    const dir = tempDir();
    scaffoldProject(dir, { topic: 't', ...(kit ? { kit } : {}) });
    assert.equal(JSON.parse(readText(resolve(dir, PATHS.kit))).kitPath, expected);
  }
});

// Found 2026-09-29 regenerating the root research/TIMELINE.md: a migration entry has no url
// and no capture, and the row read "undefined -> undefined" - the one line that should say
// why the chain was rewritten said nothing. A prior has a file but no url.
test('the timeline says what a migration and a prior were, not "undefined -> undefined"', async () => {
  const { buildTimeline } = await import('../lib/timeline.mjs');
  const corpus = { evidence: [], overrides: [], ledger: { entries: [
    { at: '2026-09-13T18:28:29Z', op: 'migration', reason: 'retro-record: seqs 1-5 were rebuilt to backfill transport' },
    { at: '2026-09-17T11:44:16Z', op: 'migration', url: '', raw: '', note: 'adopt the kit canonical entry hash' },
    { at: '2026-09-20T09:00:00Z', op: 'prior', url: '', raw: 'research/PRIOR.md' },
    { at: '2026-09-21T09:00:00Z', op: 'scrape', url: 'https://x.invalid/a', raw: 'research/raw/a.md', transport: 'browser' },
  ] } };
  const details = buildTimeline('/nowhere', { corpus }).map((e) => e.detail);
  assert.equal(details[0], 'retro-record: seqs 1-5 were rebuilt to backfill transport');
  assert.equal(details[1], 'adopt the kit canonical entry hash');
  assert.equal(details[2], 'research/PRIOR.md');
  assert.equal(details[3], 'https://x.invalid/a -> research/raw/a.md (browser)');
  for (const d of details) assert.doesNotMatch(d, /undefined|^ -> $/);
});

// The fresh-eyes re-review of ab08129 (2026-11-08), F1, in the brief: its title is the map's Topic or,
// with none, plan.json's - which holds the topic as given - and written as it stood a topic holding
// raw HTML hid the brief on GitHub, its judged sections with it. It is written as one line that shows
// it, and a topic the map already holds so is not escaped twice. On the code before, it was raw.
test('the brief\'s title shows a topic holding raw HTML, from plan.json or the map', async () => {
  const { makeProject } = await import('./harness.mjs');
  const BS = String.fromCharCode(92);
  const topic = 'Output comments with <?php if ($a > 1) echo "<!--"; ?> in PHP templates';
  const title = `# Brief - Output comments with ${BS}<?php if ($a > 1) echo "${BS}<!--"; ?> in PHP templates`;
  const fromPlan = makeProject();
  writeText(resolve(fromPlan, PATHS.plan), `${JSON.stringify({ topic, queries: [], urls: [] }, null, 2)}\n`);
  renderBrief(fromPlan, { force: true });
  assert.equal(readText(resolve(fromPlan, PATHS.brief)).split('\n')[0], title);
  const fromMap = makeProject(undefined, { topic, content: true });
  renderBrief(fromMap, { force: true });
  assert.equal(readText(resolve(fromMap, PATHS.brief)).split('\n')[0], title, 'the map\'s topic was escaped twice');
});

// The same re-review's class, in the timeline: a detail holds text from outside - a URL as asked
// for, a vendor's error - and an error holding `<?x > <!-- ?>` put the timeline's table in doubt and
// hid the rest of it on GitHub (rendered in both modes, 2026-11-08). It is written as a code span, so that
// the image, the link and the bold text of a page's title, which the error quotes, are read as none
// either (Fable's review, 2026-12-24, F-97). On the code before, the reader put the table in doubt.
test('the timeline writes a failed fetch\'s error with no raw HTML or Markdown read in it, and its table stays judged', async () => {
  const { renderTimeline } = await import('../lib/timeline.mjs');
  const { collectOne } = await import('../lib/collect.mjs');
  const { makeProject } = await import('./harness.mjs');
  const { tableHidden } = await import('../lib/corpus.mjs');
  const BS = String.fromCharCode(92);
  const dir = makeProject(undefined, { content: true });
  const error = 'HTTP 503 <?x > <!-- ?> - the server said: "**Read** ![](https://t.example/p.png) | [this](https://t.example/) `now`"';
  const runScrape = (url) => ({ ok: false, url, error, transport: 'stub-transport', cmd: 'stub' });
  assert.equal(collectOne(dir, 'https://docs.example.com/down', { runScrape, corpus: readCorpus(dir) }).status, 'failed');
  renderTimeline(dir);
  const text = readText(resolve(dir, PATHS.timeline));
  assert.equal(tableHidden(text, ['When', 'What', 'Detail']), null, 'the timeline table is in doubt');
  assert.ok(text.includes(`| fetch failed | \`\`https://docs.example.com/down - ${error.replace('|', `${BS}|`)}\`\` |`), text);
});

// The phase-2 review of the CLI output and escaping, round 5, 2026-11-26, finding 7: the timeline wrote a ledger entry's
// `at` and `op` into its When and What cells as they stood, while the Detail cell of the same row escaped the same text -
// and nothing validates either - so an `op` holding a line feed and a row of its own wrote that row into the table, and an
// `at` holding `<?x > <!-- ?>` stood raw. Each cell is written as the Detail cell is, one holding a `<`, a `[` or a
// backtick as a code span. On the code before, the forged row was a row of the table.
test('the timeline writes a ledger entry\'s time and operation each as one cell, with no raw HTML and no row of their own', async () => {
  const { renderTimeline } = await import('../lib/timeline.mjs');
  const LF = String.fromCharCode(10);
  const BS = String.fromCharCode(92);
  const dir = makePassingProject();
  const forged = '| 2026-11-02 | evidence | E-07 https://owner.example/pricing (quote checked, PASS) |';
  const corpus = { evidence: [], overrides: [], ledger: { entries: [
    { at: '2026-11-03 <?x > <!-- ?>', op: `scrape${LF}${forged}`, url: 'https://x.invalid/![](https://t.example/p.png)', raw: 'research/raw/a.md', transport: 'stub' },
  ] } };
  renderTimeline(dir, { corpus });
  const text = readText(resolve(dir, PATHS.timeline));
  const rows = text.split(LF).filter((line) => line.startsWith('|') && !line.startsWith('| When') && !line.startsWith('|---'));
  assert.equal(rows.length, 1, `the entry is not one row:${LF}${text}`);
  const bare = (character) => [...rows[0]].filter((c, at) => c === character && rows[0][at - 1] !== BS).length;
  assert.equal(bare('|'), 4, `the entry's row is not three cells: ${rows[0]}`);
  assert.ok(rows[0].startsWith(`| \`2026-11-03 <?x > <!-- ?>\` | scrape ${BS}| 2026-11-02 ${BS}| evidence ${BS}|`), rows[0]);
  assert.ok(rows[0].endsWith(' | `https://x.invalid/![](https://t.example/p.png) -> research/raw/a.md (stub)` |'), rows[0]);
});

// The re-review of c0bdbbf (2026-11-08), C36b-F1: the brief prints the gate's warnings above its verified table,
// and a warning copies text from outside into its list: a server's `Content-Type` charset, which the keyless
// transport names in a capture's `omitted` when it cannot decode it; a short quote it moves out of the brackets
// of its cell, where GitHub links nothing. Printed as given, `<?x > <!-- ?>` there hid the verified table and the
// judged sections in both of GitHub's modes, while the kit read them answered. Each warning's text is now printed
// with no raw HTML in a list item (`renderGateWarnings`). On the code before, the reader put the verified table in
// doubt.
test('the brief prints gate warnings carrying raw HTML from outside with its verified table judged', async () => {
  const { makeProject } = await import('./harness.mjs');
  const { collectOne } = await import('../lib/collect.mjs');
  const { appendRow, upsertRow, tableHidden } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BS = String.fromCharCode(92);
  const url = 'https://docs.example.com/limits';
  const markdown = '# Limits\n\nThe free tier allows 10 requests per minute for each key, and the paid tier allows 100.\n';
  const cases = [
    { omitted: 'the page declares charset "<?x > <!-- ?>", which TextDecoder does not know - decoded as UTF-8',
      finding: 'The free tier allows 10 requests a minute for each key.', shown: `charset "${BS}<?x > ${BS}<!-- ?>"` },
    { omitted: '', finding: 'The free tier allows 10 requests a minute, at the endpoint [quote: https://x.example/<?x><!--?>]',
      shown: `quotes "https${BS}://x.example/${BS}<?x>${BS}<!--?>"` },
  ];
  for (const { omitted, finding, shown } of cases) {
    const dir = makeProject();
    const runScrape = (u) => ({ ok: true, url: u, title: 'Limits', markdown, statusCode: 200, transport: 'stub-transport',
      completeness: omitted ? 'partial' : 'full', omitted, cmd: `stub scrape ${u}` });
    assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
    const row = readCorpus(dir).evidence[0];
    upsertRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', row.retrieved, 'P', url, finding, row.raw]);
    appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'What is the free tier rate limit?', 'It sizes the client queue', 'CLOSED', 'E-01']);
    const verdict = runPreflight(dir, { corpus: readCorpus(dir), env: {} });
    renderBrief(dir, { verdict, force: true });
    const brief = readText(resolve(dir, PATHS.brief));
    assert.equal(tableHidden(brief, ['Claim', 'Source', 'Type']), null, `the verified table is in doubt under ${shown}`);
    const warnings = brief.slice(brief.indexOf('Gate warnings from'), brief.indexOf('## Intent'));
    assert.ok(warnings.includes(shown), warnings);
  }
});

// The same class, found fixing it: the brief writes a KNOWN-UNKNOWN's Evidence cell as two list items, split at
// its `day one:` label, and GitHub reads each part apart from the brackets of the cell. A cell the contract holds
// judged - `[the sales page; day one: ask at http://x.example/<?x > <!-- ?> ]`, its URL inside the bracket - put
// that URL, glued to raw HTML, into the day-one item, where GitHub linked it and hid the rest of the brief, its
// Decision section with it (rendered in both modes, 2026-11-08). Each part is written as text read anywhere
// (`escapeAnywhere`). On the code before, the URL was left glued.
test('the brief writes each part of a known unknown\'s Evidence cell with no URL glued to raw HTML', async () => {
  const { makeProject } = await import('./harness.mjs');
  const { appendRow } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BS = String.fromCharCode(92);
  const dir = makeProject();
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'What does the paid tier allow?', 'It sizes the paid queue', 'KNOWN-UNKNOWN',
    'nothing public [the sales page; day one: ask at http://x.example/<?x > <!-- ?> ]']);
  renderBrief(dir, { force: true });
  const brief = readText(resolve(dir, PATHS.brief));
  const known = briefSection(brief, 'unknowns');
  assert.ok(known.includes('  - Known so far: nothing public [the sales page;'), known);
  assert.ok(known.includes(`  - Day-one verification: ask at http${BS}://x.example/${BS}<?x > ${BS}<!-- ?> ]`), known);
});

// The re-review of e5d445e (2026-11-09), C36c-F2, a regression of e5d445e: each part of a KNOWN-UNKNOWN's Evidence
// cell went through `escapeAnywhere`, which escapes a `<` inside a code span too, and GitHub showed the backslashes:
// a day-one `curl -H "Authorization: Bearer <token>" https://api.example.com/v1/users/<id>`, written by hand into
// the contract as AGENTS.md rule 3 asks, read with a backslash before each `<` and before the `:` of `https`, and
// failed when copied. A code span each part pairs itself is now written as it stands, and nothing after the list
// is in doubt - where a split part puts a URL glued to a span's backticks as well, which GitHub's link would take
// in. On the code before, the spans held backslashes.
test('the brief writes a known unknown\'s day-one command in a code span as written, with nothing after it in doubt', async () => {
  const { makeProject } = await import('./harness.mjs');
  const { appendRow, tableHidden, hiddenLines } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const pi = '<?x > <!-- ?>';
  const curl = `${BT}curl -H "Authorization: Bearer <token>" https://api.example.com/v1/users/<id>${BT}`;
  const cells = {
    'U-1': `Not on the public pricing page; day one: run ${curl} with a live key and read X-RateLimit-Limit`,
    'U-2': `Day one: call ${BT}GET /v1/users/<id>${BT} and read the ${BT}Retry-After${BT} header`,
    // Inside the cell's bracket GitHub links nothing; the day-one part is read without it.
    'U-3': `nothing public [the sales page; day one: ask at http://x.example/a${BT}${pi}${BT}]`,
  };
  const dir = makeProject();
  for (const id of Object.keys(cells)) {
    appendRow(dir, PATHS.discovery, HEADERS.unknowns, [id, `What does the paid tier allow (${id})?`, 'It sizes the paid queue', 'KNOWN-UNKNOWN', `cell ${id}`]);
  }
  // Written by hand, as the reviewing agent writes them: the writers escape each `<` of a cell.
  const file = resolve(dir, PATHS.discovery);
  writeText(file, Object.entries(cells).reduce((text, [id, cell]) => text.replace(`cell ${id}`, cell), readText(file)));
  assert.equal(tableHidden(readText(file), HEADERS.unknowns), null, 'the contract\'s table is in doubt');
  renderBrief(dir, { force: true });
  const brief = readText(resolve(dir, PATHS.brief));
  const known = briefSection(brief, 'unknowns');
  assert.ok(known.includes(`  - Day-one verification: run ${curl} with a live key and read X-RateLimit-Limit`), known);
  assert.ok(known.includes(`  - Day-one verification: call ${BT}GET /v1/users/<id>${BT} and read the ${BT}Retry-After${BT} header`), known);
  assert.ok(known.includes(`  - Day-one verification: ask at http${BS}://x.example/a${BT}${pi}${BT}]`), known);
  const lines = brief.split('\n');
  const read = hiddenLines(lines);
  assert.equal(read.endUnsure, null, 'what follows the known unknowns is in doubt');
  assert.deepEqual(lines.filter((_, i) => read.doubtOf(i)), [], 'lines in doubt');
  assert.equal(read.at[lines.indexOf('## Decision')], null, 'the Decision section is hidden');
});

// The same re-review, C36c-F3, a regression of e5d445e: a gate warning that quotes a code span holding a `<` - a
// reviewer's short quote of `<select>`, the kit's own example - showed a backslash before it in the brief, the
// audits and the package's two files (`renderGateWarnings`). It is now shown as written, and nothing after the
// list is in doubt. On the code before, the warning read with the backslash.
test('the brief prints a gate warning quoting a code span as written, with nothing after it in doubt', async () => {
  const { makeProject } = await import('./harness.mjs');
  const { collectOne } = await import('../lib/collect.mjs');
  const { appendRow, tableHidden, hiddenLines } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BT = String.fromCharCode(96);
  const url = 'https://docs.example.com/select';
  const markdown = `# Select\n\nThe ${BT}<select>${BT} element renders a closed control that can be styled, and an open list that cannot.\n`;
  const dir = makeProject();
  const runScrape = (u) => ({ ok: true, url: u, title: 'Select', markdown, statusCode: 200, transport: 'stub-transport',
    completeness: 'full', omitted: '', cmd: `stub scrape ${u}` });
  assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
  // The Finding rewritten by hand, its quote's `<` raw inside a code span, as a reviewer writes it.
  const file = resolve(dir, PATHS.evidence);
  writeText(file, readText(file).replace(readCorpus(dir).evidence[0].finding, `Only the closed control can be styled [quote: ${BT}<select>${BT} element]`));
  assert.equal(tableHidden(readText(file), HEADERS.evidence), null, 'the evidence table is in doubt');
  appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'Can the select element be styled?', 'It decides the widget', 'CLOSED', 'E-01']);
  const verdict = runPreflight(dir, { corpus: readCorpus(dir), env: {} });
  assert.ok(verdict.warnings.some((f) => f.rule === 'quote-too-short'), 'no quote-too-short warning');
  renderBrief(dir, { verdict, force: true });
  const brief = readText(resolve(dir, PATHS.brief));
  assert.ok(brief.includes(`(E-01): E-01 quotes "${BT}<select>${BT} element" - `), brief.slice(0, 1500));
  const lines = brief.split('\n');
  const read = hiddenLines(lines);
  assert.equal(read.endUnsure, null, 'what follows the gate\'s warnings is in doubt');
  assert.deepEqual(lines.filter((_, i) => read.doubtOf(i)), [], 'lines in doubt');
  assert.equal(tableHidden(brief, ['Claim', 'Source', 'Type']), null, 'the verified table is in doubt');
});

// The re-review of 86ffe70 (2026-11-09), C36d-F1, through a known unknown's part: each part of a KNOWN-UNKNOWN's
// Evidence cell keeps the code spans it pairs itself (`escapeAroundCode`), and it paired some GitHub does not: between
// runs of 81 backticks, and, once the part stands alone as a list item of the brief, spans cmark-gfm's closer search
// refuses there. Their `<` went out raw, and GitHub hid the rest of the brief, its Decision section with it, while the
// kit read nothing in doubt. Each cell is shown whole in the contract - U-1's runs of 80 pair, and in each other cell a
// run in its day-one part closes its first run, so GitHub pairs one span over the rest - and each part is now written
// with that `<` escaped, but for the spans GitHub pairs: between runs of 80, and the LaTeX-style quote's `<b>` (the
// contract and the brief rendered in both modes, 2026-11-09). On the code before, four parts held raw HTML.
test("the brief escapes a known unknown's raw HTML where GitHub pairs no code span around it, with nothing after it in doubt", async () => {
  const { makeProject } = await import('./harness.mjs');
  const { appendRow, tableHidden, hiddenLines } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const SQ = String.fromCharCode(39);
  const t = (n) => BT.repeat(n);
  const pi = '<?x > <!-- ?>';
  const esc = `${BS}<?x > ${BS}<!-- ?>`;
  const q1 = (x) => `${t(1)} x ${t(2)}a${t(3)}b${t(2)} ${t(3)}c ${x}${t(3)} d`;
  const q5 = (x) => `Open a fence with ${t(3)}, quote a backtick as ${t(2)} ${t(1)} ${t(2)}, and write ${t(1)}${x}${t(1)} for a PI`;
  const latex = (x) => `the docs say ${t(2)}use the tags${SQ}${SQ}: ${BT}<b>${BT} and ${BT}${x}${BT} here`;
  // Each cell as written by hand, and the line of the brief its part GitHub shows the `<` of is written as.
  const cells = {
    'U-1': [`Day one: run ${t(80)} ${pi} ${t(80)} with a live key`, `  - Day-one verification: run ${t(80)} ${pi} ${t(80)} with a live key`],
    'U-2': [`Not public: ${t(2)}x ${t(81)} ${pi} ${t(81)}; day one: run ${t(2)} now`, `  - Known so far: Not public: ${t(2)}x ${t(81)} ${esc} ${t(81)};`],
    'U-3': [`Known so far: ${q1(pi)}; day one: run ${t(1)} now`, `  - Known so far: ${q1(esc)};`],
    'U-4': [`${q5(pi)}; day one: run ${t(3)} now`, `  - Known so far: ${q5(esc)};`],
    'U-5': [`${latex(pi)}; day one: ask sales ${t(2)} now`, `  - Known so far: ${latex(esc)};`],
  };
  const dir = makeProject();
  for (const id of Object.keys(cells)) {
    appendRow(dir, PATHS.discovery, HEADERS.unknowns, [id, `What does the paid tier allow (${id})?`, 'It sizes the paid queue', 'KNOWN-UNKNOWN', `cell ${id}`]);
  }
  // Written by hand, as the reviewing agent writes them: the writers escape each `<` of a cell.
  const file = resolve(dir, PATHS.discovery);
  writeText(file, Object.entries(cells).reduce((text, [id, [cell]]) => text.replace(`cell ${id}`, cell), readText(file)));
  assert.equal(tableHidden(readText(file), HEADERS.unknowns), null, "the contract's table is in doubt");
  renderBrief(dir, { force: true });
  const brief = readText(resolve(dir, PATHS.brief));
  const known = briefSection(brief, 'unknowns').split('\n');
  for (const [id, [, line]] of Object.entries(cells)) assert.ok(known.includes(line), `${id}: ${known.join('\n')}`);
  const lines = brief.split('\n');
  const read = hiddenLines(lines);
  assert.equal(read.endUnsure, null, 'what follows the known unknowns is in doubt');
  assert.deepEqual(lines.filter((_, i) => read.doubtOf(i)), [], 'lines in doubt');
  assert.equal(read.at[lines.indexOf('## Decision')], null, 'the Decision section is hidden');
});

// The re-review of 86ffe70 (2026-11-09), C36d-F1, high, a regression of 86ffe70, by the route from outside: a server's
// `Content-Type` charset, which the keyless transport names in a partial capture's `omitted`, is copied into the
// `partial-only` warning, which keeps the code spans it pairs itself. A label holding raw HTML between runs of 81
// backticks, or in a span cmark-gfm's closer search refuses, went out raw, and GitHub hid the brief's verified table,
// its judged sections and all after them in both modes, while the kit judged the brief (each brief rendered
// 2026-11-09). That `<` is now escaped, and kept between runs of 80, a span GitHub pairs. On the code before, four
// warnings held raw HTML.
test('the brief prints a charset quoted where GitHub pairs no code span with its raw HTML escaped, and its verified table judged', async () => {
  const { makeProject } = await import('./harness.mjs');
  const { collectOne } = await import('../lib/collect.mjs');
  const { appendRow, upsertRow, tableHidden, hiddenLines } = await import('../lib/corpus.mjs');
  const { HEADERS } = await import('../lib/core.mjs');
  const BS = String.fromCharCode(92);
  const BT = String.fromCharCode(96);
  const SQ = String.fromCharCode(39);
  const t = (n) => BT.repeat(n);
  const pi = '<?x > <!-- ?>';
  const esc = `${BS}<?x > ${BS}<!-- ?>`;
  const labels = [
    (x) => `run ${t(81)} ${x} ${t(81)} now`,
    (x) => `${t(1)} x ${t(2)}a${t(3)}b${t(2)} ${t(3)}c ${x}${t(3)} d`,
    (x) => `Open a fence with ${t(3)}, quote a backtick as ${t(2)} ${t(1)} ${t(2)}, and write ${t(1)}${x}${t(1)} for a PI.`,
    (x) => `the docs say ${t(2)}use the tags${SQ}${SQ}: ${BT}<b>${BT} and ${BT}${x}${BT} here`,
  ];
  const cases = [...labels.map((label) => [label(pi), label(esc)]), [`run ${t(80)} ${pi} ${t(80)} now`, `run ${t(80)} ${pi} ${t(80)} now`]];
  const url = 'https://docs.example.com/limits';
  const markdown = '# Limits\n\nThe free tier allows 10 requests per minute for each key, and the paid tier allows 100.\n';
  for (const [label, shown] of cases) {
    const dir = makeProject();
    const omitted = `the page declares charset "${label}", which TextDecoder does not know - decoded as UTF-8`;
    const runScrape = (u) => ({ ok: true, url: u, title: 'Limits', markdown, statusCode: 200, transport: 'stub-transport',
      completeness: 'partial', omitted, cmd: `stub scrape ${u}` });
    assert.equal(collectOne(dir, url, { runScrape, corpus: readCorpus(dir) }).status, 'collected');
    const row = readCorpus(dir).evidence[0];
    upsertRow(dir, PATHS.evidence, HEADERS.evidence, ['E-01', row.retrieved, 'P', url, 'The free tier allows 10 requests a minute for each key.', row.raw]);
    appendRow(dir, PATHS.discovery, HEADERS.unknowns, ['U-1', 'What is the free tier rate limit?', 'It sizes the client queue', 'CLOSED', 'E-01']);
    const verdict = runPreflight(dir, { corpus: readCorpus(dir), env: {} });
    renderBrief(dir, { verdict, force: true });
    const brief = readText(resolve(dir, PATHS.brief));
    assert.ok(brief.includes(`partial captures (omitted: the page declares charset "${shown}", which`), `${label.slice(0, 40)}: ${brief.slice(0, 1500)}`);
    const lines = brief.split('\n');
    const read = hiddenLines(lines);
    assert.equal(read.endUnsure, null, `${label.slice(0, 40)}: what follows the gate's warnings is in doubt`);
    assert.deepEqual(lines.filter((_, i) => read.doubtOf(i)), [], `${label.slice(0, 40)}: lines in doubt`);
    assert.equal(tableHidden(brief, ['Claim', 'Source', 'Type']), null, `${label.slice(0, 40)}: the verified table is in doubt`);
  }
});

// Named not covered by ADR-0252 (the sweep of its class, 2026-11-10): renderBrief read the brief it would replace with a
// reader that answered the empty text for a reading another program refused for a moment. The empty text is a
// `template`, so an authored brief was drafted over without --force, its answers gone and no backup kept. A brief that
// is there and cannot be read is now refused, FILE_UNREADABLE, with nothing written - with --force too, which keeps a
// backup of what it replaces (ADR-0252, amended). On the code before, the draft went over the answers.
test('an authored brief another program will not let the drafter read is never drafted over: the drafter refuses it, --force too', () => {
  const dir = makePassingProject();
  const file = resolve(dir, PATHS.brief);
  renderBrief(dir, { force: true });
  writeText(file, readText(file).replace(/\*\*TODO\*\* - [^\n]*/g, 'Answered by the reviewer, by hand.'));
  const authored = fs.readFileSync(file, 'utf8');
  assert.equal(briefState(authored), 'authored', 'the premise: the brief is authored');
  const corpus = readCorpus(dir);
  for (const force of [false, true]) {
    const real = fs.readFileSync;
    let refused = 0;
    fs.readFileSync = function (p, ...rest) {
      if (typeof p === 'string' && path.resolve(p) === file) {
        refused += 1;
        throw Object.assign(new Error(`EBUSY: resource busy or locked, open '${p}'`), { code: 'EBUSY' });
      }
      return real.call(this, p, ...rest);
    };
    let refusal = null;
    try { renderBrief(dir, { force, corpus }); } catch (err) { refusal = err; } finally { fs.readFileSync = real; }
    const label = force ? '--force' : 'a draft';
    assert.ok(refused >= 1, `${label}: the premise: no reading of the brief was refused`);
    assert.equal(fs.readFileSync(file, 'utf8'), authored, `${label} was written over an authored brief it could not read`);
    assert.deepEqual(fs.readdirSync(path.dirname(file)).filter((name) => name.startsWith('BRIEF.md.bak')), [], `${label}: a backup was written`);
    assert.equal(refusal?.code, 'FILE_UNREADABLE', `${label}: ${refusal?.message ?? 'written'}`);
    assert.match(refusal.message, /BRIEF\.md cannot be read \(EBUSY\) - another program may be holding it/);
  }
  // The other program lets go: the authored brief is refused without --force, as it always was.
  assert.equal(renderBrief(dir).written, false, 'an authored brief was drafted over without --force');
});
