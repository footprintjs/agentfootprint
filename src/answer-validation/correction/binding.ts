import { copyJson } from '../../lib/boundedJson.js';
import { isPlaceholder } from '../../redaction/marker.js';
import { validClaim, validPrior, identifier, count } from './evidence.js';
import type { ActionClaimInput } from './types.js';
import type {
  ActionAcknowledgmentInput,
  ActionClaimBinding,
  ActionCorrectionResponse,
} from './acknowledgmentTypes.js';

type Options = Partial<
  Pick<ActionClaimBinding, 'singleClaim' | 'templateSupplied' | 'requireDeclaration'>
>;

function pin(
  { prior, claim, challenged }: ActionClaimInput,
  claimId: string,
  responseId: string,
  feedback: boolean,
  { singleClaim = false, templateSupplied = false, requireDeclaration = false }: Options,
): ActionClaimBinding | undefined {
  if (
    !validPrior(prior) ||
    prior.author !== 'model' ||
    prior.delivery !== 'displayed' ||
    !claim ||
    !validClaim(claim, prior) ||
    !identifier(claimId) ||
    !identifier(responseId) ||
    [challenged, feedback, singleClaim, templateSupplied, requireDeclaration].some(
      (v) => typeof v !== 'boolean',
    )
  )
    return;
  const { runId, messageId, tool, displayName, calls, timeouts } = claim;
  return Object.freeze({
    runId,
    messageId,
    tool,
    displayName,
    calls,
    ...(timeouts === undefined ? {} : { timeouts }),
    claimId,
    responseId,
    challenged,
    feedback,
    singleClaim,
    templateSupplied,
    requireDeclaration,
  });
}

/**
 * Pin the displayed assertion before obtaining a response. Use authenticated
 * host history and fresh IDs. Store the result with that history, privately.
 */
export function bindActionClaim(
  history: ActionClaimInput,
  claimId: string,
  responseId: string,
  feedback: boolean,
  options: Options = {},
): ActionClaimBinding | undefined {
  try {
    return pin(
      copyJson(history, 1024 * 1024, true, 8) as ActionClaimInput,
      claimId,
      responseId,
      feedback,
      copyJson(options, 128, true, 1) as Options,
    );
  } catch {
    return;
  }
}

function exact(value: object, names: readonly string[]): boolean {
  return (
    !!value &&
    !Array.isArray(value) &&
    Object.keys(value).length === names.length &&
    names.every((k) => Object.hasOwn(value, k))
  );
}

export function bound({ history, binding, receipt }: ActionAcknowledgmentInput): boolean {
  if (!history || !binding || !receipt) return false;
  const { claimId, responseId, runId, messageId, feedback } = binding;
  const expected = pin(history, claimId, responseId, feedback, binding);
  if (
    !expected ||
    !exact(binding, Object.keys(expected)) ||
    (Object.keys(expected) as (keyof ActionClaimBinding)[]).some((k) => binding[k] !== expected[k])
  )
    return false;
  const original = history.model;
  return (
    receipt.author === 'model' &&
    receipt.claimId === claimId &&
    receipt.responseId === responseId &&
    receipt.runId === runId &&
    receipt.messageId === messageId &&
    receipt.feedback === feedback &&
    (original === undefined ||
      (exact(original, ['author', 'feedback', 'runId', 'messageId', 'text']) &&
        original.author === 'model' &&
        original.feedback === feedback &&
        original.runId === runId &&
        original.messageId === messageId &&
        original.text === receipt.response?.answer))
  );
}

const optionalCount = (value: number | null) => value === null || count(value);

/** No fallback to English on a malformed declaration. */
export function validResponse(response: ActionCorrectionResponse): boolean {
  if (
    !response ||
    typeof response.answer !== 'string' ||
    !response.answer.trim() ||
    response.answer.length > 8192 ||
    isPlaceholder(response.answer)
  )
    return false;
  const { correction } = response;
  if (correction === undefined) return exact(response, ['answer']);
  if (
    !exact(response, ['answer', 'correction']) ||
    !exact(correction, ['claimId', 'action', 'correctedFacts']) ||
    !identifier(correction.claimId) ||
    !['retract', 'stand_by', 'unsure'].includes(correction.action) ||
    !exact(correction.correctedFacts, ['calls', 'timeouts'])
  )
    return false;
  const { calls, timeouts } = correction.correctedFacts;
  return (
    optionalCount(calls) &&
    optionalCount(timeouts) &&
    (timeouts === null || (calls !== null && timeouts <= calls))
  );
}

export function parserChange({ response, parsed }: ActionAcknowledgmentInput['receipt']) {
  if (parsed === undefined) return 'unreported';
  const a = response.correction;
  const b = parsed?.correction;
  return validResponse(parsed) &&
    parsed.answer === response.answer &&
    a?.claimId === b?.claimId &&
    a?.action === b?.action &&
    a?.correctedFacts.calls === b?.correctedFacts.calls &&
    a?.correctedFacts.timeouts === b?.correctedFacts.timeouts
    ? 'unchanged'
    : 'changed';
}
