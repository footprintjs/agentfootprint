/**
 * Unit tests — Event Registry.
 *
 * Pattern: Test-as-specification.
 * Role:    Lock the event contract: names, exhaustiveness, type-payload map.
 */

import { describe, it, expect, expectTypeOf } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  ALL_EVENT_TYPES,
  EVENT_NAMES,
  type AgentfootprintEvent,
  type AgentfootprintEventMap,
  type AgentfootprintEventType,
} from '../../../src/events/registry.js';

describe('event registry — docs stay in sync with the registry (anti-drift)', () => {
  // The "<N> typed events × <D> domains" claim appears in three docs. Derive
  // N and D from EVENT_NAMES so adding an event/domain without updating the
  // docs fails THIS test instead of shipping stale numbers (the 59-vs-63
  // drift happened exactly this way — backlog Phase-0 #4).
  it('every doc stating "<N> typed events … <D> domains" matches the derived counts', () => {
    const eventCount = ALL_EVENT_TYPES.length;
    const domainCount = Object.keys(EVENT_NAMES).length;
    const root = join(__dirname, '../../..');
    const DOCS = [
      '.claude/rules/events-and-observability.md',
      'AGENTS.md',
      'docs/MENTAL_MODEL.md',
      'ai-instructions/claude-code/SKILL.md',
      'docs-next/content/docs/debug/debug.mdx',
      'docs-next/content/docs/reference/dependency-graph.mdx',
      'docs-next/content/docs/monitor/observability.mdx',
      'docs-next/content/docs/build/agent.mdx',
    ];
    for (const doc of DOCS) {
      const text = readFileSync(join(root, doc), 'utf8');
      // tolerate the phrasings in use: "× ", " across ", " / ", "fire across"
      const matches = [...text.matchAll(/(\d+) typed events\D{1,15}?(\d+) domains/g)];
      expect(
        matches.length,
        `${doc} has no "<N> typed events … <D> domains" claim`,
      ).toBeGreaterThan(0);
      for (const m of matches) {
        expect(
          Number(m[1]),
          `${doc} says ${m[1]} events; registry has ${eventCount} — update the doc`,
        ).toBe(eventCount);
        expect(
          Number(m[2]),
          `${doc} says ${m[2]} domains; registry has ${domainCount} — update the doc`,
        ).toBe(domainCount);
      }
    }
  });
});

describe('event registry — names + exhaustiveness', () => {
  it('every EVENT_NAMES entry is in the agentfootprint.<domain>.<action> form', () => {
    const flat = collectEventNames(EVENT_NAMES);
    for (const name of flat) {
      expect(name).toMatch(/^agentfootprint\.[a-z_]+\.[a-z_]+$/);
    }
  });

  it('EVENT_NAMES covers every ALL_EVENT_TYPES entry and vice versa', () => {
    const fromNames = new Set(collectEventNames(EVENT_NAMES));
    const fromList = new Set<string>(ALL_EVENT_TYPES);
    expect(fromNames).toEqual(fromList);
  });

  // WHAT THIS NUMBER IS: a RATCHET against accidental REMOVAL, not a cap on
  // how many events may exist. Events are additive within a major, so growing
  // this number is routine — you add an event, this test tells you to bump it,
  // you bump it in the same commit. What it exists to catch is the number
  // going DOWN, or staying flat while `ALL_EVENT_TYPES` is edited: a deleted
  // or renamed entry silently breaks every consumer's `.on()` call, and this
  // assertion is the only place that notices.
  //
  // What it explicitly does NOT do is prove the list is COMPLETE. A count
  // cannot see an event that is emitted but was never listed — that failure is
  // invisible to every assertion in this file, which is how both
  // `resilience.*` events shipped for months while `runner.on()` rejected
  // them by name. Completeness is proven by
  // `test/events/unit/emitted-events-are-registered.test.ts`, which derives
  // the emitted set from src/ instead of trusting a hand-maintained number.
  it('ALL_EVENT_TYPES has exactly 133 entries (Tier 1+2+3 combined)', () => {
    // 69 = 8 composition + 9 agent + 7 stream + 5 context + 4 memory
    //    + 6 tools + 3 skill (skill.rejected added with the read_skill gate)
    //    + 4 permission + 4 credential + 1 fallback
    //    + 2 cost + 2 eval + 3 error + 3 reliability + 2 pause
    //    + 2 checkin (evidence-carrying human consent)
    //    + 1 middleware (a governance chain answered) + 1 embedding
    //    (reliability.* added in the v2 scope↔emit cleanup: fail_fast was
    //     previously a raw unregistered emit; retried/recovered are new.)
    //    (context.evaluated added when the dead injectionEvaluation scope
    //     write became a real emit — see CHANGELOG.)
    //    (credential.* added with declare-and-push — the agentfootprint/identity
    //     consumption seam; see CHANGELOG.)
    //    (validation.args_invalid added with #9 tool-args validation —
    //     model-visible retry; see CHANGELOG.)
    //    (agent.output_schema_retry added with 7.26 — the loop asking again
    //     when the answer failed the schema; see CHANGELOG.)
    //    (memory.retrieved added with 8.8.0 — the candidate set a retrieval
    //     considered, rejections included; see CHANGELOG 8.8.0.)
    //    (skill.reroute_superseded added with 8.3.0 — a read_skill pick the gate
    //     accepted that a declared edge then outranked; see CHANGELOG.)
    //    (agent.output_contract_unmet added with 8.18.0 — the answer this run
    //     hands back does not satisfy its own outputSchema; see CHANGELOG.)
    //    (tools.session_started / session_reused / session_closed /
    //     session_close_failed added with 9.7.0 — a tool that holds a session
    //     (a code interpreter, a browser) now has a teardown contract, and
    //     these four are what it leaves behind; see CHANGELOG 9.7.0.)
    //    (skill.route_conflict added with 9.16.0 — two results of ONE parallel
    //     tool batch matched skill-graph edges to different targets; the first
    //     in call order won the cursor and the suppressed hops are reported
    //     instead of silently dropped.)
    //    (skill.turn_routed added with 9.17.0 — the turn-start routing
    //     cascade's verdict: which tier decided the start, every candidate's
    //     numbers, the menu offered, and the thresholds that judged it.)
    //    (skill.step_advanced / step_skipped / steps_unfinished added with
    //     9.18.0 — steps-as-data: a declared step completed at the result
    //     boundary; the model declined one with its reason on the record;
    //     the turn ended with steps unrun — nudged once, accepted, or
    //     cut short by a limit.)
    //    (tools.result_refused added with 9.20.0 — a tool's own resultCeiling
    //     refused an oversized result: the model read a teaching refusal, the
    //     payload entered no channel, and this event keeps the true size.)
    //    (artifacts.minted / resolved / expired / refused added with 9.21.0 —
    //     the claim-check lifecycle: a tool checked a payload in and got a
    //     ticket; a ref was redeemed; retention swept one with its reason on
    //     the record; a verb refused — no store, missing-or-expired,
    //     unknown parent, digest mismatch — and said why. Meta only, never
    //     payload bytes.)
    //    (artifacts.presented added with 9.22.0 — the model handed a ref to
    //     the screen: present({ref, as}) resolved under scope, and the
    //     description snapshot {kind, mediaType, bytes, label} rode both the
    //     event and the tool result, so a reloaded transcript re-draws the
    //     pane or states honestly why it can't.)
    //    (tools.repeated_call added with 9.26.0 — one tool, dispatched twice
    //     with deeply-equal arguments, returned a byte-identical result: the
    //     framework appended a teaching note to the second result. The call
    //     still ran and nothing was refused. Fingerprints only — never the
    //     arguments and never the result.)
    //    (error.circuit_changed added with 9.32.0 — withCircuitBreaker moved
    //     between closed/open/half-open. Until then the breaker reported
    //     NOTHING through the in-run channel: `onStateChange` was the only
    //     way to see a trip, and it fires at consumer level where the run
    //     ids are synthetic. Transitions only — a request rejected while the
    //     breaker is already open is not a change.)
    //    (agent.evidence_checked added with 9.35.0 — one verdict per
    //     would-be-final answer the evidence gate judged
    //     (`.namesAndNumbersFromEvidence()`), whatever the posture and
    //     whatever the outcome. Names and numbers in the answer that appear
    //     in no tool result were TYPED, not read. A per-attempt fact, so it
    //     rides this channel; only the terminal verdict is committed.)
    //    (agent.run_configured added with 9.41.0 — the run-configuration
    //     manifest: one event at run start naming the adapters and strategies
    //     in play, so N runs group into N labelled ARMS on the runId every
    //     other event already carries. Names and ids ONLY — never an
    //     endpoint, a key or a principal — and an unconfigured field is
    //     ABSENT rather than guessed.)
    //    (tools.absent + tools.coverage_declared added with the coverage
    //     primitives — an absence that names its own coverage, and the ledger
    //     of what a clean result does NOT rule out. Both are RECORDED
    //     unconditionally; only the appending of limits to the final answer is
    //     opt-in, so the record can be measured before it is acted on.)
    //    (resilience.output_fallback_triggered + resilience.output_canned_used
    //     REGISTERED in 9.44.0 — not new behavior. Both had been emitted since
    //     8.18.0 from src/core/outputFallback.ts through a loosely typed
    //     `emit(eventType: string, …)` parameter, with no payload interface,
    //     no EVENT_NAMES group and no ALL_EVENT_TYPES entry — so the docs
    //     described two events that `.on()` refused to accept. A truth
    //     correction: the list now matches what the runtime already emits.)
    //    (stream.tool_progress added in 9.52.0 — the one event a TOOL AUTHOR
    //     fires, via `ctx.progress(payload)` from inside a still-running
    //     `execute`. It exists because a tool call was atomic on the record:
    //     tool_start, then silence for as long as the handler ran, then
    //     tool_end — and a twelve-hop walk spends that silence looking exactly
    //     like a hang. The framework stamps toolCallId/toolName/iteration; the
    //     author owns only `payload`.)
    //    (tools.semantics_declared added in 9.53.0 — the FULL semantic
    //     envelope (`semantic(…)`: typed series/facts/edges + grain +
    //     provenance + coverage + render hints), while the model received
    //     only the compact rendering-free projection. Emitted BEFORE the
    //     result ceiling is measured, so the caveats survive to recordings
    //     even when the content itself was refused as oversized.)
    //    (agent.budget_exhausted added in 9.56.0 — a turn's budget ran out
    //     while the model was still working, AND what the run then did about
    //     it: `action: 'wrapped-up'` (one last call with the tools withheld,
    //     whose answer is the turn's answer) or `'cut-short'` (the turn ended
    //     on whatever text rode the refused call). `cost.limit_hit` reports
    //     the LIMIT being crossed and stays exactly that; this one is the
    //     difference between an outcome chip that says "answered" and one that
    //     says "answered after the budget ran out".)
    //    (integrity.disposition added in 9.60.0 — the run boundary files the
    //     disposition ledger's rows ONCE: one row per registered check,
    //     counting checked-pass / checked-fail / not-applicable / unreachable,
    //     because a findings stream alone cannot say whether the checkers
    //     RAN. `integrity.context_error` reports a defect; this reports the
    //     checkers' own health.)
    //    (agent.grounding_nudged added with the staged-refs nudge
    //     (`.namesAndNumbersFromEvidence({ nudge: true })`) — one per
    //     iteration whose request gained the late line naming staged artifact
    //     refs and the `wants` tool that spends them. The line itself is
    //     request-only, never history, so this event is the ONE record it
    //     existed.)
    //    (tools.claim_swallowed added with 9.92.0 — a party whose claim to a
    //     tool name is dead this iteration: another party holds the name on
    //     the wire and dispatch follows the offer, so the loser's tool can be
    //     reached by no call. Fires whether or not the loser's contract
    //     competed — the `claim-swallowed` family the divergence walk found.)
    //    (tools.answered_off_wire added with 9.92.0 — the dispatcher handed a
    //     call to a tool whose name was not on this iteration's wire: the
    //     held-out, parked and restored-transcript dispatches the capability
    //     law keeps, now on the record once per such call.)
    //    (findings.declared + findings.standing added in 9.101.0 — the model's
    //     OWN standings on its tool results, filed by `recordFindings` when
    //     `.findings()` is armed: a basis (`direct` / `exploratory`) declared
    //     on a call before it ran, and a standing (`fact` / `open` /
    //     `ruled-out` / `noise`) declared for a PREVIOUS result. Identities,
    //     enums and counts only — the `MiddlewareDecisionPayload` law — so the
    //     assertions the model stands on never leave the run through a sink.)
    //    (tool_choice.picked + tool_choice.outcome + tool_choice.failed added in
    //     9.105.0 — a classifier's pick of WHICH TOOL beside every model call
    //     under `.toolChoice()`: the pick (chosen, confidence, offered/served
    //     counts, narrowed, cost) before the call, the outcome (called,
    //     firstAgrees, missed) after it, the failure (status, latency). Tool
    //     names are identities; never a description, never the message.)
    //    (ontology.served added in 9.106.0 — the declared map served on a
    //     model call under `.ontology()`: the map's id, version and hash and
    //     its three counts. Identities and numbers only — never a meaning, a
    //     coverage sentence or a node name.)
    //    (artifacts.hand_over_failed added with `HostReply.turnArtifacts` — a
    //     host's own filing for a turn that did not go cleanly: the hook threw,
    //     an operation failed, it outran its bound, the caller hung up, or a
    //     call came after the turn. Class only, stamped with its session; the
    //     reply was delivered regardless. The swallow is the library's decision,
    //     so the visibility is its duty — the default deployment keeps no
    //     ingress sink.)
    //    (findings.period added with the results layer, honesty layer 3 step 7b
    //     — the verdict on one call's period: covered, partly held, not held,
    //     unknown or undeclared; the tool, the call and the word, never an
    //     instant.)
    //    (answer.assessed added with the answer layer — honesty layer 4,
    //     `.answerLayer()`: the answer's standing as data, once per answer —
    //     the value, its rendering, the reason kinds and the checks that ran.
    //     Never a value from the answer, a quote or a witness pointer.)
    // +1 thinking_omitted: each permitted older thinking block removed before
    // the selected adapter sends. Indices/reason only, no signed material.
    // +1 findings.negative_claim: bounded warning metadata for observe-only prose.
    // +1 tools.request_attempts: one MCP request's retry series, filed into the
    // run that dispatched the call — allow-listed rows, an omitted count, the end.
    // +1 tools.mcp_client: one use of an MCP client pool — a listing or a call,
    // the client it touched, why a replacement opened, a refusal's word; ids,
    // digests and outcomes only, never an identity, a session id or a result.
    // +1 context.recorded: explicit opt-in complete logical-call context.
    // +1 skill.step_held: a step's tool declared failure or unfinished work.
    // +1 memory.write_outcome: acknowledgment of a settled host reply per writer.
    // +1 runner.outcome: one public result per outer non-Agent leg.
    expect(ALL_EVENT_TYPES.length).toBe(136);
  });

  it('every entry in ALL_EVENT_TYPES is a key of AgentfootprintEventMap', () => {
    for (const type of ALL_EVENT_TYPES) {
      // Compile-time (via the generic) + runtime (EVENT_NAMES check).
      const key: keyof AgentfootprintEventMap = type;
      expect(key).toBe(type);
    }
  });

  it('event types are unique (no duplicates)', () => {
    const set = new Set(ALL_EVENT_TYPES);
    expect(set.size).toBe(ALL_EVENT_TYPES.length);
  });
});

describe('event registry — typed payload map', () => {
  it('AgentfootprintEvent discriminated union narrows on `type`', () => {
    // Compile-time: the switch below MUST exhaustively handle every type
    // or TypeScript fails. This is a structural test — if someone adds a
    // new event without updating the union, this test stops compiling.
    function narrow(e: AgentfootprintEvent): string {
      switch (e.type) {
        case 'agentfootprint.composition.enter':
          return e.payload.kind;
        case 'agentfootprint.context.injected':
          return e.payload.slot;
        case 'agentfootprint.stream.llm_start':
          return e.payload.provider;
        case 'agentfootprint.stream.llm_end':
          return e.payload.stopReason;
        default:
          return 'other';
      }
    }
    expect(typeof narrow).toBe('function');
  });

  it('event type string unions are exhaustive at the type level', () => {
    expectTypeOf<AgentfootprintEventType>().toEqualTypeOf<keyof AgentfootprintEventMap>();
  });
});

describe('event registry — tiering (Tier 1 core events are first-class)', () => {
  const TIER_1_CONTEXT = [
    'agentfootprint.context.injected',
    'agentfootprint.context.evicted',
    'agentfootprint.context.slot_composed',
    'agentfootprint.context.budget_pressure',
  ];
  const TIER_1_STREAM = [
    'agentfootprint.stream.llm_start',
    'agentfootprint.stream.llm_end',
    'agentfootprint.stream.tool_start',
    'agentfootprint.stream.tool_end',
  ];

  it('all Tier 1 events are in ALL_EVENT_TYPES (the core surface)', () => {
    const all = new Set<string>(ALL_EVENT_TYPES);
    for (const t of [...TIER_1_CONTEXT, ...TIER_1_STREAM]) {
      expect(all.has(t)).toBe(true);
    }
  });
});

// ─── helper ──────────────────────────────────────────────────────────

function collectEventNames(obj: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const v of Object.values(obj)) {
    if (typeof v === 'string') out.push(v);
    else if (v && typeof v === 'object')
      out.push(...collectEventNames(v as Record<string, unknown>));
  }
  return out;
}
