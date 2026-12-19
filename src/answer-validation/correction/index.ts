import { copyJson, ownData } from '../../lib/boundedJson.js';
import { decide, withheld } from './actionDecision.js';
import type { ActionClaimAssessment, ActionClaimInput, ActionCorrectionPolicy } from './types.js';

export type { ActionClaimAssessment, ActionClaimInput, ActionCorrectionPolicy } from './types.js';

function snapshot(input: ActionClaimInput): ActionClaimInput {
  return copyJson(input, 1024 * 1024, true, 8) as ActionClaimInput;
}

/**
 * Compare an earlier action claim on live or reopened history. Supply fresh
 * authorization every time. This never calls a tool, model or host callback.
 * A proposal to display a correction does not certify that it reached anyone.
 */
export function assessActionClaim(
  input: ActionClaimInput,
  authorized: boolean,
): ActionClaimAssessment {
  if (authorized !== true) return withheld;
  try {
    return decide(snapshot(input)).assessment;
  } catch {
    return withheld;
  }
}

/**
 * Ask the host for at most one admission to a proved, displayed model error.
 * The host owns the correction budget across retries. Omitting the attempt
 * selects a framework correction. Use assessActionClaim for replay.
 */
export async function correctActionClaim(
  input: ActionClaimInput,
  policy: ActionCorrectionPolicy,
): Promise<ActionClaimAssessment> {
  try {
    if (policy.authorized() !== true) return withheld;
    const saved = snapshot(input);
    const { assessment, opportunity } = decide(saved);
    if (!opportunity || !policy.attempt) return assessment;
    let text: string | undefined;
    try {
      const response = await policy.attempt(Object.freeze(opportunity));
      if (response !== undefined) {
        const reply = ownData(response, ['author', 'text']);
        if (reply.author === 'model' && typeof reply.text === 'string') text = reply.text;
      }
    } catch {
      // No retry, and no exception text in a correction.
    }
    if (policy.authorized() !== true || JSON.stringify(saved) !== JSON.stringify(snapshot(input)))
      return withheld;
    const { runId, messageId } = saved.prior;
    return decide({
      ...saved,
      model: {
        runId,
        messageId,
        author: 'model',
        feedback: true,
        ...(text !== undefined && { text }),
      },
    }).assessment;
  } catch {
    return withheld;
  }
}

export { bindActionClaim } from './binding.js';
export { assessActionAcknowledgment } from './acknowledgment.js';
export type {
  ActionAcknowledgment,
  ActionAcknowledgmentInput,
  ActionClaimBinding,
  ActionAcknowledgmentField,
  ActionCorrectionResponse,
} from './acknowledgmentTypes.js';
