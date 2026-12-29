// mcp.mjs - the collector as a Model Context Protocol server.
//
// EVERY DESIGN CHOICE HERE IS CITED, because this module is the first thing in the
// repository built from an approved brief rather than from a plan. The brief is
// `docs/decisions/2026-09-21-agent-interface/research/BRIEF.md`; the E-numbers below are
// its evidence rows, and each one points at a cached page anybody can re-read.
//
// STDIO, NOT STREAMABLE HTTP (E-01, E-03).
//
// "Protocol semantics are identical on every transport" (E-03), so this is an operational
// choice rather than a capability one. A stdio server is a subprocess the client launches
// on the operator's own machine; a remote one needs the whole OAuth 2.1 chain before an
// agent can say hello - a 401 with `WWW-Authenticate`, a Protected Resource Metadata
// document, authorization-server discovery, client registration or DCR, and a browser
// consent round trip (E-01). That is an identity product. Nothing asked for one.
//
// THE CREDENTIAL IS THE ONE WE ALREADY HAVE (E-01).
//
// "For MCP servers using the STDIO transport, you can use environment-based credentials"
// - so `tokenFromEnv` is not a shortcut here, it is the documented route. No token
// reaches a tool argument, and `x-mcp-header` is deliberately unused: the tools spec
// warns developers SHOULD NOT mark tokens that way "as header values are visible to
// network intermediaries" (E-04).
//
// TWO TOOLS, NOT ONE.
//
// `collect` starts a run and returns its id; `fetch_corpus` takes that id and returns a
// link. A server "cannot initiate JSON-RPC requests" (E-03), so there is no "I will call
// you back" - the alternative to two calls is one call held open for several minutes, and
// an agent whose process dies mid-call has then lost a run it paid for. Two calls give it
// something to retry against.
//
// A LINK, NEVER THE BYTES (E-04).
//
// A corpus ZIP is tens of kilobytes. `resource_link` returns a URI the client fetches,
// and embedding is permitted but the specification "states no maximum size anywhere" - so
// a `file://` URI is the defensible option rather than the merely available one.
//
// THE PROTOCOL VERSION IS PINNED (E-05).
//
// Version is declared per request with no handshake; a server that cannot serve one MUST
// answer `UnsupportedProtocolVersionError` (-32022) listing what it does support. Same
// discipline as pinning `X-GitHub-Api-Version` on the GitHub side, for the same reason:
// this protocol has already broken compatibility once.

import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { dispatchCollection, getRunSummary, fetchCorpus, tokenFromEnv, namingToken, redact, DispatchError, queriesInput, keyShapedInput, usableOutDir, savedNote, PARTIAL_KEPT, NOT_THE_COLLECTORS } from './dispatch.mjs';
import { KIT_VERSION, tempBase } from './core.mjs';
import { checkClientRef } from './artifact.mjs';
import { REVIEWED_MEANS } from './artifact-state.mjs';
import { heldKeys } from './machine.mjs';
import { printable, printableJson, cleanStrings } from './render.mjs';

// What remains after a PASS, and what a warning says, in the words collect-remote prints too (ADR-0232).
import { whatRemains, noteLines } from './dispatch.mjs';

/**
 * DUAL-ERA, and the reason is that the specification is ahead of every client.
 *
 * E-05 splits the world: **modern** revisions (`2026-07-28` and later) carry version and
 * capabilities as per-request metadata; **legacy** ones (`2025-11-25` and earlier)
 * establish a session with an `initialize` handshake. It names the third option too - "a
 * **dual-era** implementation that supports both".
 *
 * The first version of this server implemented modern only, correctly, from the
 * specification. It could not be called by anything that exists. The official SDK at
 * v1.30.0 declares LATEST_PROTOCOL_VERSION `2025-11-25` and opens with `initialize`, so
 * driving this server with it produced, in full:
 *
 *     MCP error -32601: unknown method initialize
 *
 * A server nothing can call is not a conformant server, it is an unreachable one. Same
 * shape as building the workflow against an npm package named `firecrawl`: read from the
 * documentation, never exercised against reality, wrong in the one way that matters.
 */
export const MODERN_VERSION = '2026-07-28';
export const LEGACY_VERSION = '2025-11-25';

/**
 * Every revision this server will serve, newest first.
 *
 * 2025-06-18 since 2026-09-27 (docs/decisions/2026-09-27-mcp-protocol-versions, ADR-0049):
 * nothing 2025-11-25 changed touches what this server does (E-01), and a client on the official
 * SDK up to 1.24.0 asks for 2025-06-18 and refuses 2025-11-25 (E-04). Answering it anything
 * else disconnected it; the specification requires the echo from a server that supports the
 * version (E-03). 2025-03-26 is not served: these results carry structuredContent and
 * resource_link, both new in 2025-06-18 (E-02).
 */
export const SUPPORTED_VERSIONS = Object.freeze([MODERN_VERSION, LEGACY_VERSION, '2025-06-18']);

/** JSON-RPC error codes. -32022 is MCP's, the rest are JSON-RPC's own. */
export const ERRORS = Object.freeze({
  PARSE: -32700,
  INVALID_REQUEST: -32600,
  METHOD_NOT_FOUND: -32601,
  INVALID_PARAMS: -32602,
  INTERNAL: -32603,
  UNSUPPORTED_PROTOCOL_VERSION: -32022,
});

export const SERVER_INFO = Object.freeze({
  name: 'fetchproof',
  title: 'Fetchproof collector',
  version: KIT_VERSION,
});

/**
 * The tool surface.
 *
 * `inputSchema` is a 2020-12 JSON Schema object with `additionalProperties: false` - the
 * spec's recommended shape, and the one that refuses a caller who invents a parameter
 * rather than silently ignoring it. There is no `token` property and there never will be.
 */
export const TOOLS = Object.freeze([
  {
    name: 'collect',
    title: 'Collect research evidence',
    description:
      'Start a research collection on GitHub Actions. Returns the workflow run id immediately; '
      + 'the run takes minutes. Call fetch_corpus with that id to get the result. '
      + 'The corpus that comes back is NOT approved research: the agent must review it before anything is built from it.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['repository', 'topic'],
      properties: {
        repository: { type: 'string', description: 'owner/name of the repository holding the collector workflow' },
        topic: { type: 'string', minLength: 1, description: 'What to research. Visible to anyone who can read that repository.' },
        prefer: { type: 'string', description: 'Optional, comma-separated. Domains that OWN the fact - e.g. "tavily.com". On a shared host name the path - "github.com/actions/upload-artifact", not "github.com". Ranked above pages merely about it.' },
        queries: { type: 'array', items: { type: 'string' }, description: 'Optional. The actual search queries. Without them the topic is used verbatim, which matches the words rather than the subject when the topic is made of common ones.' },
        urls: { type: 'array', items: { type: 'string' }, description: 'Optional. Pages you already know (http or https), fetched directly instead of searched - an API response, a changelog post. Each counts against max_pages. With urls and no queries, nothing is searched. Visible to anyone who can read that repository, like the topic: never a signed or token-bearing URL. Text shaped like a key is refused, in this and in every other argument: such a run would pay and end without a package.' },
        prior: { type: 'string', description: 'Optional. What you EXPECT the evidence to say, and what you know you cannot know yet. Registered on the runner and chained ahead of the first page, so it can only be supplied now. Nothing grades it - being wrong is the point (ADR-0039).' },
        max_pages: { type: 'integer', minimum: 1, maximum: 25, description: 'Pages to collect, at most what depth allows. Each costs at least one credit, a PDF one more for each of its pages. Default 8.' },
        // Every tier research.mjs has, as collect.yml and collect-remote offer them: without deep a
        // remote run collected at most normal's 10 pages, whatever max_pages said (independent audit
        // 2026-11-04, FP-055 (F-8); ADR-0232).
        depth: { type: 'string', enum: ['probe', 'quick', 'normal', 'deep'], description: 'Collection tier: the most pages a run collects - probe 2, quick 4, normal 10, deep 25; max_pages can only lower it. Default quick.' },
        client_ref: { type: 'string', description: 'Optional caller reference. PUBLIC: it becomes the run and artifact name, so never put the subject in it.' },
        runner: { type: 'string', enum: ['ubuntu-latest', 'windows-latest'] },
      },
    },
  },
  {
    name: 'fetch_corpus',
    title: 'Fetch a collected corpus',
    description:
      'Fetch the artifact a completed collection produced, validate it, and return a link to it. '
      + 'Reports whether the run is still going rather than blocking. '
      + 'ALWAYS read buildAuthorized in the result: false means do not build from this, and it is false for '
      + 'everything the collector makes, so true is a package something else put on the run.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      required: ['repository', 'workflow_run_id'],
      properties: {
        repository: { type: 'string', description: 'owner/name' },
        workflow_run_id: { type: 'integer', minimum: 1, description: 'The id `collect` returned' },
        out_dir: { type: 'string', description: 'Where to save the package: a folder on this machine, not a share. No file there is replaced. Default: a new private folder in the system temp directory.' },
      },
    },
  },
]);

// ---------------------------------------------------------------- framing

/**
 * A JSON-RPC result. Its `structuredContent` is redacted string by string, as `err` redacts its
 * message: a package's problems and the run's status and page reach the agent there as data, and
 * went out neither redacted nor escaped, where the text beside them was both (a residual of #442,
 * named in ADR-0200's consequences; ADR-0218). The escape is the stdio loop's, written as JSON's
 * own, so the data keeps its value.
 */
export function ok(id, result) {
  if (result?.structuredContent === undefined) return { jsonrpc: '2.0', id, result };
  return { jsonrpc: '2.0', id, result: { ...result, structuredContent: cleanStrings(result.structuredContent, redact) } };
}

/** A JSON-RPC error. `data` is optional and never carries a credential. */
export function err(id, code, message, data = undefined) {
  const payload = { jsonrpc: '2.0', id, error: { code, message: redact(message) } };
  if (data !== undefined) payload.error.data = data;
  return payload;
}

/**
 * The version check, run before anything else touches a request.
 *
 * Returns null when the request may proceed. The error it builds is the exact shape the
 * spec defines - `data.supported` and `data.requested` - because a client is expected to
 * read `supported` and retry, and a message it has to parse English out of defeats that.
 */
export function versionProblem(message) {
  const requested = message?.params?._meta?.['io.modelcontextprotocol/protocol-version']
    ?? message?._meta?.['io.modelcontextprotocol/protocol-version']
    ?? null;
  // Absent is permitted: a client MAY call `server/discover` first, and MAY also just
  // invoke a method inline. A LEGACY client never sends this at all - it settled the
  // version once, at `initialize`. Refusing an unstated version would make this server
  // stricter than the protocol and would reject every client that exists today.
  if (requested === null || SUPPORTED_VERSIONS.includes(requested)) return null;
  return {
    code: ERRORS.UNSUPPORTED_PROTOCOL_VERSION,
    message: 'Unsupported protocol version',
    data: { supported: [...SUPPORTED_VERSIONS], requested },
  };
}

/**
 * Text content, the ordinary tool result item. A value that is not a string is written as JSON,
 * redacted string by string and with each character `printable` escapes as JSON's own escape:
 * `collect`'s text carried the run's page as the dispatch answered it, and `JSON.stringify` leaves
 * U+2028 and the tag characters raw (the fresh-eyes review of #441 and #442, C5-F1; ADR-0218).
 */
const text = (value) => ({
  type: 'text',
  text: typeof value === 'string' ? value : printableJson(JSON.stringify(cleanStrings(value, redact), null, 2)),
});

// Text from a package, an error or the network, as the agent reads it: redacted, then escaped, field
// by field - an escape ends the word a credential's pattern starts at (render.mjs). The diagnostics of
// a package that did not validate, and an error's message, went out redacted only, so a manifest key
// or an artifact's name holding a line feed or U+2028 wrote a line of its own into the text, this
// server's own PASS sentence among them (re-review of #442, second pass, 2026-11-06); so did the run's
// status, conclusion and page (the fresh-eyes review of #441 and #442, C5-F1). `asGiven` is the
// caller's own folder, printed as given.
const shown = (value, asGiven = []) => printable(redact(value), { asGiven: asGiven.map(redact) });

/**
 * A link to a file on this machine.
 *
 * `file://` because this server is stdio and therefore local (E-01): the client can open
 * the path it is handed. The spec warns that a link a tool returns "is not guaranteed to
 * appear in the results of a `resources/list` request", so the URI is the handle - there
 * is nothing to rediscover it by.
 *
 * The URI is built by the platform's own encoder rather than by concatenation (rank 13,
 * `docs/review-2026-10-04-gap-audit.md`). Pasting `file:///` onto the path made a `#` end the
 * path and start a fragment (a package at `q#1/corpus.zip` produced a link to `q`) and a `?`
 * start a query, left a space unencoded, and anchored a RELATIVE path at the filesystem root
 * instead of the working directory. `pathToFileURL` escapes exactly what a URI must escape and
 * resolves against the working directory, so the link addresses the file the tool wrote.
 */
export function resourceLink(file, { name, description }) {
  return {
    type: 'resource_link',
    uri: pathToFileURL(path.resolve(String(file))).href,
    name,
    description,
    mimeType: 'application/zip',
  };
}

// ---------------------------------------------------------------- the methods

/**
 * `handle(message, deps)` -> a response object, or null for a notification.
 *
 * Pure apart from the injected deps, so every path below is tested without a subprocess,
 * a socket or a credential.
 */
export async function handle(message, {
  dispatch = dispatchCollection,
  summary = getRunSummary,
  corpus = fetchCorpus,
  env = process.env,
  // One stdio process serves one client, so one session object is the whole of session
  // state. A caller that omits it gets a throwaway - which is right for a single call and
  // wrong for a connection, and `createStdioLoop` supplies a real one.
  session = { version: null },
} = {}) {
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    return err(message?.id ?? null, ERRORS.INVALID_REQUEST, 'not a JSON-RPC 2.0 request');
  }
  // A notification has no id and takes no response - including `notifications/cancelled`,
  // which is how a stdio client abandons work (E-03). Nothing here is cancellable yet:
  // `collect` returns in one round trip and `fetch_corpus` is a download.
  if (message.id === undefined || message.id === null) return null;

  const bad = versionProblem(message);
  if (bad) return err(message.id, bad.code, bad.message, bad.data);

  switch (message.method) {
    case 'initialize': {
      // THE LEGACY HANDSHAKE. Removed in `2026-07-28` and spoken by every shipped client.
      //
      // The client sends the version it wants and REFUSES a reply carrying one it does
      // not support - `SUPPORTED_PROTOCOL_VERSIONS.includes(result.protocolVersion)` in
      // the official SDK, which throws otherwise. So the reply echoes the request when it
      // is serveable, and otherwise offers the legacy revision rather than this server's
      // preferred one: answering a legacy client with `2026-07-28` is a correct statement
      // of preference and a guaranteed disconnection.
      const asked = message.params?.protocolVersion ?? null;
      const agreed = SUPPORTED_VERSIONS.includes(asked) ? asked : LEGACY_VERSION;
      session.version = agreed;
      return ok(message.id, {
        protocolVersion: agreed,
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_INFO.name, version: SERVER_INFO.version },
        instructions:
          'Use collect to start a research collection, then fetch_corpus with the run id it returns. '
          + 'What comes back is collected EVIDENCE, not approved research: read buildAuthorized, and do not build while it is false.',
      });
    }

    case 'server/discover':
      // MUST be implemented (E-05). A client MAY call it first to learn versions up front.
      return ok(message.id, {
        protocolVersions: [...SUPPORTED_VERSIONS],
        serverInfo: SERVER_INFO,
        capabilities: { tools: {} },
      });

    case 'tools/list':
      return ok(message.id, { tools: TOOLS.map((t) => ({ ...t })) });

    case 'tools/call':
      return callTool(message, { dispatch, summary, corpus, env });

    case 'ping':
      // A keep-alive during a long operation. Cheap, and its absence is the kind of thing
      // that makes a client give up on a healthy server.
      return ok(message.id, {});

    default:
      return err(message.id, ERRORS.METHOD_NOT_FOUND, `unknown method ${message.method}`);
  }
}

async function callTool(message, deps) {
  const { name, arguments: args = {} } = message.params ?? {};
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return err(message.id, ERRORS.INVALID_PARAMS, `unknown tool ${name}`);

  // Arguments that fail the schema are a TOOL result the model can read and correct, not a
  // protocol error a client raises as an exception (SEP-1303, 2025-11-25; E-01 of
  // docs/decisions/2026-09-27-mcp-protocol-versions). An unknown tool, above, stays one.
  const invalid = validateArgs(tool, args);
  if (invalid) return ok(message.id, { isError: true, content: [text(`${invalid}. Call ${name} again with arguments its inputSchema allows.`)] });

  const { token, from, detail } = tokenFromEnv(deps.env);
  if (!token) {
    // An absent credential is a TOOL failure, not a protocol error: the request was
    // well-formed and the server understood it. `isError` is how a tool says so, and it
    // leaves the model something to relay instead of an opaque -32603.
    return ok(message.id, {
      isError: true,
      content: [text(`${detail}. Set it in the environment before launching this server; there is no token parameter.`)],
    });
  }

  try {
    if (name === 'collect') {
      const queries = queriesInput({ queries: args.queries ?? [], urls: args.urls ?? [] });
      if (queries.error) return ok(message.id, { isError: true, content: [text(redact(`${queries.error}. urls takes page addresses starting with https://`))] });
      const keyed = keyShapedInput([...['topic', 'prior', 'prefer', 'client_ref'].map((key) => [key, args[key]]),
        ...['queries', 'urls'].flatMap((key) => (args[key] ?? []).map((value, i) => [`${key}[${i}]`, value]))], heldKeys(deps.env));
      if (keyed) return ok(message.id, { isError: true, content: [text(redact(`${keyed.error}\n\nfix: ${keyed.remedy}`))] });
      const started = await deps.dispatch({
        repository: args.repository,
        inputs: {
          topic: args.topic,
          max_pages: args.max_pages ?? 8,
          depth: args.depth ?? 'quick',
          runner: args.runner ?? 'ubuntu-latest',
          client_ref: args.client_ref ?? '',
          prior: args.prior ?? '',
          prefer: args.prefer ?? '',
          queries: queries.value ?? '',
        },
        token,
      });
      return ok(message.id, {
        structuredContent: started,
        content: [text({
          ...started,
          note: 'Collection has started and takes minutes. Call fetch_corpus with this workflow_run_id. '
            + 'The corpus it returns is evidence, not approved research.',
        })],
      });
    }

    // fetch_corpus - the folder first, so an unusable one costs no GitHub call. Checked, not
    // created: a run that cannot be read, has nothing to fetch yet or whose artifact expired
    // leaves no folder (#295); fetchCorpus creates it once there is a package to write.
    // Resolved first, so a refusal quotes the absolute folder, which the catch prints as given.
    // Each request below - the run, its artifacts, the download - ends within its own deadline, as
    // `collect`'s dispatch does, in a TIMEOUT the catch reports: one that hung held the call, and every
    // call queued behind it, for as long as it hung (independent audit 2026-11-04, F06; ADR-0223).
    const outDir = args.out_dir === undefined ? undefined : usableOutDir(path.resolve(args.out_dir), { create: false });
    let state;
    try {
      state = await deps.summary({ repository: args.repository, runId: args.workflow_run_id, token });
    } catch (error) {
      // A 404 for the number `collect` has just returned may be GitHub not showing the run yet, which
      // collect-remote's watch retries for a run it dispatched (ADR-0232). This server cannot tell that
      // number from one typed, so the words cover both, the run just started first: the typed number's
      // words alone sent an agent to fix a token that is fine, or told it the number is no run with
      // `collect` the only call left (the phase-2 review of the remote route, 2026-11-10, F5; ADR-0243,
      // amended).
      if (!(error instanceof DispatchError) || error.code !== 'HTTP' || error.status !== 404) throw error;
      throw new DispatchError(error.code, error.message, {
        status: error.status,
        remedy: `if collect started run ${args.workflow_run_id} a moment ago, GitHub may not show it yet - call fetch_corpus again in a moment`
          + `${error.remedy ? `; if it still answers 404: ${error.remedy}` : ''}`,
      });
    }
    if (state.status !== 'completed') {
      // GitHub's `waiting` is a run a protection rule of its environment holds, which a call a moment later does not
      // change: where the rule is a required reviewer, a person has to act (the phase-2 review of the docs, round 3,
      // 2026-12-23, finding 6).
      const next = state.status === 'waiting'
        ? `a protection rule of its environment on GitHub holds it, for one until somebody approves it. Open ${shown(state.htmlUrl ?? 'the run')} to see which; call again once it runs.`
        // 30 collections of this repository, by GitHub's record of their jobs (read 2026-12-29): 19 to 77 seconds, half of them under 30.
        : 'wait 30 seconds, then call again. Most runs end within two minutes; one that reads many pages can take far longer.';
      return ok(message.id, {
        structuredContent: { status: state.status, workflowRunId: args.workflow_run_id, ready: false },
        content: [text(`The run is ${shown(state.status)}. Nothing to fetch yet - ${next}`)],
      });
    }
    if (state.conclusion !== 'success') {
      return ok(message.id, {
        isError: true,
        structuredContent: { status: state.status, conclusion: state.conclusion, ready: false },
        content: [text(`The run finished ${shown(state.conclusion)}. No corpus was produced; open ${shown(state.htmlUrl ?? 'the run')} and read the first failing step. ${PARTIAL_KEPT}`)],
      });
    }

    // A problem the download adds names the way back in this server's words: "--run-id" is
    // collect-remote's flag, and this caller has none (a residual of #442; ADR-0232).
    const got = await deps.corpus({
      repository: args.repository, runId: args.workflow_run_id, token, outDir, heldKeys: heldKeys(deps.env),
      downloadAgain: `call fetch_corpus again with workflow_run_id ${args.workflow_run_id}`,
    });
    const { validation, file } = got;
    const structuredContent = {
      status: validation.status,
      buildAuthorized: validation.status === 'PASS' && validation.buildAuthorized,
      state: validation.state,
      reviewedBy: validation.reviewedBy,
      packageId: validation.packageId,
      // The package's own source, and beside it what was asked for: the run asked for stood in the package's place.
      repository: validation.repository,
      workflowRunId: validation.workflowRunId,
      requested: { repository: args.repository, workflowRunId: args.workflow_run_id },
      errors: validation.errors,
    };
    if (validation.status !== 'PASS') {
      const diagnostics = (validation.errors ?? []).map((problem) =>
        `${shown(problem.code)}: ${shown(problem.message)}${problem.remedy ? ` - fix: ${shown(problem.remedy)}` : ''}`);
      return ok(message.id, {
        structuredContent,
        content: [text(redact([
          `This download did not validate (${validation.status}). Do not review or build from it.`,
          ...diagnostics,
        ].join('\n')))],
        isError: true,
      });
    }
    // A PASS, the only status left: the early return above answers every other one, so its `isError`
    // was an expression that could not be true. And what remains is said by the package's state - it
    // said three review steps to every package, one whose collection stopped included (independent
    // audit 2026-11-04, FP-074 (F-11); ADR-0232). A package whose collection stopped is not called a
    // COLLECTED CORPUS either, beside "before anything was collected" (found 2026-11-09, while
    // ADR-0232's words were written). And every PASS says what `validate` and collect-remote say of
    // one, which this text did not: the manifest is self-attested (independent audit 2026-11-04,
    // FP-084, named as not covered in ADR-0232; ADR-0243).
    const what = validation.state === 'COLLECTION_FAILED'
      ? `This package holds no usable corpus (${validation.state}).`
      : `This is a COLLECTED CORPUS (${validation.state}), not an approved brief.`;
    const saved = savedNote(got);
    const notes = [...noteLines(validation.warnings ?? []), ...(saved ? [`note: ${saved}`] : [])].map((line) => shown(line));
    const selfAttested = 'The manifest is self-attested: PASS shows that nothing in this package changed after it was written, '
      + 'not who wrote it or from what. Check it against the source commit it names.';
    return ok(message.id, {
      // The whole point of the format, restated where an agent cannot miss it.
      structuredContent,
      content: [
        text(`${validation.buildAuthorized
          ? `This package is an APPROVED brief: the gate passed, and the brief declares it was reviewed by: ${validation.reviewedBy}. ${REVIEWED_MEANS} `
            + `Read README-FIRST.md and project/research/BRIEF.md for gate warnings and known unknowns before building. ${NOT_THE_COLLECTORS}`
          : `${what} buildAuthorized is false: do not build from it. ${whatRemains(validation.state)}`}\n\n${selfAttested}${notes.length ? `\n\n${notes.join('\n')}` : ''}`),
        resourceLink(file, {
          name: shown(String(file).split(/[\\/]/).pop()),
          description: `Fetchproof corpus from run ${args.workflow_run_id}, validated ${validation.status}`,
        }),
      ],
      isError: false,
    });
  } catch (error) {
    const e = error instanceof DispatchError ? error : null;
    // A refusal of the output folder quotes the folder the caller gave, and prints it as given: escaped,
    // a folder spelled with a joiner read as one that does not exist (ADR-0218). An error that is not a
    // DispatchError - Node's own, from a package's write that failed after the folder was checked - quotes
    // it too, and prints it so; with no out_dir the folder is the system temp folder, printed as it is (the
    // re-review of 2fe548f, C15-F1). Over a package already there the write names the folder by its real
    // path (`writeBytes`), another spelling where out_dir passes through a junction or a symbolic link, so
    // that one is kept too (the re-review of 545851b, C15b-F2).
    const asGiven = [];
    if (name === 'fetch_corpus' && !(e && e.code !== 'OUT_DIR')) {
      const folder = args.out_dir === undefined ? tempBase() : path.resolve(args.out_dir);
      asGiven.push(folder);
      try { asGiven.push(fs.realpathSync(folder)); } catch { /* not there: nothing was written into it */ }
    }
    return ok(message.id, {
      isError: true,
      structuredContent: e ? { code: e.code, status: e.status } : { code: 'UNKNOWN' },
      content: [text(`${shown(e?.code ?? 'error')}: ${shown(error.message, asGiven)}${e?.remedy ? `\n\nfix: ${shown(namingToken(e.remedy, { from, detail }))}` : ''}`)],
    });
  }
}

/** The subset of JSON Schema the tool inputs actually use, checked rather than assumed. */
export function validateArgs(tool, args) {
  const schema = tool.inputSchema;
  if (args === null || typeof args !== 'object' || Array.isArray(args)) return 'arguments must be an object';
  for (const key of schema.required ?? []) {
    if (args[key] === undefined) return `missing required argument ${key}`;
  }
  for (const [key, value] of Object.entries(args)) {
    // `additionalProperties: false` is in the schema; enforcing it is what makes a
    // caller's typo an error rather than a silently dropped argument.
    if (!Object.prototype.hasOwnProperty.call(schema.properties, key)) return `unknown argument ${key}`;
    const prop = schema.properties[key];
    if (prop.type === 'integer' && !Number.isInteger(value)) return `${key} must be an integer`;
    if (prop.type === 'string' && typeof value !== 'string') return `${key} must be a string`;
    if (prop.type === 'array') {
      if (!Array.isArray(value)) return `${key} must be an array`;
      if (prop.items?.type === 'string') {
        for (let index = 0; index < value.length; index += 1) {
          if (typeof value[index] !== 'string') return `${key}[${index}] must be a string`;
        }
      }
    }
    // Counted after trimming, so a blank topic is refused here rather than by GitHub's 422
    // after a dispatch round trip (found 2026-09-27).
    if (prop.minLength !== undefined && typeof value === 'string' && value.trim().length < prop.minLength) return `${key} must not be empty`;
    if (prop.enum && !prop.enum.includes(value)) return `${key} must be one of ${prop.enum.join(', ')}`;
    if (prop.minimum !== undefined && value < prop.minimum) return `${key} must be at least ${prop.minimum}`;
    if (prop.maximum !== undefined && value > prop.maximum) return `${key} must be at most ${prop.maximum}`;
  }
  if (tool.name === 'collect') {
    const reference = checkClientRef(args.client_ref);
    if (!reference.ok) return redact(reference.detail);
    // As collect-remote refuses one (#293): the runner's new-project would, after the dispatch.
    if (/[\r\n]/.test(args.topic ?? '')) return 'topic must be one line';
    // And one that begins like an option, which the collector of an older kit hands its commands as a word of their own:
    // `--file=<path>` as the prior registered a file of the runner's in its place (the review from six points of view,
    // 2026-12-24, F-116).
    for (const key of ['topic', 'prior']) if ((args[key] ?? '').trim().startsWith('--')) return `${key} must not begin with --`;
  }
  // A path of two separators is a share or a device: Windows opens a session to the host it names, offering it the
  // user's credentials, when the folder is made (the review from six points of view, 2026-12-24, F-57).
  if (tool.name === 'fetch_corpus' && /^[\\/]{2}/.test(args.out_dir ?? '')) return 'out_dir must be a folder on this machine, not a share or a device path';
  return null;
}

// ---------------------------------------------------------------- stdio framing

/**
 * Newline-delimited JSON-RPC over a byte stream - the whole of the stdio binding (E-03).
 *
 * Nothing is written to stdout but responses: a stray `console.log` in a stdio server
 * corrupts the message stream, which is why every diagnostic in `bin/mcp-server.mjs` goes
 * to stderr.
 */
/**
 * The longest line the loop buffers: 4 MiB. The kit's messages are a few kilobytes - tool
 * arguments are a repository name, a topic, a list of URLs.
 */
export const MAX_LINE = 4 * 1024 * 1024;

export function createStdioLoop({ input, output, onMessage, onError = () => {}, maxLine = MAX_LINE }) {
  let buffer = '';
  // One message a line, and every character `printable` escapes written as JSON's own escape: the
  // value a client parses is unchanged, and a reader that splits the stream on U+2028 or U+0085 -
  // Python's `splitlines` - no longer cuts a reply that carries a package's or the network's text in
  // two. `JSON.stringify` left them raw (a residual of #442; ADR-0218).
  const send = (message) => output.write(`${printableJson(JSON.stringify(message))}\n`);
  // BOUNDED. The buffer grew until a newline arrived, so a client that never sent one
  // grew this process until it died (Arena break test 4, 2026-09-28). A line over the cap
  // is refused as soon as it passes it - not when its newline comes - and its bytes are
  // dropped through that newline, so the next message is served. Closing the connection
  // instead would end the session over one bad message.
  let discarding = false;
  const tooLong = () => send(err(null, ERRORS.INVALID_REQUEST, `message longer than ${maxLine} characters - refused`));

  // SYNCHRONOUS FRAMING, CONCURRENT ANSWERS. `data` fires per chunk, and an async drain
  // that awaited mid-chunk was re-entered by the next chunk while `buffer` was
  // half-consumed: two callbacks read and rewrote the same string and a message was
  // dropped or doubled. One promise chain fixed that by running each chunk to the end of
  // its HANDLER before the next began - and so held everything behind a tool call. A
  // `ping` waited for the `fetch_corpus` in front of it (#347), and the cap above was
  // never checked while a call was in flight, so 150 MB without a newline sat in memory
  // until it ended (#346, 2026-10-17).
  //
  // So the framing has no await in it at all: each chunk is cut into lines, checked
  // against the cap and parsed inside its own `data` event, and nothing can interleave.
  // The answers go on two chains. `tools/call` has its own, so calls still run one at a
  // time and in order - two `fetch_corpus` for one run write the same file, and a stdio
  // client gains nothing from network round trips interleaved. Everything else - `ping`,
  // `tools/list`, `initialize`, a parse error - goes on the other, which never waits for a
  // call: those answers keep their own order and may overtake a call, which JSON-RPC
  // permits because every response carries its id.
  let calls = Promise.resolve();
  let others = Promise.resolve();
  const pending = new Set();
  // A rejection here would be an unhandled one and would take the process down; the
  // server must outlive a single bad message.
  const enqueue = (chain, job) => {
    const next = chain.then(job).catch((error) => onError(error));
    pending.add(next);
    const done = () => { pending.delete(next); };
    next.then(done, done);
    return next;
  };

  async function answer(parsed) {
    try {
      const response = await onMessage(parsed);
      if (response) send(response);
    } catch (error) {
      onError(error);
      if (parsed?.id !== undefined && parsed?.id !== null) send(err(parsed.id, ERRORS.INTERNAL, error.message));
    }
  }

  /** Parse one line and start its answer. Shared by the newline-driven drain and the end-of-stream flush. */
  function serve(raw) {
    const line = raw.trim();
    if (!line) return;
    let parsed;
    try {
      parsed = JSON.parse(line);
    } catch {
      others = enqueue(others, () => send(err(null, ERRORS.PARSE, 'invalid JSON')));
      return;
    }
    if (parsed?.method === 'tools/call') calls = enqueue(calls, () => answer(parsed));
    else others = enqueue(others, () => answer(parsed));
  }

  function drain() {
    let index = buffer.indexOf('\n');
    while (index !== -1) {
      const wasDiscarding = discarding;
      discarding = false;
      const raw = buffer.slice(0, index);
      buffer = buffer.slice(index + 1);
      index = buffer.indexOf('\n');
      if (wasDiscarding) continue;
      if (raw.length > maxLine) { tooLong(); continue; }
      serve(raw);
    }
    // What is left has no newline yet. Past the cap, refuse it now and drop it - in this
    // chunk's event, so the buffer never holds more than the cap plus one chunk.
    if (buffer.length > maxLine || (discarding && buffer)) {
      if (!discarding) tooLong();
      discarding = true;
      buffer = '';
    }
  }

  input.setEncoding('utf8');
  input.on('data', (chunk) => {
    buffer += chunk;
    // A throw here would be an uncaught exception and would take the process down; the
    // server must outlive a single bad message.
    try { drain(); } catch (error) { onError(error); }
  });

  // THE TAIL. `drain` serves only what a newline terminates, so a client that wrote one
  // request and then closed the stream without one - `printf '{"jsonrpc":"2.0",...}' |
  // node bin/mcp-server.mjs`, a harness that ends stdin as soon as the bytes are written -
  // left its message in `buffer` for ever. It saw a clean exit and no reply, which is
  // indistinguishable from a server that never received the request: the same silent loss
  // F-2 fixed for calls already IN FLIGHT, and left standing for the unterminated one
  // (found 2026-09-29, break-test).
  //
  // Registered before `exitWhenSettled`'s own 'end' listener, which is what makes the
  // answer land - this starts the flush, and only afterwards does that one wait for it.
  input.on('end', () => {
    const tail = buffer;
    buffer = '';
    if (discarding || !tail.trim()) return;
    if (tail.length > maxLine) { tooLong(); return; }
    try { serve(tail); } catch (error) { onError(error); }
  });

  /**
   * Resolves when every message read so far has been answered - which is the moment it is
   * safe to stop the process. It waits on every answer still pending, re-reading the set
   * until it is empty, so an answer started while it waited is waited for too.
   */
  return {
    settled: async () => {
      while (pending.size) await Promise.allSettled([...pending]);
    },
  };
}

/**
 * How long a closed stdin waits for answers that are still in flight before the server
 * goes anyway.
 *
 * The wait has to be bounded, because the client is GONE by then. A call can be in flight
 * for minutes - `fetch_corpus` reads the run, lists its artifacts and downloads the package,
 * each within its own deadline (a minute, a minute and ten; ADR-0223) - and an answer with
 * nowhere to land must not keep this process alive for it.
 */
export const END_GRACE_MS = 10 * 1000;

/**
 * Stop the process when stdin closes - but only once everything already read has been
 * ANSWERED.
 *
 * `process.stdin.on('end', () => process.exit(0))` truncated the response to any call
 * still in flight. A tool call is async, so 'end' fires while its promise is pending and
 * `exit` wins the race: the client sees a clean exit and no reply at all, which is
 * indistinguishable from a server that never received the request (found 2026-09-29,
 * break-test). A half-closing client - a shell pipeline, a harness that writes one
 * request and closes - lost every async tool result this way.
 */
export function exitWhenSettled({
  input, settled, graceMs = END_GRACE_MS,
  exit = (code) => process.exit(code), onDraining = () => {},
}) {
  input.on('end', () => {
    onDraining();
    const timer = setTimeout(() => exit(0), graceMs);
    // Unref'd: the grace is a ceiling on the wait, not a reason to stay alive. Nothing
    // else pending means the loop drains on its own and exits without the timer.
    if (typeof timer?.unref === 'function') timer.unref();
    // Injected `exit` may throw to end a test; a rejected `settled` must not become an
    // unhandled rejection that takes the server down on its way out.
    settled().then(() => exit(0), () => exit(0));
  });
}
