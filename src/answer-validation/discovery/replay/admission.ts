import { ownData } from '../../../lib/boundedJson.js';
import { count, named } from '../policy/contract.js';
import type { FindingProofLink, FindingProofStep } from './types.js';

type Facts = FindingProofStep['facts'];

// A producer that serialized one extra host argument must never turn that
// argument into model context, even when storage faithfully retained it.
const fields = new Map<string, readonly string[]>([
  ['bind', ['factId', 'revision', 'scopes']],
  ['plan', ['selection', 'strategy', 'version']],
  ['gate', ['allowed', 'reason']],
  ['dispatch', ['decision']],
  ['read', ['scope', 'outcome', 'examined', 'matches', 'usable']],
  ['skip', ['didRead']],
  ['assess', ['gap']],
  ['recover', ['retry', 'recovery']],
  ['continue', ['decision']],
  ['again', ['continuing']],
  ['finish', ['finished']],
  ['verify', ['verdict', 'reason']],
  ['deliver', ['answer']],
]);

export function admittedFacts(stage: string, facts: Facts, prior?: Facts) {
  const names =
    stage === 'read' && facts.didRead === false
      ? ['didRead', 'stop']
      : stage === 'plan' && facts.selection !== 'exact-match'
      ? ['selection']
      : fields.get(stage);
  if (!names || Object.keys(ownData(facts, names)).length !== names.length) return false;
  for (const key of names) {
    const value = facts[key];
    switch (key) {
      case 'scopes':
        if (!Array.isArray(value) || !value.length || !value.every(named)) return false;
        break;
      case 'examined':
      case 'matches':
      case 'usable':
        if (value !== null && !count(value)) return false;
        break;
      case 'allowed':
      case 'retry':
        if (typeof value !== 'boolean') return false;
        break;
      case 'continuing':
      case 'finished':
        if (value !== true) return false;
        break;
      case 'didRead':
        if (value !== false) return false;
        break;
      default:
        if (!named(value)) return false;
    }
  }
  if (stage === 'dispatch') return facts.decision === (prior?.allowed ? 'read' : 'skip');
  if (stage === 'continue') return facts.decision === (prior?.retry ? 'again' : 'finish');
  if (stage === 'verify')
    return ['found', 'partial', 'absent-in-scope', 'unknown'].includes(String(facts.verdict));
  if (stage === 'deliver') return facts.answer === prior?.verdict || facts.answer === 'withheld';
  return true;
}

export function validCounts({ outcome, examined, matches, usable }: Facts) {
  return (
    outcome === 'returned' &&
    count(examined) &&
    count(matches) &&
    matches <= examined &&
    (usable === null || (count(usable) && usable <= matches))
  );
}

const writes = new Map<string, readonly string[]>([
  ['bind', ['factId', 'revision', 'scopes', 'continuing', 'attempts']],
  ['plan', ['strategy', 'selection', 'version', 'nextScope']],
  ['gate', ['allowed', 'gateNumber', 'remainingReads', 'gateReason']],
  ['read', ['didRead', 'occurrence', 'attempts', 'dispatchStop']],
  ['skip', ['didRead']],
  ['assess', ['assessmentNumber', 'gap']],
  ['recover', ['retry', 'nextScope', 'recovery']],
  ['again', ['continuing']],
  ['finish', ['finished']],
  ['verify', ['verdict', 'verifiedReason']],
]);

export function admittedLink(link: FindingProofLink, writer?: FindingProofStep) {
  if (!writer) return false;
  if (link.kind === 'control') {
    ownData(link, ['kind', 'step']);
    return writer.stage === 'dispatch' || writer.stage === 'continue';
  }
  ownData(link, ['kind', 'step', 'via']);
  return link.kind === 'data' && named(link.via) && writes.get(writer.stage)?.includes(link.via);
}
