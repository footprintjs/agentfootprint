import type { ToolResourcesOperations } from './resources.js';
import type { PendingDatasetLimits } from '../../../../honesty/libraryResultLimits.js';
import type { TypedScope } from 'footprintjs';
import type { AgentState } from '../../../../types.js';
import type { SkillRoleView } from '../../../../skillContext/toolVisibility.js';
import type { LLMMessage } from '../../../../../../provider-contract/types.js';
import type { ToolExecutionContext } from '../../../../../../tools/tools.js';
import type { ArtifactScope } from '../../../../../../artifacts/types.js';
import type { OuterCallBinding } from '../../../../innerCallOuter.js';
import type { CallOccurrenceKey } from '../../../../../../lib/callOccurrence.js';

/** Explicit callback contract for existing context operations. */
export interface ToolContextOperations {
  readonly toolArtifacts: (
    scope: TypedScope<AgentState>,
    toolName: string,
    toolCallId: string,
    capturePublications?: boolean,
    callOccurrenceKey?: CallOccurrenceKey,
    binding?: OuterCallBinding,
    pending?: PendingDatasetLimits,
    registerPointerCleanup?: import('../../../../../../artifacts/pointers.js').RegisterPointerCleanup,
  ) => Pick<ToolExecutionContext, 'artifacts' | 'hasArtifacts'>;
  readonly toolDispatchCtx: (
    scope: TypedScope<AgentState>,
    session: ReturnType<ToolResourcesOperations['sessionContext']>['context'],
    call: {
      readonly toolName: string;
      readonly toolCallId: string;
      readonly iteration: number;
      readonly trialInitial?: {
        readonly proposal: { readonly callOccurrenceKey?: CallOccurrenceKey };
        readonly tool: import('../../../../../../tools/tools.js').Tool;
      };
      readonly callOccurrenceKey?: CallOccurrenceKey;
      /** The history the outer call's own gates were handed — its inner calls' gates get it too. */
      readonly history: () => LLMMessage[];
      /** The outer call's hold on its inner calls: ended when `execute` settles, and a halt. */
      readonly binding: OuterCallBinding;
    },
    signal?: AbortSignal,
    liveRole?: SkillRoleView,
  ) => ReturnType<ToolResourcesOperations['sessionContext']>['context'] &
    Pick<ToolExecutionContext, 'tools'>;
  readonly runScopeOf: (scope: TypedScope<AgentState>) => ArtifactScope;
}
