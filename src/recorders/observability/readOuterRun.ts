import type { RunnerOutcomePayload } from '../../events/types.js';
import type { Recording } from './recordRun.js';
import type { RecordingEnvelope } from './recordingEnvelope.js';
import { readAgentTurn } from './readOuterRun/agent.js';
import { readOutcome } from './readOuterRun/outcome.js';
import { outerEvidence } from './readOuterRun/evidence.js';

/**
 * Read the one outer result of a saved run. Accepts a recording or its
 * envelope after a JSON round trip. The answer is the text delivered by the
 * outer runner. Nested replies and model drafts never substitute for it.
 *
 * An ordinary Agent retains its original recording format. Its display name
 * may be unknown and its producer version is available only in an envelope.
 * The digest describes the chart's structure. Change the declared version
 * when the behavior of a step changes without changing the structure.
 *
 * Returns `undefined` for ambiguous or insufficient evidence. Only judge a
 * completed result with both a visible question and a visible text answer.
 * An envelope can establish whether events were dropped. A bare recording
 * cannot establish completeness independently of its caller.
 *
 * @example
 * ```ts
 * const result = await readOuterRun(recorder.toRecording());
 * if (result?.status === 'completed' && !result.redacted && result.answer !== undefined) {
 *   console.log(result.chart.id, result.answer);
 * }
 * ```
 */
export async function readOuterRun(
  source: Recording | RecordingEnvelope,
): Promise<RunnerOutcomePayload | undefined> {
  try {
    const evidence = outerEvidence(source);
    if (!evidence) return undefined;
    if (evidence.outcome) return readOutcome(evidence);
    return await readAgentTurn(evidence);
  } catch {
    // A saved file may hold malformed JSON data or an unsupported chart.
    // Never recover a result from a different event after a failed read.
    return undefined;
  }
}
