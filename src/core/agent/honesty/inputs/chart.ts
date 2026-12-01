import { flowChart, type FlowChart } from 'footprintjs';
import { STAGE_IDS } from '../../../../lib/conventions.js';
import type { InputsLayerState } from '../../arguments/subflow.js';
import type { InputsMountDeps } from '../inputsMountContract.js';
import { declareStage } from './declare.js';
import { recordStage } from './record.js';
import { resolveStage } from './resolve.js';
import { inputLayerFor } from './stageBoundary.js';
import { verifyStage } from './verify.js';

/**
 * The `sf-inputs` subflow: Declare → Verify → Record → Resolve, four thin
 * stages over the pure steps of `arguments/resolve.ts`.
 */
export function buildInputsSubflow(deps: InputsMountDeps): FlowChart {
  const sources = deps.sources;
  const layerOf = inputLayerFor(deps, sources);
  return flowChart<InputsLayerState>(
    'DeclareArguments',
    declareStage(layerOf),
    STAGE_IDS.DECLARE_ARGUMENTS,
    {
      description:
        'Which calls of a dispatching batch carry argument rules, and which values are missing',
    },
  )
    .addFunction(
      'VerifyArguments',
      verifyStage(layerOf) as never,
      STAGE_IDS.VERIFY_ARGUMENTS,
      sources === undefined
        ? 'Where each ruled value came from: the declared default, or the model'
        : 'Where each value came from: the source the model declared, checked — or the declared default',
    )
    .addFunction(
      'RecordArguments',
      recordStage(layerOf) as never,
      STAGE_IDS.RECORD_ARGUMENTS,
      'One argument row per ruled argument per call, in the tool’s own argument view',
    )
    .addFunction(
      'ResolveArguments',
      resolveStage(layerOf) as never,
      STAGE_IDS.RESOLVE_ARGUMENTS,
      'The values the library fills, and the calls it refuses, for ToolCalls to apply',
    )
    .build();
}
