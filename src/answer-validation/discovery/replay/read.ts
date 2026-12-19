import { awaitUnder } from '../../../lib/abort.js';
import { copyJson, ownData } from '../../../lib/boundedJson.js';
import { sha256Hex } from '../../../lib/sha256.js';
import { stableJson } from '../../../lib/stableJson.js';
import { named } from '../policy/contract.js';
import { MAX_RECORD, projectRecord } from './record.js';
import type { FindingProofHost, FindingProofPin, FindingProofResult } from './types.js';

const gap = () => ({ status: 'unknown', reason: 'incomplete-evidence' } as const);
const denied = () => ({ status: 'unavailable' } as const);

/** Detached, including nested references. Mutating the application's binding cannot redirect a tool. */
export function bindProofPin(pin: FindingProofPin): FindingProofPin {
  const bound = copyJson(pin, 49_152, true, 4) as FindingProofPin;
  ownData(bound, ['runId', 'sha256', 'factId', 'revision', 'scopes', 'references']);
  const { runId, sha256, factId, revision, scopes, references } = bound;
  if (
    !named(runId) ||
    !named(factId) ||
    !named(revision) ||
    typeof sha256 !== 'string' ||
    !/^[0-9a-f]{64}$/u.test(sha256) ||
    !Array.isArray(scopes) ||
    !scopes.length ||
    scopes.length > 32 ||
    !scopes.every(named) ||
    new Set(scopes).size !== scopes.length ||
    !Array.isArray(references) ||
    references.length > 2 ||
    references.some((ref) => {
      const { scope, occurrence } = ownData(ref, ['scope', 'occurrence']);
      return !named(scope) || !scopes.includes(scope) || !named(occurrence);
    }) ||
    new Set(references.map((ref) => ref.occurrence)).size !== references.length
  )
    throw new TypeError('Invalid finding proof pin');
  return bound;
}

function permitted(pin: FindingProofPin, check: FindingProofHost['authorize']): boolean {
  const { runId, sha256, factId, revision, scopes, references } = pin;
  const result = { runId, sha256, factId, revision };
  try {
    return (
      check(Object.freeze(result)) === true &&
      scopes.every((scope) => check(Object.freeze({ ...result, scope })) === true) &&
      references.every(
        ({ scope, occurrence }) => check(Object.freeze({ ...result, scope, occurrence })) === true,
      )
    );
  } catch {
    return false;
  }
}

/**
 * Reopen one host-pinned result, starting at its answer. Pass a returned parent ID to step back.
 * Access is checked before storage and again before disclosure. Reads never run a business tool.
 */
export async function readFindingProof(
  host: FindingProofHost,
  step = 'answer',
  signal?: AbortSignal,
): Promise<FindingProofResult> {
  if (typeof step !== 'string' || !step || step.length > 128 || signal?.aborted) return denied();
  try {
    const pin = bindProofPin(host.pin);
    const authorize = host.authorize.bind(host);
    if (!permitted(pin, authorize)) return denied();
    const record = await awaitUnder(signal, () => host.read(pin));
    if (!permitted(pin, authorize) || signal?.aborted) return denied();
    if (
      typeof record !== 'string' ||
      record.length > MAX_RECORD ||
      sha256Hex(record) !== pin.sha256
    )
      return gap();
    const proof = projectRecord(JSON.parse(record));
    if (!proof || stableJson({ ...proof.identity, sha256: pin.sha256 }) !== stableJson(pin))
      return gap();
    return proof.steps.get(step === 'answer' ? proof.root : step) ?? denied();
  } catch {
    return signal?.aborted ? denied() : gap();
  }
}
