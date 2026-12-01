import { flowChart, type FlowChart } from 'footprintjs';
import { STAGE_IDS } from '../../../../lib/conventions.js';
import type { ResultsLayerState } from '../../results/subflow.js';
import type { ResultsMountDeps } from '../resultsMountContract.js';
import { declareResults } from './declareResults.js';
import { recordResults } from './recordResults.js';
import { resolveResults } from './resolveResults.js';
import { resultLayerFor } from './stageBoundary.js';
import { verifyResults } from './verifyResults.js';

/**
 * The `sf-results` subflow: Declare → Verify → Record → Resolve, four thin
 * stages over the pure steps of `results/subflow.ts`.
 */
export function buildResultsSubflow(deps: ResultsMountDeps): FlowChart {
  const layerOf = resultLayerFor(deps);
  return flowChart<ResultsLayerState>(
    'DeclareResults',
    declareResults(layerOf),
    STAGE_IDS.DECLARE_RESULTS,
    {
      description:
        'Which calls of the batch just run declared a period, or come from a tool that declares one',
    },
  )
    .addFunction(
      'VerifyResults',
      verifyResults as never,
      STAGE_IDS.VERIFY_RESULTS,
      'The verdict on each period: covered, partly held, not held, unknown — or undeclared',
    )
    .addFunction(
      'RecordResults',
      recordResults(layerOf) as never,
      STAGE_IDS.RECORD_RESULTS,
      'One period row per judged call, on the one ledger',
    )
    .addFunction(
      'ResolveResults',
      resolveResults as never,
      STAGE_IDS.RESOLVE_RESULTS,
      'Flag — a result that already ran is never asked about, filled or refused',
    )
    .build();
}
