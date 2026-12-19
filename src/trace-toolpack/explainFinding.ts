import { bindProofPin, readFindingProof } from '../answer-validation/discovery/replay/read.js';
import type {
  FindingProofHost,
  FindingProofResult,
} from '../answer-validation/discovery/replay/types.js';
import { ownData } from '../lib/boundedJson.js';
import { defineTool, type Tool } from '../tools/tools.js';

/**
 * Give an agent a read-only view of one saved finding. Bind the pin and the current
 * caller's authorization in the host. The model can select only a step in this result.
 */
export function explainFindingTool(
  host: FindingProofHost,
): Tool<{ step: string }, FindingProofResult> {
  const bound: FindingProofHost = {
    pin: bindProofPin(host.pin),
    authorize: host.authorize.bind(host),
    read: host.read.bind(host),
  };
  return defineTool<{ step: string }, FindingProofResult>({
    name: 'explain_finding',
    effects: 'read',
    description:
      'Explain one saved finding. Start at answer, then follow a returned parent step. ' +
      'These are recorded observations. Missing proof cannot establish absence. No searches run.',
    inputSchema: {
      type: 'object',
      properties: { step: { type: 'string', minLength: 1, maxLength: 128 } },
      required: ['step'],
      additionalProperties: false,
    },
    execute(args, execution) {
      try {
        const { step } = ownData(args, ['step']);
        if (typeof step === 'string') return readFindingProof(bound, step, execution?.signal);
      } catch {
        // Model input outside the schema never reaches the storage adapter.
      }
      return { status: 'unavailable' };
    },
  });
}
