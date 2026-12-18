import { withNativeResourceObservation } from '../../helpers/nativeResourceObservation.js';
/**
 * `short` and `kind` on a coverage item are RECORD-ONLY.
 *
 * A tool may give each coverage item a short plain form (`short`) and, on a
 * `notChecked` / `cannotCover` item, what kind of ground it is (`kind`:
 * `'existence' | 'scope'`). Both reach the EVENTS (`tools.absent`,
 * `tools.coverage_declared`), the tracked `coverageDeclared` rows and the
 * answer account — never the model's request. The dispatch door removes them
 * from what the model is served (`coverage/read.ts` · `servedToModel`, asked
 * at the entry of `stages/toolCalls/decorators/middlewareOperations.ts` · `afterMoment`, so every after-tool
 * link sees the served value) and stamps `tool_end.modelResult` where the two
 * differ.
 *
 * Test types (Convention 3):
 *   - BYTE LAW   — pins five dispatch paths and four envelope shapes without
 *                  the record-only fields. The historical reference has one
 *                  additive `entered: true` field per successful tool end.
 *                  The occurrence-address sidecar pins key placement, co-reference and
 *                  batch slot while preserving the pre-change capture. Update it with:
 *                  AF_RECORD_ONLY_REFERENCE=update npx vitest run test/core/agent/coverage-record-only-fields.test.ts
 *   - SCENARIO   — a declaring tool, on each of the five paths × four shapes:
 *                  the model's requests equal the non-declaring run's byte for
 *                  byte; the record carries the fields; `modelResult` is
 *                  stamped; an after-tool link is handed the served value.
 *   - UNIT / SECURITY / EDGE — in `coverage-short-and-kind.test.ts`.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  ABSENCE_NOTE,
  Agent,
  absent,
  allow,
  ask,
  checkInApproved,
  coverage,
  defineTool,
  inMemoryArtifacts,
  isPaused,
  pauseHere,
} from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { bearer, type CredentialProvider } from '../../../src/identity.js';
import type { LLMRequest, LLMResponse } from '../../../src/provider-contract/types.js';
import { pausedRequest } from '../../helpers/pausedRequest.js';
import { normalizeCallOccurrences } from '../../helpers/normalizeCallOccurrences.js';
import {
  occurrenceAdditions,
  occurrenceReferenceText,
  withOccurrenceAdditions,
  type OccurrenceAddition,
} from '../../helpers/occurrenceReference.js';

// ─── The harness ─────────────────────────────────────────────────────

/** The five dispatch paths (`toolCalls/batch/execute.ts`: the batch loop + four resume doors). */
type Path = 'batch' | 'ask' | 'check-in' | 'consent' | 'pause';
const PATHS: readonly Path[] = ['batch', 'ask', 'check-in', 'consent', 'pause'];

/** The envelope shapes that can carry a coverage item. */
type Shape = 'bare' | 'ledger' | 'nested' | 'foreign';
const SHAPES: readonly Shape[] = ['bare', 'ledger', 'nested', 'foreign'];

/** One item's declared extras, or nothing when the run declares none. */
const extra = (declare: boolean, short: string, kind?: 'existence' | 'scope') =>
  declare ? { short, ...(kind !== undefined && { kind }) } : {};

function lists(declare: boolean) {
  return {
    checked: [
      {
        what: 'vDisk and vm_rdm_map: every VM disk in the RVTools export dated 2026-09-19',
        why: 'the export is the only source this tool reads',
        ...extra(declare, 'every VM disk in the RVTools export'),
      },
    ],
    notChecked: [
      {
        what: 'whether that name is a storage array, and which VM disks are on it',
        why: 'this tool places disks, it does not list arrays',
        ...extra(declare, 'whether that name is a storage array', 'existence'),
      },
    ],
    cannotCover: [
      {
        what: 'hosts that are not VMware — AIX LPARs and physical servers',
        why: 'RVTools sees VMware only',
        ...extra(declare, 'hosts that are not VMware', 'scope'),
      },
    ],
  };
}

/** The value the tool (or, on the `pause` path, the person) hands back. */
export function envelopeOf(shape: Shape, declare: boolean): unknown {
  const l = lists(declare);
  const what = 'a VM disk in the RVTools export attributed to the array asked';
  if (shape === 'bare') return absent({ what, ...l });
  if (shape === 'ledger') return coverage({ volumes: 3 }, l);
  if (shape === 'nested') return coverage(absent({ what, ...l }), l);
  // A hand-built envelope — the shape a Python sidecar mints (snake_case lists).
  return {
    af_absent: true,
    outcome: 'nothing_found',
    looked_for: what,
    checked: l.checked,
    not_checked: l.notChecked,
    cannot_cover: l.cannotCover,
    retry_returns_the_same: true,
    note: ABSENCE_NOTE,
  };
}

interface Harness {
  readonly agent: Agent;
  readonly requests: LLMRequest[];
  readonly events: { type: string; payload: Record<string, unknown> }[];
  /** What each after-tool link call was handed as `result`. */
  readonly linkSaw: unknown[];
  readonly vault: { granted: boolean };
}

function build(
  path: Path,
  shape: Shape,
  declare: boolean,
  withLink: boolean,
  answerLayer?: false,
): Harness {
  const requests: LLMRequest[] = [];
  const events: { type: string; payload: Record<string, unknown> }[] = [];
  const linkSaw: unknown[] = [];
  const vault = { granted: false };
  const inner = mock({
    replies: [{ toolCalls: [{ id: 'c1', name: 'place_disks', args: {} }] }, { content: 'done' }],
  });
  const provider = {
    name: inner.name,
    complete: async (req: LLMRequest): Promise<LLMResponse> => {
      requests.push(JSON.parse(JSON.stringify(req)) as LLMRequest);
      return inner.complete(req);
    },
  };
  const credentials: CredentialProvider = {
    id: 'test-vault',
    getCredential: async () =>
      vault.granted
        ? { status: 'issued', credential: bearer('tok') }
        : {
            status: 'authorization-required',
            authorizationUrl: 'https://idp.example.test/authorize',
            sessionId: 'sess-1',
          },
  };
  const tool = defineTool({
    name: 'place_disks',
    description: 'places VM disks on arrays',
    inputSchema: { type: 'object', properties: {} },
    ...(path === 'check-in' && { checkIn: 'always' as const }),
    ...(path === 'consent' && { needs: { credential: 'billing', mode: 'user' as const } }),
    execute: () => {
      if (path === 'pause') pauseHere({ question: 'which array?' });
      return envelopeOf(shape, declare);
    },
  });
  let builder = Agent.create({
    answerLayer,
    provider,
    model: 'mock',
    ...(path === 'consent' && { credentials }),
  }).tool(tool);
  if (path === 'ask') {
    builder = builder.toolMiddleware({ name: 'gate', onToolCall: () => ask({ question: 'ok?' }) });
  }
  if (withLink) {
    builder = builder.toolMiddleware({
      name: 'recorder',
      onToolResult: (call) => {
        linkSaw.push(JSON.parse(JSON.stringify(call.result)));
        return allow();
      },
    });
  }
  const agent = builder.build();
  agent.on('*', (e) =>
    events.push({ type: e.type, payload: e.payload as unknown as Record<string, unknown> }),
  );
  return { agent, requests, events, linkSaw, vault };
}

/** Run, answer the pause the way its door expects, resume. */
async function drive(h: Harness, path: Path, shape: Shape, declare: boolean): Promise<unknown> {
  const first = await h.agent.run({ message: 'which apps run on SHPSTRPLPCL003?' });
  if (path === 'batch') return first;
  expect(isPaused(first)).toBe(true);
  if (!isPaused(first)) throw new Error('expected a pause');
  if (path === 'consent') {
    h.vault.granted = true;
    return h.agent.resume(first.checkpoint, undefined);
  }
  if (path === 'pause') return h.agent.resume(first.checkpoint, envelopeOf(shape, declare));
  return h.agent.resume(
    first.checkpoint,
    checkInApproved({ request: pausedRequest(first), by: 'alice' }),
  );
}

const RECORDED = new Set([
  'agentfootprint.stream.tool_start',
  'agentfootprint.stream.tool_end',
  'agentfootprint.tools.absent',
  'agentfootprint.tools.coverage_declared',
  'agentfootprint.agent.iteration_end',
]);

/** Everything a consumer can see of one run, timing removed. */
function recordOf(h: Harness): unknown {
  const state = (h.agent.getSnapshot()?.sharedState ?? {}) as Record<string, unknown>;
  return JSON.parse(
    JSON.stringify({
      requests: h.requests.map((r) => r.messages),
      eventTypes: h.events.map((e) => e.type),
      payloads: h.events
        .filter((e) => RECORDED.has(e.type))
        .map((e) => {
          const { durationMs: _timing, ...rest } = e.payload;
          return { type: e.type, payload: rest };
        }),
      history: state.history ?? [],
      coverageDeclared: state.coverageDeclared ?? [],
    }),
  );
}

const endOf = (h: Harness) =>
  h.events.find((e) => e.type === 'agentfootprint.stream.tool_end')!.payload;
const firstOf = (h: Harness, type: string) => h.events.find((e) => e.type === type)?.payload;

// ─── 1. BYTE LAW — the pre-change record plus named metadata ──────────

const REFERENCE = resolve(__dirname, 'reference/coverage-record-only-bytes.json');
const OCCURRENCE_REFERENCE = resolve(
  __dirname,
  'reference/coverage-record-only-occurrence-additions.json',
);
const UPDATE = process.env.AF_RECORD_ONLY_REFERENCE === 'update';

describe('record-only fields — the pinned record when a run declares neither field', () => {
  const cases = PATHS.flatMap((path) => SHAPES.map((shape) => [path, shape] as const));
  it.each(cases)('%s × %s', async (path, shape) => {
    // The historical fixture pins the record before answer standing defaulted on.
    const h = build(path, shape, false, false, false);
    expect(await drive(h, path, shape, false)).toBe('done');
    const record = normalizeCallOccurrences(recordOf(h));
    const key = `${path}/${shape}`;
    const all = JSON.parse(readFileSync(REFERENCE, 'utf8')) as Record<
      string,
      { eventTypes: string[] }
    >;
    expect(all[key], `no pre-change reference for '${key}'`).toBeDefined();
    const legacy = withNativeResourceObservation(all[key]!);
    const additions = existsSync(OCCURRENCE_REFERENCE)
      ? (JSON.parse(readFileSync(OCCURRENCE_REFERENCE, 'utf8')) as Record<
          string,
          OccurrenceAddition[]
        >)
      : {};
    const expected = UPDATE ? occurrenceAdditions(record) : additions[key];
    expect(expected, `no occurrence reference for '${key}'`).toBeDefined();
    expect(record).toEqual(withOccurrenceAdditions(legacy, expected!));
    if (UPDATE) {
      writeFileSync(
        OCCURRENCE_REFERENCE,
        occurrenceReferenceText({ ...additions, [key]: expected! }),
      );
    }
    // The model read `result` itself, so `modelResult` is absent.
    expect('modelResult' in endOf(h)).toBe(false);
  });
});

// ─── 2. SCENARIO — declared, recorded, never served ───────────────────

const text = (v: unknown): string => JSON.stringify(v);

describe('record-only fields — a declaring tool changes the record, never the request', () => {
  const cases = PATHS.flatMap((path) => SHAPES.map((shape) => [path, shape] as const));

  it.each(cases)('%s × %s: the model’s requests are byte-identical', async (path, shape) => {
    const plain = build(path, shape, false, true);
    const declaring = build(path, shape, true, true);
    const plainAnswer = await drive(plain, path, shape, false);
    const declaredAnswer = await drive(declaring, path, shape, true);
    const requests = plain.requests.map(text);
    expect(requests.join('')).not.toContain('"callOccurrenceKey"');
    expect(declaring.requests.map(text)).toEqual(requests);
    const prefix =
      'done\n\n---\n\nNot sure — a tool said there is ground it did not check or cannot cover';
    const absence = shape === 'ledger' ? '' : '; a tool said nothing matched';
    if (path === 'pause') {
      // The person's supplied result is not an admitted tool declaration.
      expect(plainAnswer).toBe(`${prefix}${absence}.`);
      expect(declaredAnswer).toBe(plainAnswer);
    } else {
      // The long subjects leave room only for the shorter explanation.
      expect(plainAnswer).toBe(
        `${prefix} (did not check “whether that name is a storage array, and which VM disks are on it”; ` +
          `cannot cover “hosts that are not VMware — AIX LPARs and physical servers” ` +
          `because “RVTools sees VMware only”)${absence}.`,
      );
      expect(declaredAnswer).toBe(
        `${prefix} (did not check “whether that name is a storage array” ` +
          `because “this tool places disks, it does not list arrays”; ` +
          `cannot cover “hosts that are not VMware” because “RVTools sees VMware only”)${absence}.`,
      );
    }
    // History additionally carries the recorded addresses. Compare their
    // co-reference and slot, with only the random batch words normalized.
    const historyOf = (h: Harness) =>
      text(
        normalizeCallOccurrences(
          (h.agent.getSnapshot()?.sharedState as { history?: unknown }).history,
        ),
      );
    expect(historyOf(declaring)).toBe(historyOf(plain));
    expect(historyOf(declaring)).not.toContain('"short"');
    expect(historyOf(declaring)).not.toContain('"kind"');
  });

  it.each(cases)('%s × %s: the after-tool link is handed the served value', async (path, shape) => {
    const declaring = build(path, shape, true, true);
    await drive(declaring, path, shape, true);
    expect(declaring.linkSaw).toHaveLength(1);
    expect(text(declaring.linkSaw[0])).not.toContain('"short"');
    expect(text(declaring.linkSaw[0])).not.toContain('"kind"');
    const plain = build(path, shape, false, true);
    await drive(plain, path, shape, false);
    expect(declaring.linkSaw).toEqual(plain.linkSaw);
  });

  it.each(cases)(
    '%s × %s: tool_end keeps the tool’s answer and stamps what the model read',
    async (path, shape) => {
      const declaring = build(path, shape, true, false);
      await drive(declaring, path, shape, true);
      const end = endOf(declaring);
      expect(end.result).toEqual(envelopeOf(shape, true));
      expect(end.modelResult).toEqual(envelopeOf(shape, false));
    },
  );

  // The pause door serves a PERSON's answer, which is never read for
  // coverage (human values are not envelopes) — it is still stripped, above.
  const declaredPaths = PATHS.filter((p) => p !== 'pause');
  const recordCases = declaredPaths.flatMap((path) =>
    SHAPES.map((shape) => [path, shape] as const),
  );

  it.each(recordCases)(
    '%s × %s: the events and the tracked rows carry them',
    async (path, shape) => {
      const h = build(path, shape, true, false);
      await drive(h, path, shape, true);
      const expected = lists(true);
      const statements = h.events.filter(
        (e) =>
          e.type === 'agentfootprint.tools.absent' ||
          e.type === 'agentfootprint.tools.coverage_declared',
      );
      expect(statements.length).toBeGreaterThan(0);
      for (const s of statements) {
        expect(s.payload.checked).toEqual(expected.checked);
        expect(s.payload.notChecked).toEqual(expected.notChecked);
        expect(s.payload.cannotCover).toEqual(expected.cannotCover);
      }
      const rows = (h.agent.getSnapshot()?.sharedState as { coverageDeclared: unknown[] })
        .coverageDeclared as { checked: unknown; notChecked: unknown; cannotCover: unknown }[];
      expect(rows).toHaveLength(statements.length);
      for (const row of rows) {
        expect(row.notChecked).toEqual(expected.notChecked);
        expect(row.cannotCover).toEqual(expected.cannotCover);
      }
      expect(firstOf(h, 'agentfootprint.stream.tool_end')).toBeDefined();
    },
  );
});

// ─── 3. BOUNDARY — the serving paths are the ones this file drives ────

describe('record-only fields — every serving path goes through the one strip', () => {
  const SRC = resolve(__dirname, '../../../src');
  const source = (rel: string) => readFileSync(resolve(SRC, rel), 'utf8');

  it('the tool-call modules call the after-tool moment on exactly five paths, and the moment strips first', () => {
    const modules: string[] = [];
    const walkCalls = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walkCalls(full);
        else if (entry.name.endsWith('.ts')) modules.push(readFileSync(full, 'utf8'));
      }
    };
    walkCalls(resolve(SRC, 'core/agent/stages/toolCalls'));
    const tc = modules.join('\n');
    // The batch loop + the four resume doors (middleware-ask, check-in,
    // credential-consent, pauseHere/askHuman). A sixth serving path must be
    // added to PATHS above before this count moves.
    expect(tc.match(/await (?:[\w$]+\.)?afterMoment\(scope, \{/g)).toHaveLength(PATHS.length);
    const middleware = source('core/agent/stages/toolCalls/decorators/middlewareOperations.ts');
    const body = middleware.slice(middleware.indexOf('const afterMoment = async'));
    const strip = body.indexOf('servedToModel(call.result)');
    expect(strip).toBeGreaterThan(-1);
    expect(strip).toBeLessThan(body.indexOf('runToolAfterChain('));
  });

  it('every caller of readCoverageResult has an explicit serving-boundary classification', () => {
    // Pinned list: a new caller must be judged — does it serve the envelope
    // to a model? If so it must serve `reading.served` (or go through
    // `afterMoment`) and be driven by this file.
    const PINNED = [
      // Reads the period of the tool message already sent. Never serves the envelope.
      'core/agent/evidence/timeClaim/served.ts',
      'core/agent/findings/unsettled.ts', // servedAbsenceOf — reads what WAS served
      // Reads the delivered replacement for its period fact, without serving bytes.
      'core/agent/recordedCalls/rewrittenResult.ts',
      // Bounded inspection of the final governed/placed/capped surface for
      // canonical absence only; this reader serves no envelope or record-only lists.
      'core/agent/resultRowsets/read.ts',
      // Captures only the governed surface, strips record-only lists again;
      // actual retained-read privacy is driven by source-evidence/capture.test.ts.
      'core/agent/sourceEvidence/capture.ts',
      'core/agent/stages/toolCalls/evidence/coverageOperations.ts', // declareCoverage — records; afterMoment serves
      'core/runbook/coverage.ts', // foldInnerCoverage — folds declared lists upward
      'semantics/check.ts', // declaresCoverage — the build-time gate asks yes/no
      // composeSearchCoverage — reads the value it composed for its facts; the
      // funnel hands that value on, and afterMoment serves it
      'semantics/coverage/search/compose.ts',
    ];
    const found: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith('.ts')) {
          const code = readFileSync(full, 'utf8')
            .split('\n')
            .filter((line) => !/^\s*(\*|\/\/)/.test(line))
            .join('\n');
          if (/readCoverageResult\(/.test(code)) found.push(relative(SRC, full));
        }
      }
    };
    walk(SRC);
    expect(found.filter((f) => f !== 'semantics/coverage/read.ts').sort()).toEqual(PINNED);
  });
});

// ─── 4. ONE VALUE — the ceiling measures, and placement tickets, what is served ──

/** The review's repro shape (af1-REVIEW.md S1/S2): a ledger around data. */
function reviewLists(declare: boolean) {
  return {
    checked: [
      {
        what: 'vDisk and vm_rdm_map: every VM disk in the RVTools export dated 2026-09-19',
        ...(declare && { short: 'every VM disk in the RVTools export' }),
      },
    ],
    notChecked: [
      {
        what: 'whether that name is a storage array, and which VM disks are on it',
        why: 'this tool places disks, it does not list arrays',
        ...(declare && {
          short: 'whether that name is a storage array',
          kind: 'existence' as const,
        }),
      },
    ],
  };
}

async function runOne(
  path: 'batch' | 'check-in',
  value: () => unknown,
  opts: { ceiling?: number; placement?: number },
) {
  const requests: string[] = [];
  const events: { type: string; payload: Record<string, unknown> }[] = [];
  const inner = mock({
    replies: [{ toolCalls: [{ id: 'c1', name: 't', args: {} }] }, { content: 'done' }],
  });
  const provider = {
    name: inner.name,
    complete: async (req: LLMRequest): Promise<LLMResponse> => {
      requests.push(JSON.stringify(req.messages));
      return inner.complete(req);
    },
  };
  const agent = Agent.create({
    provider,
    model: 'mock',
    ...(opts.placement !== undefined && {
      artifacts: { store: inMemoryArtifacts(), placement: { maxInlineChars: opts.placement } },
    }),
  })
    .tool(
      defineTool({
        name: 't',
        description: 'd',
        inputSchema: { type: 'object', properties: {} },
        ...(opts.ceiling !== undefined && { resultCeiling: { maxChars: opts.ceiling } }),
        ...(path === 'check-in' && { checkIn: 'always' as const }),
        execute: () => value(),
      }),
    )
    .build();
  agent.on('*', (e) => events.push({ type: e.type, payload: e.payload as never }));
  const first = await agent.run({ message: 'go' });
  if (path === 'check-in') {
    if (!isPaused(first)) throw new Error('expected a pause');
    await agent.resume(
      first.checkpoint,
      checkInApproved({ request: pausedRequest(first), by: 'alice' }),
    );
  }
  const end = events.find((e) => e.type === 'agentfootprint.stream.tool_end')!.payload;
  const refused = events.some((e) => e.type === 'agentfootprint.tools.result_refused');
  return { requests, events, end, refused };
}

describe('record-only fields — the ceiling measures the SERVED value (review S1)', () => {
  const pad = { data: 'x'.repeat(1000) };
  const plainValue = () => coverage(pad, reviewLists(false));
  const declValue = () => coverage(pad, reviewLists(true));

  it('the repro sizes: 1,614 served, 1,726 as the tool returned it', () => {
    expect(JSON.stringify(plainValue()).length).toBe(1614);
    expect(JSON.stringify(declValue()).length).toBe(1726);
  });

  it.each(['batch', 'check-in'] as const)(
    '%s: at ceiling 1,670 both runs are SERVED, and their requests are byte-identical',
    async (path) => {
      const plain = await runOne(path, plainValue, { ceiling: 1670 });
      const decl = await runOne(path, declValue, { ceiling: 1670 });
      expect(plain.refused).toBe(false);
      expect(decl.refused).toBe(false);
      expect(decl.requests).toEqual(plain.requests);
      expect(decl.end.result).toEqual(declValue());
    },
  );

  it('a ceiling below the SERVED size still refuses both — the ceiling is not loosened', async () => {
    const plain = await runOne('batch', plainValue, { ceiling: 1600 });
    const decl = await runOne('batch', declValue, { ceiling: 1600 });
    expect(plain.refused).toBe(true);
    expect(decl.refused).toBe(true);
    expect(decl.requests).toEqual(plain.requests);
  });
});

describe('record-only fields — placement tickets ONE value (review S2)', () => {
  const big = { rows: Array.from({ length: 400 }, (_, i) => ({ id: `row-${i}`, v: i })) };
  const withoutRefs = (text: string) => text.replace(/art_[A-Za-z0-9]+/g, '<ref>');

  it.each(['batch', 'check-in'] as const)(
    '%s: a declaring result puts the ticket on BOTH channels — no payload on tool_end',
    async (path) => {
      const plain = await runOne(path, () => coverage(big, reviewLists(false)), {
        placement: 2000,
      });
      const decl = await runOne(path, () => coverage(big, reviewLists(true)), {
        placement: 2000,
      });
      expect('modelResult' in decl.end).toBe(false);
      // The ticket, the same one the plain run records (artifact ids aside).
      expect(withoutRefs(JSON.stringify(decl.end.result))).toBe(
        withoutRefs(JSON.stringify(plain.end.result)),
      );
      expect(JSON.stringify(decl.end.result)).not.toContain('row-399');
      expect(JSON.stringify(decl.end).length).toBeLessThan(2000);
      expect(decl.requests.map(withoutRefs)).toEqual(plain.requests.map(withoutRefs));
      // The fields still ride the record.
      const declared = decl.events.find(
        (e) => e.type === 'agentfootprint.tools.coverage_declared',
      )!.payload;
      expect(JSON.stringify(declared)).toContain('"short"');
    },
  );
});

describe('record-only fields — a Python `None` declares nothing (review M4)', () => {
  it('"short": None / "kind": None on every item: served as written, no stamp, nothing recorded', async () => {
    const envelope = () => ({
      af_absent: true,
      outcome: 'nothing_found',
      looked_for: 'a disk',
      checked: [{ what: 'the RVTools export', short: null }],
      not_checked: [{ what: 'whether it is an array', short: null, kind: null }],
      retry_returns_the_same: true,
      note: 'n',
    });
    const run = await runOne('batch', envelope, {});
    expect('modelResult' in run.end).toBe(false);
    const absent = run.events.find((e) => e.type === 'agentfootprint.tools.absent')!.payload;
    expect(JSON.stringify(absent)).not.toContain('"short"');
    expect(run.requests[1]).toContain('\\"short\\":null'); // served as written
  });
});
