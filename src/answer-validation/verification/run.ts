import { copyJson, ownData } from '../../lib/boundedJson.js';
import { scopedEvidence } from '../scopedEvidence.js';
import { candidateAt } from '../paths.js';
import type { AnswerCheck, AnswerValidationContext } from '../types.js';
import { comparesToolEvidence } from './fields/enrollment.js';
import type { Slot } from './plan.js';
import type { Decision, VerificationSetup, Witness } from './types.js';

type Host = Pick<VerificationSetup, 'revision' | 'read' | 'admit' | 'allowed'>;
type Completion = () => AnswerCheck;

// The import can be shared, but the right to hand over a witness belongs to
// one waiting slot. Keep the guard off the input and the host's public API.
const dispatchGuards = new WeakMap<AbortSignal, () => boolean>();
const dispatchRefused = Symbol('dispatch-refused');

export function checkAfterLoad(signal: AbortSignal): void {
  if (dispatchGuards.get(signal)?.() === false) throw dispatchRefused;
}

function decision(value: unknown, reasons: readonly string[]): Decision | undefined {
  const { disposition, reason } = ownData(value, ['disposition', 'reason']);
  if (
    (disposition !== 'checked-pass' &&
      disposition !== 'checked-fail' &&
      disposition !== 'unreachable') ||
    typeof reason !== 'string' ||
    !reasons.includes(reason)
  )
    return;
  return Object.freeze({ disposition, reason });
}

// Keep grant checks live through the last sibling. Never expose a late return
// to the verifier or attach a once-valid response to a retired occurrence.
export async function runSlot(
  slot: Slot,
  host: Host,
  answer: unknown,
  context: AnswerValidationContext,
): Promise<Completion> {
  const { id, verifier, obligation, timeoutMs } = slot;
  const { path } = obligation;
  const refuse =
    (reason: string): Completion =>
    () => ({ id, path, disposition: 'unreachable', reason });
  if (!verifier) return refuse('missing-route');
  const value = candidateAt(answer, path);
  if (value === undefined && !comparesToolEvidence(host.read, obligation.id))
    return refuse('missing-claim');
  const child = new AbortController();
  const deadline = Date.now() + timeoutMs;
  const expired = () => child.signal.aborted || Date.now() >= deadline;
  const abort = () => child.abort();
  if (context.signal.aborted) return refuse('aborted');
  context.signal.addEventListener('abort', abort, { once: true });
  const timer = setTimeout(abort, timeoutMs);
  const interrupted = new Promise<Completion>((resolve) => {
    child.signal.addEventListener(
      'abort',
      () => resolve(refuse(context.signal.aborted ? 'aborted' : 'timeout')),
      { once: true },
    );
  });
  const current = (occurrence?: string) => {
    try {
      return (
        !context.signal.aborted &&
        host.allowed(obligation, occurrence) === true &&
        !context.signal.aborted
      );
    } catch {
      return false;
    }
  };
  let admitted: string | undefined;
  const run = async (): Promise<Completion> => {
    if (!current()) return refuse('access-denied');
    if (expired()) return refuse('timeout');
    const result = await host.read(
      obligation,
      Object.freeze({
        signal: child.signal,
        get toolCalls() {
          return context.toolCalls;
        },
        artifacts: scopedEvidence(context.artifacts, {
          id,
          active: () => !expired() && current() && !expired(),
          retain: () => admitted !== undefined && current(admitted),
        }),
      } satisfies AnswerValidationContext),
    );
    if (expired()) return refuse('timeout');
    if (!current()) return refuse('access-denied');
    if (!result) return refuse('missing-evidence');
    const { occurrence, revision, data } = ownData(result, ['occurrence', 'revision', 'data']);
    if (
      revision !== host.revision ||
      typeof occurrence !== 'string' ||
      occurrence.length > 256 ||
      !occurrence.trim()
    )
      return refuse('stale-evidence');
    if (!current(occurrence)) return refuse('access-denied');
    const evidence: Witness = Object.freeze({
      occurrence,
      revision,
      data: copyJson(data, 128 * 1024, true),
    });
    const input = Object.freeze({ obligation, value, evidence });
    if (expired()) return refuse('timeout');
    if (!current(occurrence)) return refuse('access-denied');
    if (expired()) return refuse('timeout');
    dispatchGuards.set(child.signal, () => !expired() && current(occurrence) && !expired());
    const raw = await verifier.compare(input, child.signal);
    if (expired()) return refuse('timeout');
    if (!current(occurrence)) return refuse('access-denied');
    const proposed = decision(raw, verifier.reasons);
    if (!proposed) return refuse('bad-result');
    if (proposed.disposition !== 'unreachable' && host.admit(input, proposed) !== true)
      return refuse('unbound-result');
    return () => {
      if (!current(occurrence)) return refuse('access-denied')();
      admitted = occurrence;
      return { id, path, ...proposed };
    };
  };
  try {
    const completed = await Promise.race([interrupted, run()]);
    if (context.signal.aborted) return refuse('aborted');
    return expired() ? refuse('timeout') : completed;
  } catch (error) {
    if (error === dispatchRefused) return refuse(expired() ? 'timeout' : 'access-denied');
    return refuse('verification-error');
  } finally {
    dispatchGuards.delete(child.signal);
    clearTimeout(timer);
    context.signal.removeEventListener('abort', abort);
    child.abort();
  }
}
