import type { LLMToolSchema } from '../../../provider-contract/types.js';
import type { Tool } from '../../../tools/tools.js';
import { sameToolParty, type ToolParty } from '../../../tools/toolParty.js';
import type { WireCandidate } from '../wireCollisions.js';

/**
 * The same CONTRACT arriving twice — an always-visible skill's tool rides the
 * static list AND, once the skill is active, the injection list. One claim,
 * two routes; not a loser of itself.
 */
const sameContract = (a: LLMToolSchema, b: LLMToolSchema): boolean =>
  a.name === b.name &&
  a.description === b.description &&
  JSON.stringify(a.inputSchema ?? null) === JSON.stringify(b.inputSchema ?? null);

/**
 * THE WIRE MERGE (9.92.0) — first occurrence wins, and the record of who won
 * and who lost is produced by the SAME pass that produces the list, so the two
 * cannot disagree about a name.
 *
 * Order is the caller's: `[static, provider, skill, step]`. A `registry`
 * candidate is the static list; a `provider` candidate the resolved
 * `ToolProvider` list; a `skill` candidate an active skill's `inject.tools`;
 * a `framework` candidate the step tool. Two candidates from one provider
 * under one name (a composed provider serving a name twice) lose to each
 * other by the same rule and are reported the same way. The SAME
 * implementation put forward twice — an always-visible skill's tool rides the
 * static list and the active-injection list; two skills may share one `Tool`
 * reference — is one claim and draws nothing: identity is by `tool`, and only
 * where no implementation is known (a chart without a claimant record) by
 * party + contract.
 *
 * @example
 * ```ts
 * const { merged, winners, losers } = mergeWire([
 *   { schema: { name: 'x', description: 'a' }, party: { channel: 'provider', id: 'p' } },
 *   { schema: { name: 'x', description: 'b' }, party: { channel: 'skill', id: 's' } },
 * ]);
 * merged.map((t) => t.description);            // ['a']
 * winners.get('x');                             // { channel: 'provider', id: 'p' }
 * losers.get('x')?.map((c) => c.party);          // [{ channel: 'skill', id: 's' }]
 * ```
 */
export function mergeWire(candidates: readonly WireCandidate[]): {
  readonly merged: readonly LLMToolSchema[];
  readonly winners: ReadonlyMap<string, ToolParty>;
  readonly putForward: ReadonlyMap<string, readonly WireCandidate[]>;
  /** Every candidate that lost its name, in candidate order — competing losers. */
  readonly losers: ReadonlyMap<string, readonly WireCandidate[]>;
  /**
   * The winning IMPLEMENTATION per served name, where the candidate carried one
   * (honesty layer 2): the inputs layer decorates a served schema from the
   * rules of the tool that will answer it. A name with no known tool (a chart
   * with no claimant record) is absent — and is not decorated; the dispatch
   * re-read is its guard.
   */
  readonly winningTools: ReadonlyMap<string, Tool>;
} {
  const merged: LLMToolSchema[] = [];
  const winners = new Map<string, ToolParty>();
  const putForward = new Map<string, WireCandidate[]>();
  const losers = new Map<string, WireCandidate[]>();
  const winningTools = new Map<string, Tool>();
  for (const candidate of candidates) {
    const { schema, party } = candidate;
    const name = schema.name;
    const already = putForward.get(name);
    if (already) {
      const first = already[0];
      already.push(candidate);
      const sameImplementation =
        candidate.tool !== undefined && first.tool !== undefined
          ? candidate.tool === first.tool
          : sameToolParty(party, first.party) && sameContract(schema, first.schema);
      if (sameImplementation) continue;
      const lost = losers.get(name);
      if (lost === undefined) losers.set(name, [candidate]);
      else lost.push(candidate);
      continue;
    }
    putForward.set(name, [candidate]);
    winners.set(name, party);
    if (candidate.tool !== undefined) winningTools.set(name, candidate.tool);
    merged.push(schema);
  }
  return { merged, winners, losers, putForward, winningTools };
}
