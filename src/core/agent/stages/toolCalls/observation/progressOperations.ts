import { isDevMode } from 'footprintjs';
import { callOccurrenceField } from '../../../../../lib/callOccurrence.js';
import { typedEmit } from '../../../../../recorders/core/typedEmit.js';
import type { ToolProgressOperations } from '../contracts/operations/progress.js';

interface ToolProgressOperationsLinks {
  readonly progressWarned: Set<string>;
}

/** Compose the existing progress callbacks once for this handler. */
export function buildToolProgressOperations(
  links: ToolProgressOperationsLinks,
): ToolProgressOperations {
  const toolProgress: ToolProgressOperations['toolProgress'] = (scope, call, serve) => ({
    progress: (payload: unknown): void => {
      try {
        const report = {
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          iteration: call.iteration,
          ...callOccurrenceField(call.callOccurrenceKey),
          payload,
        };
        const served = serve === undefined ? report : serve(report);
        if (served !== undefined) typedEmit(scope, 'agentfootprint.stream.tool_progress', served);
      } catch (err) {
        if (isDevMode() && !links.progressWarned.has(call.toolName)) {
          links.progressWarned.add(call.toolName);
          // eslint-disable-next-line no-console
          console.warn(
            `[agentfootprint] tool '${call.toolName}': ctx.progress could not file a report ` +
              `(${err instanceof Error ? err.message : String(err)}). The call itself is ` +
              'unaffected — progress is telemetry, and a dropped report never fails a tool.',
          );
        }
      }
    },
  });

  return { toolProgress };
}
