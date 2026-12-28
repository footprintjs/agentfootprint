import type { HostScriptOutcome } from '../../../../../lib/scriptRecord.js';
import type { DeclaredDispatch } from 'footprintjs/declared-attempts';
import type { PendingDatasetLimits } from '../../../honesty/libraryResultLimits.js';
import type { LLMMessage } from '../../../../../provider-contract/types.js';
import type {
  ReadToolResultEnvelope,
  ToolResultStatus,
} from '../../../../../semantics/toolEffects.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';
import type { CodeRunFacts } from '../../../../codeRunnerTool.js';
import type { NegativeDispatch } from '../../../negativeClaims/capture.js';
import type { NativeResultFinalizer } from '../../../resultRowsets/finalization.js';
import type { InnerCallHalt, ListingCapture } from '../../../innerCallOuter.js';
import type { ToolFailureDeclaration } from '../../../../../semantics/toolFailure.js';

/** Invocation-local phase cells; never checkpoint state or a run registry. */

/** A declaration measured at the native return, before result admission. */
export interface MeasuredToolFailure extends ToolFailureDeclaration {
  readonly dispatch?: DeclaredDispatch;
  readonly startedAt: number;
  readonly durationMs: number;
}

/** A tool return admitted by the invocation and kept off the provider wire. */
export type ExecutedToolResultEnvelope = ReadToolResultEnvelope & {
  readonly outputCounts?: LLMMessage['toolOutputCounts'];
  readonly declaredFailure?: MeasuredToolFailure;
};

export interface CallResultCell {
  result: unknown;
  error: boolean | undefined;
  toolEnvelope: ExecutedToolResultEnvelope | undefined;
  toolStatus: ToolResultStatus | undefined;
  /** The status word of a result that is an envelope but for an unknown
   *  status (`semantics/toolEffects.ts` · `unknownStatusOf`), cleaned —
   *  read only by the procedure step, which tells it. */
  unknownStatus: string | undefined;
}

export interface CallArguments {
  callArgs: ToolArgs;
  chainedArgs: ToolArgs;
}

export interface CallExecution extends PendingDatasetLimits, ListingCapture {
  resultFinalizer?: NativeResultFinalizer;
  denied: boolean;
  /**
   * The call waited for something of the app's (a before-tool rule, an argument source, stored data, a credential)
   * after the permission checker last answered. The permission can be taken back meanwhile, so the checker is asked
   * again right before the tool starts. `toolPermission.ts` clears it whenever it asks.
   */
  waitedSincePermission?: boolean;
  /** Independent of call admission. The tool already ran when a result rule denied it. */
  deniedByHook?: true;
  executed: boolean;
  toolResultExecution?: LLMMessage['toolResultExecution'];
  toolFailureCategory?: LLMMessage['toolFailureCategory'];
  submittedProgram: unknown;
  executeThrew: boolean;
  ranCode: CodeRunFacts | undefined;
  hostReport?: HostScriptOutcome;
  withheldOverCeiling: boolean;
  negativeDispatch: NegativeDispatch | undefined;
  ceilingRefused: boolean;
  haltContext:
    | {
        reason: string;
        tellLLM: string;
        checkerId?: string;
        /** Present when an INNER call drew the halt (`innerCallOuter.ts`): the call it names. */
        call?: InnerCallHalt['call'];
      }
    | undefined;
}

export interface CallArgumentGate {
  argsRejected: boolean;
}

export interface CallConsentGate {
  checkInRefused: boolean;
}

export interface CallSkillRoute {
  skillRejected: boolean;
  skillHop: boolean;
}

export interface CallDelivery {
  resultStr: string;
  modelResultCapped: boolean;
  toolResultDisposition?: LLMMessage['toolResultDisposition'];
  toolSkillBody?: LLMMessage['toolSkillBody'];
}
