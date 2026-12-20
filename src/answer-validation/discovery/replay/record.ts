import { admittedFacts, admittedLink, validCounts } from './admission.js';
import { named } from '../policy/contract.js';
import type { FindingProofReference, FindingProofStep } from './types.js';

export const MAX_RECORD = 65_536;

type Row = Omit<FindingProofStep, 'status'> & { readonly occurrence?: string };
interface Packet {
  readonly version: 1;
  readonly runId: string;
  readonly rows: readonly Row[];
}

// One serial stage per commit. The grammar is the transcript of this flow,
// never a rule that re-runs its planner or inserts a missing branch.
const routes = new Map<string, string>([
  ['bind', 'plan'],
  ['plan', 'gate'],
  ['gate', 'dispatch'],
  ['read', 'assess'],
  ['skip', 'assess'],
  ['assess', 'recover'],
  ['recover', 'continue'],
  ['again', 'gate'],
  ['finish', 'verify'],
  ['verify', 'deliver'],
]);

const reads = new Map<string, readonly string[]>([
  ['plan', ['factId', 'revision', 'scopes']],
  ['gate', ['continuing', 'strategy']],
  ['dispatch', ['allowed', 'gateNumber', 'remainingReads']],
  ['read', ['allowed', 'nextScope', 'factId', 'revision', 'strategy']],
  ['assess', ['didRead', 'attempts', 'gateNumber']],
  ['continue', ['retry', 'assessmentNumber']],
  ['verify', ['finished', 'factId', 'attempts', 'gap', 'allowed']],
  ['deliver', ['verdict', 'verifiedReason']],
]);

function linked(row: Row, prior: Row | undefined, steps: Map<string, FindingProofStep>) {
  if (!prior) return row.stage === 'bind' && !row.parents.length;
  if (row.parents.some((link) => !admittedLink(link, steps.get(link.step)))) return false;
  if (prior.stage === 'dispatch' || prior.stage === 'continue') {
    if (
      row.stage !== prior.facts.decision ||
      !row.parents.some((link) => link.kind === 'control' && link.step === prior.id)
    )
      return false;
  } else if (routes.get(prior.stage) !== row.stage) return false;
  if (
    row.stage === 'read' &&
    row.facts.didRead !== false &&
    !row.parents.some((link) => link.kind === 'data' && link.via === 'attempts')
  )
    return false;
  if (
    prior.stage === 'read' &&
    prior.facts.didRead !== false &&
    !row.parents.some(
      (link) => link.kind === 'data' && link.step === prior.id && link.via === 'occurrence',
    )
  )
    return false;
  if (
    row.stage === 'recover' &&
    (row.facts.retry === true || Object.hasOwn(row.facts, 'strategyMode')) &&
    !row.parents.some(
      (link) => link.kind === 'data' && link.step === prior.id && link.via === 'gap',
    )
  )
    return false;
  return (reads.get(row.stage) ?? []).every((key) =>
    row.parents.some((link) => link.kind === 'data' && link.via === key),
  );
}

const COUNT_EVIDENCE = new Set([
  'direct-match',
  'check-measurement',
  'established',
  'unchecked-scope',
  'no-verified-match',
  'missing-calculation-inputs',
  'incomplete-coverage',
]);

/** Only called on our projection at capture or on matching, independently pinned bytes. */
export function projectRecord(packet: unknown) {
  const { version, runId, rows } = packet as Packet;
  if (
    version !== 1 ||
    !named(runId) ||
    !Array.isArray(rows) ||
    (rows.length !== 11 && rows.length !== 18)
  )
    return;
  const { factId, revision, scopes } = rows[0].facts;
  if (!named(factId) || !named(revision) || !Array.isArray(scopes)) return;
  const references: FindingProofReference[] = [];
  const steps = new Map<string, FindingProofStep>();
  const indexed = Object.hasOwn(rows[0], 'commitIdx');
  let prior: Row | undefined;
  for (const row of rows) {
    const { id, stage, parents, facts, occurrence } = row;
    if (
      (indexed ? row.commitIdx !== steps.size : Object.hasOwn(row, 'commitIdx')) ||
      !named(id) ||
      id.length > 128 ||
      id === 'answer' ||
      steps.has(id) ||
      !admittedFacts(stage, facts, prior?.facts, steps.size === 6) ||
      !linked(row, prior, steps)
    )
      return;
    if (stage === 'read' && facts.didRead !== false) {
      const scope = facts.scope;
      if (
        !named(occurrence) ||
        !scopes.includes(scope) ||
        references.some((entry) => entry.occurrence === occurrence)
      )
        return;
      references.push(Object.freeze({ scope, occurrence }));
    } else if (occurrence !== undefined) return;
    if (
      prior?.stage === 'read' &&
      prior.facts.didRead !== false &&
      COUNT_EVIDENCE.has(String(facts.gap)) &&
      !validCounts(prior.facts)
    )
      return;
    if (
      prior?.stage === 'read' &&
      prior.facts.didRead !== false &&
      !COUNT_EVIDENCE.has(String(facts.gap))
    ) {
      // A failed read, an ambiguous subject or stale evidence must never answer a quantity.
      const attempt = steps.get(prior.id);
      if (!attempt) return;
      const { scope, outcome } = prior.facts;
      steps.set(prior.id, { ...attempt, facts: { scope, outcome } });
    }
    steps.set(id, {
      status: 'recorded',
      id,
      ...(indexed && { commitIdx: row.commitIdx }),
      stage,
      facts,
      parents,
    });
    prior = row;
  }
  if (prior?.stage !== 'deliver') return;
  const reached = new Set([prior.id]);
  for (const id of reached) for (const link of steps.get(id)?.parents ?? []) reached.add(link.step);
  if (reached.size !== steps.size) return;
  return {
    root: prior.id,
    identity: { runId, factId, revision, scopes, references: Object.freeze(references) },
    steps,
  };
}
