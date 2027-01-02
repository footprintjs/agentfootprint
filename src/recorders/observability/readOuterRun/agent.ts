import type { RunnerOutcomePayload } from '../../../events/types.js';
import { ownData } from '../../../lib/boundedJson.js';
import { chartDigest, DIGEST_OF } from '../../../lib/chartDigest.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { text, type OuterEvidence } from './evidence.js';
import { withheldOutcome } from '../../../redaction/withheldOutcome.js';
import { readModel } from './outcome.js';

/** Read an ordinary Agent entirely from its original, unchanged evidence. */
export async function readAgentTurn(
  evidence: OuterEvidence,
): Promise<RunnerOutcomePayload | undefined> {
  const { agent, version, structure, underPolicy } = evidence;
  if (!agent) return undefined;
  const { owner, configuration, start, end } = agent;
  const finish = ownData(end);
  const durationMs =
    typeof finish.durationMs === 'number' &&
    Number.isFinite(finish.durationMs) &&
    finish.durationMs >= 0
      ? finish.durationMs
      : undefined;
  const status = finish.refused !== undefined ? 'failed' : 'completed';
  if (underPolicy && [configuration, start].some(isPlaceholder))
    return withheldOutcome(status, durationMs);
  const { agentId, llm } = ownData(configuration);
  const { userPrompt, turnIndex } = ownData(start);
  const { finalContent, stoppedEarly } = finish;
  if (underPolicy && [agentId, llm, userPrompt, finalContent].some(isPlaceholder))
    return withheldOutcome(status, durationMs);
  if (
    !text(agentId) ||
    owner !== `Agent:${agentId}` ||
    !Number.isSafeInteger(turnIndex) ||
    turnIndex !== finish.turnIndex ||
    typeof userPrompt !== 'string'
  )
    return undefined;
  const model = readModel(llm, true);
  if (underPolicy && [model.provider, model.model].some(isPlaceholder))
    return withheldOutcome(status, durationMs);
  // An unwrapped limit interrupt can retain a fragment. A refused turn may
  // keep its rejected draft for diagnosis. Neither is a delivered answer.
  const cutShort = stoppedEarly !== undefined && ownData(stoppedEarly).wrappedUp !== true;
  const answer =
    status === 'completed' && !cutShort && text(finalContent) ? finalContent : undefined;
  const digest = structure == null ? undefined : await chartDigest(structure);
  return {
    schemaVersion: 1,
    status,
    ...(durationMs !== undefined && { durationMs }),
    question: userPrompt,
    ...(status === 'completed' && answer === undefined && { noAnswer: 'not-text' as const }),
    ...(answer !== undefined && { answer }),
    chart: {
      id: agentId,
      ...(version && { version }),
      ...(digest && { digest, digestOf: DIGEST_OF }),
    },
    models: [model],
  };
}
