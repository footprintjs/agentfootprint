import type { TypedScope } from 'footprintjs';
import type { ResultsLayerState } from '../../results/subflow.js';
import { loadResultsStages, type ResultLayerFor } from './stageBoundary.js';

export function declareResults(
  layerOf: ResultLayerFor,
): (scope: TypedScope<ResultsLayerState>) => Promise<void> {
  return async (scope) => (await loadResultsStages()).declareResultsStage(scope, layerOf(scope));
}
