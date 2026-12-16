import type { CombinedRecorder } from 'footprintjs';
import type { RunnerCoreValues } from '../../core/RunnerBase.js';
import type { RunnerInvocation } from '../../core/runnerExecution.js';
import { sequenceAssessment } from './sequence.js';

export interface GroupValues extends RunnerCoreValues {
  groupAssessment?: ReturnType<typeof sequenceAssessment>;
}

/** Record only the direct composition's own execution. A restore cannot
 * reconstruct the previous leg's private assessment recorder. */
export function prepareGroup<T>(
  invocation: RunnerInvocation<GroupValues>,
  enabled: true | undefined,
  kind: 'Sequence' | 'Loop' | 'Conditional' | 'Parallel',
  ids: () => readonly string[],
  restored: boolean,
  setup: (extra: readonly CombinedRecorder[]) => T,
): T {
  if (enabled !== true) return setup([]);
  const assessment = sequenceAssessment(
    ids(),
    restored,
    {
      runId: () => invocation.context().runId,
      authored: (event) =>
        invocation.value.redaction?.turnMetaAt(event.name, event.runtimeStageId)?.mountedTurn ===
        true,
      snapshot: () => invocation.view.snapshot({ redact: true }),
    },
    kind,
  );
  invocation.value.groupAssessment = assessment;
  const prepared = setup([assessment.recorder]);
  invocation.value.redaction?.trackMountedTurns();
  return prepared;
}

export function groupExit(values: GroupValues, expected?: number) {
  const groupAssessment = values.groupAssessment?.summarize(expected);
  return groupAssessment === undefined ? {} : { groupAssessment };
}
