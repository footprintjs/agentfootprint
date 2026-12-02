/**
 * THE FENCE — the skill-graph runtime imports no engine and no agent loop.
 *
 * WHY THIS EXISTS. The skill graph is a pure decision layer: given one
 * iteration's context it says where the cursor goes, what is reachable from
 * there, and which injections are active. That is a claim about the IMPORT
 * GRAPH, and nothing in the type system states it. Inside one package an
 * import costs nothing, so the boundary eroded one free import at a time —
 * `isDevMode` from footprintjs for a dev warning, the agent loop's
 * `ToolResultStatus` inside the graph's own context type, the framework's
 * `Tool` (and, transitively, artifacts, credentials, check-in and tool
 * sessions) for a five-field tool shape. Each was reasonable on its own day.
 * Together they meant `agentfootprint/skill-graph` could not exist.
 *
 * A comment saying "keep this pure" does not survive three minor releases.
 * A test does. This walks the TRANSITIVE import graph — via the TypeScript
 * compiler's own parser, so `import type`, `export … from`, `await import()`
 * and inline `import('…').T` are all seen — and fails on any edge that leaves
 * the fence, naming the file, the import, and what to do instead.
 *
 * TWO ZONES, because one of them honestly cannot be pure:
 *
 *   • PURE CORE — the graph, its scorers, its context type, the boundary
 *     contract. Reaches nothing outside itself except the verified
 *     zero-import leaves listed below. This is exactly what
 *     `agentfootprint/skill-graph` exports.
 *   • PROVIDER LAYER — `constrainedEnumPick` + `llmClassifier`. These make a
 *     MODEL CALL, so they need an `LLMProvider`; a port that pretends
 *     otherwise is a fake abstraction. They may import `provider-contract/types.js`
 *     (and its closed type cluster), plus the pure capability reader below.
 *     They are deliberately NOT on the door.
 *
 * Everything else in `src/injection-engine/` is the HOST zone — the
 * factories, the subflow, the tool adapters — where importing the framework
 * is the job. The fence does not check those, but it does insist every file
 * be placed in exactly one zone, so a new file cannot arrive unclassified.
 *
 * Modelled on footprintjs's `branch-segment-prefixer-equivalence.test.ts`:
 * a test whose product is a design decision the compiler cannot see.
 *
 * Test types: Unit (one module's edges) · Functional (the door's whole
 * closure) · Contract (zone completeness + the structural mirrors).
 */
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const REPO = resolve(__dirname, '../..');
const IE = 'src/injection-engine';

// ── The zones ────────────────────────────────────────────────────────────

/**
 * PURE CORE. Verified by reading, not assumed: every file here must resolve
 * to nothing outside {@link PURE_LEAVES}.
 */
const PURE_CORE = [
  `${IE}/classifierScorer.ts`,
  `${IE}/devWarn.ts`,
  `${IE}/entryScorer.ts`,
  `${IE}/evaluator.ts`,
  `${IE}/hostContract.ts`,
  `${IE}/intentScorer.ts`,
  `${IE}/projectActiveInjection.ts`,
  `${IE}/promptTemplate.ts`,
  `${IE}/routingPolicy.ts`,
  `${IE}/skillBodyEvidence.ts`,
  `${IE}/skillContext.ts`,
  `${IE}/skillContract.ts`,
  `${IE}/skillEntryEvidence.ts`,
  `${IE}/skillExamples.ts`,
  `${IE}/skillGraph.ts`,
  `${IE}/skillGraph/cursorEvidence.ts`,
  `${IE}/skillGraph/cursorResolution.ts`,
  `${IE}/skillGraph/decision.ts`,
  `${IE}/skillGraph/entryScores.ts`,
  `${IE}/skillGraph/entrySuppression.ts`,
  `${IE}/skillGraph/graphConfig.ts`,
  `${IE}/skillGraph/graphContracts.ts`,
  `${IE}/skillGraph/graphCursor.ts`,
  `${IE}/skillGraph/graphDrawing.ts`,
  `${IE}/skillGraph/graphRoutes.ts`,
  `${IE}/skillGraph/passMemo.ts`,
  `${IE}/skillGraph/reachability.ts`,
  `${IE}/skillGraph/routePredicates.ts`,
  `${IE}/skillGraph/routingView.ts`,
  `${IE}/skillGraph/treeCompilation.ts`,
  `${IE}/skillGraph/triggerCompilation.ts`,
  `${IE}/skillGraphCheckup.ts`,
  `${IE}/skillGuard.ts`,
  `${IE}/skillIntent.ts`,
  `${IE}/skillMatch.ts`,
  `${IE}/skillNeverRoutes.ts`,
  `${IE}/skillPartition.ts`,
  `${IE}/skillSteps.ts`,
  `${IE}/skillToolDescriptors.ts`,
  `${IE}/skillVocabulary.ts`,
  `${IE}/softmax.ts`,
  `${IE}/startRuleClaim.ts`,
  `${IE}/types.ts`,
];

/**
 * The ONLY files outside `injection-engine/` the pure core may reach — and
 * WHY each one is here. Every entry is checked below to be a genuine leaf
 * (zero imports of its own), because an allow-listed file that imports the
 * loop would hand the loop to the graph through the back door.
 */
const PURE_LEAVES: ReadonlyArray<readonly [file: string, why: string]> = [
  [
    'src/lib/callOccurrence.ts',
    'The detached call address reader verifies that a skill body belongs to a recorded occurrence. No imports.',
  ],
  [
    'src/lib/sha256.ts',
    'A provider-neutral body digest over a string. No platform or runtime imports.',
  ],
  [
    'src/lib/toolSkillBodyRecord.ts',
    'The detached skill-body origin shared with the message record. One no-import type.',
  ],
  [
    'src/semantics/toolOutcome.ts',
    '`ToolResultStatus` / `TOOL_RESULT_STATUSES` — the outcome words a route edge keys on ' +
      '(`onToolStatus`) and `InjectionContext.toolResults[].status` is typed by. A zero-import ' +
      'leaf; it lives with the tool-result envelope grammar (`semantics/toolEffects.ts` ' +
      're-exports it), which both the graph and the loop read.',
  ],
  [
    'src/events/types.ts',
    "`ContextRole` / `ContextSource` — the observability vocabulary an Injection's " +
      'flavor and messages are spelled in. Pure type declarations, no imports, no runtime.',
  ],
  [
    'src/classify/types.ts',
    '`Classifier` / `ClassifyRequest` — the calibrated-classifier PORT `classifierScorer` ' +
      'scores against (9.104.0). Type declarations plus the `ClassifierError` class; no ' +
      'imports; the adapters live behind `agentfootprint/classify`.',
  ],
  [
    'src/memory/embedding/types.ts',
    '`Embedder` — the one-method port `embeddingScorer` scores against. A type with no ' +
      'imports; the implementations live behind `agentfootprint/providers`.',
  ],
  [
    'src/lib/iterationBudget.ts',
    '`iterationsRemainingOf` — one line of arithmetic over two numbers, extracted so the ' +
      'injection engine, the cache decision and the request assembly cannot drift by one ' +
      'about how many actions a turn has left. No imports, no runtime, nothing agent-shaped.',
  ],
  [
    'src/lib/cosine.ts',
    '`cosineSimilarity` — twelve lines of arithmetic over two number arrays. Nothing in ' +
      'it knows what an agent is.',
  ],
  [
    'src/lib/spokenIds.ts',
    '`SpokenIds` / `spoken` — a filtered set PLUS whether the unfiltered one held anything, ' +
      'so a sentence can omit a clause instead of denying what the run still holds. It lived in ' +
      'the tool-calls stage, which put it on the wrong side of this fence: the `read_skill` ' +
      'DESCRIPTION is composed here, could not import the loop, and went on printing "Nothing is ' +
      'reachable from here" over a graph whose only hop the role filter had removed. Two lines of ' +
      'array arithmetic and an interface — no imports, nothing in it that knows what an agent is.',
  ],
  [
    'src/lib/saidByPerson.ts',
    '`isSaidByPerson` — which user-role message a person actually wrote, as opposed to the ' +
      "SEVEN this library writes in a person's voice (compaction frame, drop notice, " +
      'schema-check correction, evidence-check correction, budget wrap-up instruction, ' +
      'stepped-skill nudge, delivered message). ' +
      '`saidByPerson(ctx)` is the routing layer applying the SAME rule the ' +
      "window's refusal engine applies, which is why it is a leaf: the list had lived split " +
      'across `core/agent/window/` and `core/agent/evidence/`, where the graph cannot reach ' +
      'either, so an entry rule could filter some of the classes and not the rest. Six ' +
      'authored prefixes, the delivery marker and a role check — no imports, nothing in it ' +
      'that knows what an agent or a provider is. `skillSteps.ts` imports the nudge prefix ' +
      'from here, which is the writer and the recogniser sharing one constant.',
  ],
];

/** The two files that make a model call, and may therefore see the adapter port. */
const PROVIDER_LAYER = [`${IE}/constrainedEnumPick.ts`, `${IE}/llmClassifier.ts`];

/** What the provider layer may reach on top of the pure set. */
const PROVIDER_LEAVES: ReadonlyArray<readonly [file: string, why: string]> = [
  [
    'src/provider-contract/forcedToolChoice.ts',
    'The shared forced-choice capability reader and typed refusal: reads only the ' +
      'already-allowed provider port, with a type-only import. No vendor, model table ' +
      'or engine. Its import boundary is pinned separately below.',
  ],
  [
    'src/provider-contract/types.ts',
    '`LLMProvider` / `LLMRequest` / `LLMResponse` / `LLMToolSchema` — the provider PORT. ' +
      'A constrained-enum pick is one model call; there is no honest way to describe it ' +
      'without naming a provider.',
  ],
  [
    'src/provider-contract/types/message.ts',
    'The whole LLMMessage declaration moved behind the stable provider-port facade. ' +
      'Its imports name only the same closed record/thinking vocabularies already reached here.',
  ],
  [
    'src/provider-contract/types/request.ts',
    'The whole LLMRequest declaration moved behind the stable provider-port facade. ' +
      'It names the same message, tool-schema, caching and thinking contracts as before.',
  ],
  [
    'src/provider-contract/types/response.ts',
    'The whole LLMResponse, WireToolManifest and LLMChunk declarations moved behind the ' +
      'stable provider-port facade; only the closed response vocabulary belongs here.',
  ],
  [
    'src/provider-contract/intervention.ts',
    'The response port names safe intervention evidence and its typed terminal refusals. ' +
      'Its bounded projection and error classes have no imports, vendor, recorder or engine dependency.',
  ],
  [
    'src/provider-contract/types/provider.ts',
    'The whole LLMProvider, resilience-report and per-call hook declarations moved behind ' +
      'the stable facade, with the same provider request/response and capability types.',
  ],
  [
    'src/provider-contract/types/code.ts',
    'The whole code/browser ports and their three member feature detectors moved from the ' +
      'same already-allowed provider facade. They have no imports or vendor/engine dependency.',
  ],
  [
    'src/thinking/types.ts',
    'reached by `provider-contract/types.ts` for `ThinkingBlock`. No imports.',
  ],
  [
    'src/provider-contract/typedAnswerMark.ts',
    'reached by `provider-contract/types.ts` for `TypedAnswerMark` (`LLMMessage.answersAsk`), ' +
      'kept in its own file only for the size limit of `types.ts`. One interface, no imports.',
  ],
  [
    'src/provider-contract/innerCalls.ts',
    'reached by `provider-contract/types.ts` for `InnerCallRan` (`LLMMessage.calls`, the ' +
      'calls a tool made through `ctx.tools` that ran). One interface, no imports.',
  ],
  [
    'src/provider-contract/toolResultRecord.ts',
    'The tool result fields of the provider port. Its only import is the pure skill-body record type.',
  ],
  [
    'src/provider-contract/wireRole.ts',
    'The provider port’s existing wire-role type and immutable defaults. No imports.',
  ],
  [
    'src/thinking/replay.ts',
    'Replay metadata/report types reached by the provider PORT, plus a data-only refusal ' +
      'class. Its sole import points back to `LLMRequest` as a type: no replay planner, ' +
      'vendor, recorder or agent loop. That closed type boundary is pinned below.',
  ],
  [
    'src/cache/types.ts',
    'reached by `provider-contract/types.ts` for `CacheMarker` (`LLMRequest.cacheMarkers`), and it ' +
      'points straight back — the files here are one closed cluster of pure TYPE ' +
      'declarations with no runtime between them. Note the pure core does NOT get this one: ' +
      'it uses the `SkillCachePolicy` mirror instead.',
  ],
  [
    'src/lib/claim/claim.ts',
    '`Claim<T>` — reached by `cache/types.ts`, which types `CacheStrategy.extractMetrics` ' +
      'as `Claim<CacheMetrics>` so an unmeasured call cannot be read as a zero one ' +
      '(9.59.0). The purest leaf on either list: a tagged union and six one-line ' +
      'constructors, ZERO imports of its own, nothing in it that knows what an agent or a ' +
      'provider is. It moved here from `src/maps/claim/` precisely so that reaching it ' +
      'never means reaching the maps kernel — two unrelated consumers (the mount kernel ' +
      'and the cache meter) share one honesty primitive, and neither depends on the other.',
  ],
  [
    'src/lib/linearText.ts',
    '`trimLeading` / `trimTrailing` — `constrainedEnumPick` strips the quotes and dots a ' +
      'model wraps a bare id in. The reply is model output, and the `/[…]+$/` it used was ' +
      'quadratic on a long run of quotes, so the trim moved to the one linear owner every ' +
      'door shares. Character arithmetic over a string, ZERO imports, nothing in it that ' +
      'knows what an agent or a provider is.',
  ],
  [
    'src/lib/abort.ts',
    '`callUnder` — a constrained-enum pick IS a model call, and a cancelled run must ' +
      'cancel it: the signal rides the request, the wait is raced against it, and an ' +
      'answer that lands after it is refused rather than taken as a pick. The one owner ' +
      'of that rule for every provider call in the library. Helpers over `AbortSignal`, ' +
      'ZERO imports, nothing in it that knows what an agent or a provider is.',
  ],
];

/** Files where importing the framework is the job. Listed so the zone check
 *  can insist every file is placed, not so the fence inspects them. */
const HOST_ZONE = [
  `${IE}/SkillRegistry.ts`,
  `${IE}/buildInjectionEngineSubflow.ts`,
  `${IE}/buildInjectionEngineSubflow/chart.ts`,
  `${IE}/buildInjectionEngineSubflow/chart.test.ts`,
  `${IE}/buildInjectionEngineSubflow/delta.ts`,
  `${IE}/buildInjectionEngineSubflow/evaluate.ts`,
  `${IE}/buildInjectionEngineSubflow/gather.ts`,
  `${IE}/buildInjectionEngineSubflow/routeInjections.ts`,
  `${IE}/buildInjectionEngineSubflow/types.ts`,
  // The native Evaluate stage projects its recorder payload here. Neither
  // module is part of the standalone skill-graph host contract.
  `${IE}/evaluationCatalog.ts`,
  `${IE}/routingEntries.ts`,
  `${IE}/guardEvidence/index.ts`,
  `${IE}/guardEvidence/audit.test.ts`,
  `${IE}/devWarnHost.ts`,
  `${IE}/index.ts`,
  `${IE}/leases.ts`,
  `${IE}/messagesSlotRefusal.ts`,
  `${IE}/skillBodyDelivery.ts`,
  `${IE}/skillTools.ts`,
  `${IE}/skillsFromDir.ts`,
  `${IE}/skillsFromDir/frontmatter.ts`,
  `${IE}/skillsFromDir/frontmatter.test.ts`,
  `${IE}/optionKeys.ts`,
  `${IE}/skillsFromDirRoutes.ts`,
  `${IE}/factories/defineFact.ts`,
  `${IE}/factories/defineInjection.ts`,
  `${IE}/factories/defineInstruction.ts`,
  `${IE}/factories/defineMenuHint.ts`,
  `${IE}/factories/defineRelevanceHint.ts`,
  `${IE}/factories/defineSkill.ts`,
  `${IE}/factories/defineSteering.ts`,
  `${IE}/factories/defineStepsHint.ts`,
];

const DOOR = 'src/doors/skill-graph.ts';

// ── Reading the import graph ─────────────────────────────────────────────

/**
 * Every module specifier a file names, via the compiler's own parser.
 *
 * The parser is the point: a regex would miss `import('../../x.js').T` in a
 * type position (which is how `ToolResultStatus` crossed the boundary for two
 * minors) and would trip over specifiers quoted inside doc comments — and this
 * file's own doc comments quote several.
 */
function specifiersOf(absFile: string): string[] {
  const src = ts.createSourceFile(
    absFile,
    readFileSync(absFile, 'utf8'),
    ts.ScriptTarget.ES2022,
    true,
    ts.ScriptKind.TS,
  );
  const out: string[] = [];
  const take = (node: ts.Node | undefined): void => {
    if (node && ts.isStringLiteral(node)) out.push(node.text);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      take(node.moduleSpecifier);
    } else if (ts.isImportTypeNode(node)) {
      // `import('./x.js').T` — the type-position form.
      const arg = node.argument;
      if (ts.isLiteralTypeNode(arg)) take(arg.literal);
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0
    ) {
      take(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  return out;
}

/** Resolve a RELATIVE specifier to a repo-relative source path, or undefined. */
function resolveRelative(fromFile: string, spec: string): string | undefined {
  const base = resolve(REPO, dirname(fromFile), spec);
  const candidates = [
    base.replace(/\.js$/, '.ts'),
    base.replace(/\.js$/, '.tsx'),
    `${base}.ts`,
    join(base, 'index.ts'),
  ];
  for (const c of candidates) {
    if (existsSync(c) && statSync(c).isFile()) return relative(REPO, c);
  }
  return undefined;
}

interface Edge {
  readonly from: string;
  readonly spec: string;
  /** Repo-relative target, or undefined for a bare (package) specifier. */
  readonly to?: string;
}

/**
 * Walk the transitive closure of `roots`, STOPPING at the fence.
 *
 * Descending into a refused file would be honest but useless: one import of
 * `tools/tools.js` would report eleven more violations from inside
 * `tools/tools.js` itself, burying the one edge the author has to delete. So
 * the walk stays inside `allowed` and every reported edge is a BOUNDARY
 * crossing made by a file that is supposed to be inside.
 */
function closure(
  roots: readonly string[],
  allowed: ReadonlySet<string>,
): { files: Set<string>; escapes: Edge[] } {
  const files = new Set<string>();
  const escapes: Edge[] = [];
  const queue = [...roots];
  while (queue.length > 0) {
    const file = queue.shift()!;
    if (files.has(file)) continue;
    files.add(file);
    for (const spec of specifiersOf(resolve(REPO, file))) {
      const to = spec.startsWith('.') ? resolveRelative(file, spec) : undefined;
      if (to !== undefined && allowed.has(to)) {
        queue.push(to);
        continue;
      }
      escapes.push(to === undefined ? { from: file, spec } : { from: file, spec, to });
    }
  }
  return { files, escapes };
}

// ── The refusal ──────────────────────────────────────────────────────────

/** Why this particular crossing is refused, and what to do instead. */
function teach(spec: string): string {
  if (spec === 'footprintjs' || spec.startsWith('footprintjs/')) {
    return (
      'footprintjs is the FLOWCHART ENGINE. The skill graph is a decision layer that runs ' +
      'anywhere; importing the engine for it makes `agentfootprint/skill-graph` a lie. If you ' +
      'need the dev-mode flag, use the seam: `devWarn(msg)` / `devMode()` from `./devWarn.js`, ' +
      'which the host binds (see `devWarnHost.ts`).'
    );
  }
  if (spec.includes('tools/tools')) {
    return (
      '`tools/tools.ts` drags artifacts, credentials, check-in and tool sessions behind it. If ' +
      'you need a tool SHAPE, use `SkillTool` from `./hostContract.js` (a schema and something ' +
      'to run — the framework `Tool` satisfies it). If you need to DESCRIBE a tool, return a ' +
      '`SkillToolDescriptor` and let the host call `defineTool` on it — see ' +
      '`skillToolDescriptors.ts` and `skillTools.ts`.'
    );
  }
  if (spec.includes('core/agent/')) {
    return (
      'that is the AGENT LOOP. The loop depends on the graph, never the reverse — a loop type ' +
      'the graph needs is a type in the wrong place. Move it down to a leaf both sides can ' +
      'import (`semantics/toolOutcome.ts` is the worked example: `ToolResultStatus` moved there ' +
      'and `semantics/toolEffects.ts` re-exports it) and put the graph-facing shape on ' +
      '`hostContract.ts`.'
    );
  }
  if (spec.includes('adapters/')) {
    return (
      'the ADAPTER layer is provider vocabulary. The pure core does not make model calls. Use ' +
      'the structural mirror `SkillToolSchema` from `./hostContract.js`; if this file genuinely ' +
      'needs a provider, it belongs in the PROVIDER LAYER zone in this test, beside ' +
      '`llmClassifier.ts` — and then it must stay off `src/doors/skill-graph.ts`.'
    );
  }
  if (spec.includes('cache/')) {
    return (
      'the cache layer reaches the adapter layer. Use `SkillCachePolicy` from ' +
      '`./hostContract.js` — the structural mirror pinned by ' +
      '`test/type-regressions/SkillGraphBoundary.assignability.test.ts`.'
    );
  }
  if (spec.includes('recorder')) {
    return (
      'recorders are OBSERVERS of a run. The graph is consulted by a run; it does not watch ' +
      'one. Emit from the host instead (see `SkillGraphHost`, obligation 5).'
    );
  }
  return (
    'it is outside the fence. Either move what you need into `src/injection-engine/` as a ' +
    'pure module, put a structural shape on `hostContract.ts`, or move this file to the HOST ' +
    'zone list in this test and off `src/doors/skill-graph.ts`.'
  );
}

function violations(escapes: readonly Edge[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const e of escapes) {
    const key = `${e.from}|${e.spec}`;
    if (seen.has(key)) continue; // one file can name the same module many times
    seen.add(key);
    const target = e.to ?? `${e.spec} (a package, not a file in this repo)`;
    out.push(`\n  ${e.from}\n    imports '${e.spec}'  →  ${target}\n    REFUSED: ${teach(e.spec)}`);
  }
  return out;
}

const pureAllowed = new Set<string>([...PURE_CORE, ...PURE_LEAVES.map(([f]) => f), DOOR]);
const providerAllowed = new Set<string>([
  ...pureAllowed,
  ...PROVIDER_LAYER,
  ...PROVIDER_LEAVES.map(([f]) => f),
]);

// ── The tests ────────────────────────────────────────────────────────────

describe('skill-graph fence — the pure core', () => {
  it('every listed pure-core file exists (the list cannot rot silently)', () => {
    const missing = [...PURE_CORE, ...PROVIDER_LAYER, DOOR].filter(
      (f) => !existsSync(resolve(REPO, f)),
    );
    expect(missing).toEqual([]);
  });

  it.each(PURE_CORE)('%s reaches nothing outside the fence', (file) => {
    const { escapes } = closure([file], pureAllowed);
    const bad = violations(escapes);
    expect(
      bad.length === 0,
      `PURE CORE VIOLATION — ${file} left the skill-graph fence:${bad.join('')}\n\n` +
        `The fence exists because this layer is exported as \`agentfootprint/skill-graph\`, ` +
        `a subpath a host on another framework can import. Every edge above would load our ` +
        `agent loop into that host.\n`,
    ).toBe(true);
  });

  it('the whole `agentfootprint/skill-graph` door is pure, transitively', () => {
    const { files, escapes } = closure([DOOR], pureAllowed);
    const bad = violations(escapes);
    expect(
      bad.length === 0,
      `DOOR VIOLATION — \`agentfootprint/skill-graph\` is not framework-neutral:${bad.join('')}\n`,
    ).toBe(true);

    // And the door really does reach the graph (a fence over an empty set proves nothing).
    expect(files.has(`${IE}/skillGraph.ts`)).toBe(true);
    expect(files.has(`${IE}/hostContract.ts`)).toBe(true);
    expect(files.size).toBeGreaterThan(10);
  });

  it('the door does NOT export the provider layer', () => {
    const { files } = closure([DOOR], pureAllowed);
    for (const f of PROVIDER_LAYER) {
      expect(
        files.has(f),
        `${f} is in the door's closure. It needs an LLMProvider, so shipping it through ` +
          `\`agentfootprint/skill-graph\` would drag the adapter layer into a door that ` +
          `promises none. Export it from \`agentfootprint/context\` instead.`,
      ).toBe(false);
    }
  });

  it('the allow-listed leaves reach nothing outside the fence', () => {
    for (const [file, why] of [...PURE_LEAVES, ...PROVIDER_LEAVES]) {
      const specs = specifiersOf(resolve(REPO, file));
      const external = specs.filter((s) => {
        if (!s.startsWith('.')) return true;
        const to = resolveRelative(file, s);
        return to === undefined || !providerAllowed.has(to);
      });
      expect(
        external,
        `${file} is on the fence's allow-list ("${why}") but imports ${external.join(', ')}. ` +
          `An allow-listed file that reaches the loop hands the loop to the graph through the ` +
          `back door — either sever that import, add the target to the allow-list WITH ITS ` +
          `REASON, or drop this file from the allow-list.`,
      ).toEqual([]);
    }
  });
});

describe('skill-graph fence — the provider layer', () => {
  it('replay declarations reach only the provider type, never replay policy or persistence', () => {
    const file = 'src/thinking/replay.ts';
    const source = ts.createSourceFile(
      file,
      readFileSync(resolve(REPO, file), 'utf8'),
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS,
    );
    expect(specifiersOf(resolve(REPO, file))).toEqual(['../provider-contract/types.js']);
    const imports = source.statements.filter(ts.isImportDeclaration);
    expect(imports).toHaveLength(1);
    expect(imports[0]!.importClause?.isTypeOnly).toBe(true);
    expect(pureAllowed.has(file)).toBe(false);
  });

  it('the capability reader reaches only the provider type, never an adapter implementation', () => {
    const file = 'src/provider-contract/forcedToolChoice.ts';
    const source = ts.createSourceFile(
      file,
      readFileSync(resolve(REPO, file), 'utf8'),
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS,
    );
    expect(specifiersOf(resolve(REPO, file))).toEqual(['./types.js']);
    const imports = source.statements.filter(ts.isImportDeclaration);
    expect(imports).toHaveLength(1);
    expect(imports[0]!.importClause?.isTypeOnly).toBe(true);
    expect(pureAllowed.has(file)).toBe(false);
  });

  it.each(PROVIDER_LAYER)('%s may see the provider port, and nothing else new', (file) => {
    const { escapes } = closure([file], providerAllowed);
    const bad = violations(escapes);
    expect(
      bad.length === 0,
      `PROVIDER LAYER VIOLATION — ${file} reached past the adapter port:${bad.join('')}\n\n` +
        `This zone sees the provider port and its explicitly listed pure leaves, because a ` +
        `constrained-enum pick IS a model call. Vendor implementations belong in the HOST zone.\n`,
    ).toBe(true);
  });

  it('the provider layer really does use the port (the exception is not stale)', () => {
    const used = PROVIDER_LAYER.flatMap((f) =>
      specifiersOf(resolve(REPO, f)).filter((s) => s.includes('provider-contract/types')),
    );
    expect(
      used.length > 0,
      'No file in the PROVIDER LAYER imports the adapter port any more. The exception has ' +
        'outlived its reason — move these files into PURE_CORE and delete the zone.',
    ).toBe(true);
  });
});

describe('skill-graph fence — zone completeness', () => {
  it('every injection-engine file is placed in exactly one zone', () => {
    const walk = (dir: string): string[] =>
      readdirSync(resolve(REPO, dir), { withFileTypes: true }).flatMap((e) =>
        e.isDirectory()
          ? walk(`${dir}/${e.name}`)
          : e.name.endsWith('.ts')
          ? [`${dir}/${e.name}`]
          : [],
      );
    const onDisk = walk(IE).sort();
    const placed = [...PURE_CORE, ...PROVIDER_LAYER, ...HOST_ZONE];
    const dupes = placed.filter((f, i) => placed.indexOf(f) !== i);
    expect(dupes, 'a file is listed in two zones').toEqual([]);

    const unplaced = onDisk.filter((f) => !placed.includes(f));
    expect(
      unplaced,
      `New file(s) in ${IE} with no zone:\n  ${unplaced.join('\n  ')}\n\n` +
        `Place each one in this test: PURE_CORE (no engine, no loop — and it becomes part ` +
        `of \`agentfootprint/skill-graph\`), PROVIDER_LAYER (it makes a model call), or ` +
        `HOST_ZONE (it wires the graph into our agent). Deciding is the point; the fence ` +
        `will not decide for you.`,
    ).toEqual([]);

    const stale = placed.filter((f) => !onDisk.includes(f));
    expect(stale, 'zone list names a file that no longer exists').toEqual([]);
  });
});

describe('skill-graph fence — the structural mirrors', () => {
  /** Read an interface's members as `name: type` text, order-independent. */
  function membersOf(file: string, name: string): string[] {
    const src = ts.createSourceFile(
      file,
      readFileSync(resolve(REPO, file), 'utf8'),
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS,
    );
    let found: string[] | undefined;
    const visit = (node: ts.Node): void => {
      if (ts.isInterfaceDeclaration(node) && node.name.text === name) {
        found = node.members.map((m) => {
          const prop = m as ts.PropertySignature;
          const q = prop.questionToken ? '?' : '';
          return `${(prop.name as ts.Identifier).text}${q}: ${prop.type?.getText() ?? '?'}`;
        });
      }
      ts.forEachChild(node, visit);
    };
    visit(src);
    if (!found) throw new Error(`${name} not found in ${file}`);
    return [...found].sort();
  }

  /** Read a type alias's text, whitespace-normalized. */
  function aliasText(file: string, name: string): string {
    const src = ts.createSourceFile(
      file,
      readFileSync(resolve(REPO, file), 'utf8'),
      ts.ScriptTarget.ES2022,
      true,
      ts.ScriptKind.TS,
    );
    let found: string | undefined;
    const visit = (node: ts.Node): void => {
      if (ts.isTypeAliasDeclaration(node) && node.name.text === name) {
        found = node.type.getText().replace(/\s+/g, ' ');
      }
      ts.forEachChild(node, visit);
    };
    visit(src);
    if (found === undefined) throw new Error(`${name} not found in ${file}`);
    return found;
  }

  const HC = `${IE}/hostContract.ts`;

  it('SkillToolSchema mirrors LLMToolSchema', () => {
    expect(
      membersOf(HC, 'SkillToolSchema'),
      'The mirror drifted. `ActiveInjection.inject.tools[].schema` is typed by ' +
        '`SkillToolSchema` and assigned from a real `LLMToolSchema`; if the two stop matching ' +
        'field for field, either the assignment breaks or (worse) a field silently stops ' +
        'crossing the boundary. Update `hostContract.ts` to match `src/provider-contract/types.ts`.',
    ).toEqual(membersOf('src/provider-contract/types.ts', 'LLMToolSchema'));
  });

  it('SkillCachePolicyContext mirrors CachePolicyContext', () => {
    expect(membersOf(HC, 'SkillCachePolicyContext')).toEqual(
      membersOf('src/cache/types.ts', 'CachePolicyContext'),
    );
  });

  it('SkillCachePolicy mirrors CachePolicy', () => {
    const mirror = aliasText(HC, 'SkillCachePolicy').replace(/SkillCachePolicyContext/g, 'X');
    const origin = aliasText('src/cache/types.ts', 'CachePolicy').replace(
      /CachePolicyContext/g,
      'X',
    );
    expect(
      mirror,
      'The cache-policy mirror drifted from `src/cache/types.ts`. `ActiveInjection.cache` ' +
        'carries the declared policy across the boundary; a mirror that has lost a variant ' +
        'silently drops it (the 7.21.0 "resolved to never" bug, again).',
    ).toBe(origin);
  });

  it('ToolResultStatus is declared once, in the pure leaf', () => {
    const leaf = 'src/semantics/toolOutcome.ts';
    expect(aliasText(leaf, 'ToolResultStatus')).toContain("'denied'");
    // The envelope grammar re-exports; it must not re-declare.
    const effects = readFileSync(resolve(REPO, 'src/semantics/toolEffects.ts'), 'utf8');
    expect(
      /export type ToolResultStatus\s*=/.test(effects),
      '`semantics/toolEffects.ts` declares ToolResultStatus again. Two declarations of a ' +
        'closed vocabulary drift; the graph reads the one in `toolOutcome.ts`, so the envelope ' +
        'grammar must re-export it, not re-state it.',
    ).toBe(false);
  });
});
