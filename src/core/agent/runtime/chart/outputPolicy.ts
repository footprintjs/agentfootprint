import { canServeProvenWindow } from '../provenWindow.js';
import { hasOutputMiddleware } from '../../middleware/messagePhase.js';
import type { AgentContext } from '../contracts.js';

export function outputPolicy(configuration: AgentContext['configuration']) {
  // STAND settles on the final branch. A live draft (including a tool
  // preamble, retry or refused answer) can never carry that verdict. Use
  // the same single release point as output middleware and typed checks.
  // Explicit answerLayer(false) permits raw streaming only when no other
  // policy can still withhold or revise this answer.
  const holdDraft =
    configuration.answerLayerOption !== undefined ||
    configuration.outputSchemaParser !== undefined ||
    (configuration.evidenceGate !== undefined && configuration.evidenceGate.posture !== 'assist');
  const governsOutput =
    configuration.evidenceGate?.timeClaim !== undefined ||
    hasOutputMiddleware(configuration.messageMiddleware) ||
    canServeProvenWindow(configuration);
  return { holdDraft, governsOutput };
}
