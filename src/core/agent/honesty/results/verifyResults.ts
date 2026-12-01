import type { TypedScope } from 'footprintjs';
import type { ResultsLayerState } from '../../results/subflow.js';
import { loadResultsStages } from './stageBoundary.js';

export async function verifyResults(scope: TypedScope<ResultsLayerState>): Promise<void> {
  return (await loadResultsStages()).verifyResultsStage(scope);
}
