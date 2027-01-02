import type { RunnerOutcomePayload } from '../../../events/types.js';
import { ownData } from '../../../lib/boundedJson.js';
import { chartDigest } from '../../../lib/chartDigest.js';
import { isPlaceholder } from '../../../redaction/marker.js';
import { text, type OuterEvidence } from './evidence.js';
import { readModel, withheld } from './outcome.js';

/** Read an ordinary Agent entirely from its original, unchanged evidence. */
export async function readAgentTurn(
  evidence: OuterEvidence,
): Promise<RunnerOutcomePayload | undefined> {
  const { agent, version, structure, underPolicy } = evidence;
  if (!agent) return undefined;
  const { owner, configuration, start, end } = agent;
  const finish = ownData(end);
  const status = finish.refused !== undefined ? 'failed' : 'completed';
  if (underPolicy && [configuration, start].some(isPlaceholder)) return withheld(status);
  const { agentId, llm } = ownData(configuration);
  const { userPrompt, turnIndex } = ownData(start);
  const { finalContent, stoppedEarly } = finish;
  if (underPolicy && [agentId, llm, userPrompt, finalContent].some(isPlaceholder))
    return withheld(status);
  if (
    !text(agentId) ||
    owner !== `Agent:${agentId}` ||
    !Number.isSafeInteger(turnIndex) ||
    turnIndex !== finish.turnIndex ||
    typeof userPrompt !== 'string'
  )
    return undefined;
  const model = readModel(llm);
  if (underPolicy && [model.provider, model.model].some(isPlaceholder)) return withheld(status);
  // An unwrapped limit interrupt can retain a fragment. A refused turn may
  // keep its rejected draft for diagnosis. Neither is a delivered answer.
  const cutShort = stoppedEarly !== undefined && ownData(stoppedEarly).wrappedUp !== true;
  const answer =
    status === 'completed' && !cutShort && text(finalContent) ? finalContent : undefined;
  const digest = structure == null ? undefined : await chartDigest(structure);
  return {
    schemaVersion: 1,
    status,
    question: userPrompt,
    ...(answer !== undefined && { answer }),
    chart: { id: agentId, ...(version && { version }), ...(digest && { digest }) },
    models: [model],
  };
}
