import { readToolResultStatus, type ToolResultStatus } from '../semantics/toolOutcome.js';

interface PageResult {
  readonly content: unknown;
  readonly status: ToolResultStatus;
}

// Opt in by identity. JSON supplied by a page or a person cannot declare an
// outcome simply by having keys that look like a tool's return value.
const issued = new WeakSet<PageResult>();

/**
 * Supply a trusted page tool's status and content to Agent.resume after
 * pauseHere. Construct this in the resuming process, after validating the
 * page reply, using the same library instance as the agent. A serialized
 * copy is ordinary data. No effects are accepted.
 *
 * @param result The tool’s content and declared status. An empty effects array is optional.
 *
 * @example agent.resume(checkpoint, resumeToolResult({ status: 'failure', content: 'View expired.' }))
 */
export function resumeToolResult(
  result: PageResult & { readonly effects?: readonly [] },
): PageResult {
  const { content, effects } = result;
  const status = readToolResultStatus(result.status);
  if (status === undefined || content === undefined) {
    throw new TypeError('resumeToolResult requires content and a recognized tool result status.');
  }
  if (effects !== undefined && (!Array.isArray(effects) || effects.length !== 0)) {
    throw new TypeError('resumeToolResult cannot authorize tool effects.');
  }
  const answer = Object.freeze({ content, status });
  issued.add(answer);
  return answer;
}

/** Only the plain result door reads this opt-in. */
export function pageResultOf(value: unknown): PageResult | undefined {
  return issued.has(value as PageResult) ? (value as PageResult) : undefined;
}
