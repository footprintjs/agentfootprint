import { anthropicModelFamily } from '../anthropicModels.js';
import { bedrockModelArn } from '../bedrockModelArn.js';
import { bedrockCacheFacts } from '../bedrockModels.js';

/**
 * The Converse ToolResultBlock status is documented for Amazon Nova and
 * Claude 3 and 4. Only recognizable Bedrock model routes qualify.
 * https://docs.aws.amazon.com/bedrock/latest/APIReference/API_runtime_ToolResultBlock.html
 */
export function supportsBedrockToolResultStatus(model: string): boolean {
  const arn = bedrockModelArn(model);
  if (arn?.kind === 'application-inference-profile') return false;

  const id = arn?.id ?? model;
  if (/^(?:[a-z]+\.)?anthropic\./.test(id)) {
    const family = anthropicModelFamily(id);
    return family !== undefined && /^claude-(?:3-|[a-z]+-4(?:-|$))/.test(family);
  }

  // The listed Nova text model IDs and their exact system profiles already
  // have verified identities in the Bedrock model table.
  if (id === 'amazon.nova-premier-v1:0' || id === 'us.amazon.nova-premier-v1:0') return true;
  return (
    /^(?:[a-z]+\.)?amazon\.nova-(?:micro|lite|pro|2-lite)-/.test(id) &&
    bedrockCacheFacts(id) !== undefined
  );
}
