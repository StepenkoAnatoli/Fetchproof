// credits.mjs - what a run does when the paying provider runs dry (ADR-0086, ADR-0129).
//
// The ONE owner of a run's exhaustion state: whether it switched transports once
// (`fellBack`) or stopped (`stopped`), the accounting the summary prints (`uncollected`,
// `skippedSearches`), and the one `credits-exhausted` row the failure log keeps per run.
// The coordinator (`research-run.mjs`) sequences the run and asks this policy which
// provider serves each call; `bin/research.mjs` reads the state back off the run result
// and prints the two ways forward. Decision, record and message live together here
// because they may not drift apart: the switch happens once, mid-run, and a run that
// records a switch it did not make is a run whose failure log lies.
//
// Credits run out mid-run. Firecrawl answers 402, and its CLI passes on only the text
// "Insufficient credits ...", so the provider that was asked says what exhaustion looks like
// (`creditsExhausted`, read by `ranDry`) - the status never reaches the kit. Until 2026-09-28
// every page after that point was recorded as failed; and until 2026-12-26 only the transport
// that fetches was asked, so with the searches on another account an empty one paused nothing:
// each request queued was failed for good on it (the phase-2 review of the collection, F3).
//
// A fallback that fetches but cannot search - the browser - takes the pages, and the
// exhausted adapter's searches go where a run on that fallback sends its own
// (`searcherFor`: the keyless route). Until ADR-0295 the refused search was asked nowhere
// else, so a run whose credits were gone when it searched found no page to fetch.

import { searcherFor } from './transport.mjs';

/** Whether `provider` says, in its vendor's words, that its account ran dry. One that has no account never does. */
export const ranDry = (provider, text) => Boolean(provider?.creditsExhausted?.(text));

/**
 * The exhaustion policy for one run. `ask` is the search function the coordinator built
 * (rate-limit patience included); `record` writes one row to the failure log.
 * `fallbackSearcher` is a caller's own answer to who searches after the switch; left out,
 * it is `searcherFor(fallbackAdapter)`. `goOn` says that the run was told not to stop
 * (`--fallback`), also where the transport that fetches has no account to run dry.
 */
export function creditsPolicy({ adapter, fallbackAdapter = null, fallbackSearcher = null, goOn = Boolean(fallbackAdapter), ask, record = () => {}, log = () => {} }) {
  let fellBack = null;
  const searcher = fallbackSearcher ?? searcherFor(fallbackAdapter);
  // No fallback given - the default on a local run (ADR-0129): exhaustion STOPS the run, so
  // the operator decides between topping up and the free transports. Every later search is
  // not run and every later page is not attempted; they are `uncollected`, never failed and
  // never spent. The first refusal is recognised whether or not there is somewhere to switch
  // to; until 2026-10-02 a run with no fallback tried every remaining page and was refused
  // each time.
  let stopped = null;

  /** The provider fetching now: after a switch, the exhausted adapter's place is taken. */
  const live = (provider) => (fellBack && provider === adapter ? fallbackAdapter : provider);

  /**
   * The ONE transition: switch to the fallback (ADR-0086) or stop (ADR-0129). Whichever it
   * is, it happens once - a second exhaustion is refused by the guard, because there is
   * nowhere left to go. The fallback stands in for the transport that fetches, and for no
   * other `provider` that ran dry.
   */
  const onExhaustion = (text, during, provider = adapter) => {
    if (fellBack || stopped) return;
    const error = String(text ?? '').slice(0, 300);
    const instead = provider === adapter ? fallbackAdapter : null;
    if (!instead) {
      stopped = { reason: 'credits exhausted', provider: provider.name, during, uncollected: 0, skippedSearches: 0 };
      log(`  credits ran out on ${provider.name} (during ${during}) - stopped: nothing else is fetched until you top up, or run again with --fallback`);
    } else {
      fellBack = { from: adapter.name, to: instead.name, reason: 'credits exhausted' };
      log(`  credits ran out on ${adapter.name} (during ${during}) - ${instead.name} takes its place for the rest of this run; each capture records the transport that fetched it`);
    }
    record({
      at: new Date().toISOString(), op: 'credits-exhausted', provider: provider.name,
      ...(instead ? { fallback: instead.name } : { action: 'stopped' }),
      error,
    });
  };

  /** Nobody answered a search, and `provider`, asked for it, ran dry at it: the run stops under its name, unless it was told to go on. */
  const onUnanswered = (provider, error, text) => { if (!goOn) onExhaustion(error, `search "${text}"`, provider); };

  /**
   * A search the exhausted adapter can no longer answer, asked of whoever searches in its
   * place. Where that is not the fallback itself, the switch says so once, and `fellBack`
   * names the searcher - from the first search it is asked, so never for a run whose
   * credits lasted until it was fetching.
   */
  const askInstead = (text) => {
    if (searcher !== fallbackAdapter && !fellBack.searches) {
      fellBack = { ...fellBack, searches: searcher.name };
      log(`  ${fallbackAdapter.name} does not search - ${searcher.name} answers ${adapter.name}'s searches for the rest of this run`);
    }
    return { r: ask(searcher, text), provider: searcher };
  };

  /**
   * Ask, and on exhaustion switch and ask again in the same breath. A search provider that
   * is not the exhausted adapter - SerpAPI beside it, one the operator chose - is asked as
   * before. A stopped run has nothing more to ask: its refusal is the answer.
   */
  const askLive = (provider, text) => {
    if (fellBack && provider === adapter) return askInstead(text);
    const r = ask(provider, text);
    if (!r.ok && provider === adapter && ranDry(provider, r.error)) {
      onExhaustion(r.error, `search "${text}"`);
      if (!stopped) return askInstead(text);
    }
    return { r, provider };
  };

  return {
    live,
    onExhaustion,
    onUnanswered,
    askLive,
    /** One more page the stopped run will not attempt. Counted here, and only here. */
    countUncollected() { if (stopped) stopped.uncollected += 1; },
    /** One more search the stopped run will not run. */
    countSkippedSearch() { if (stopped) stopped.skippedSearches += 1; },
    /** `{ from, to, reason }` once the run switched transports (ADR-0086), with `searches`
     *  naming who answers searches in its place where `to` does not (ADR-0295), else null. */
    get fellBack() { return fellBack; },
    /** `{ reason, provider, during, uncollected, skippedSearches }` once exhaustion stopped
     *  the run (ADR-0129), else null. */
    get stopped() { return stopped; },
  };
}
