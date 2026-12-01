import type { TypedScope } from 'footprintjs';
import type { ResultsLayerState } from '../../results/subflow.js';
import { loadResultsStages, type ResultLayerFor } from './stageBoundary.js';

export function recordResults(
  layerOf: ResultLayerFor,
): (scope: TypedScope<ResultsLayerState>) => Promise<void> {
  return async (scope) => (await loadResultsStages()).recordResultsStage(scope, layerOf(scope));
}
