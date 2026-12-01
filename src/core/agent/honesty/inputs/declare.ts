import type { TypedScope } from 'footprintjs';
import type { InputsLayerState } from '../../arguments/subflow.js';
import { loadStages, type InputLayerFor } from './stageBoundary.js';

export function declareStage(
  layerOf: InputLayerFor,
): (scope: TypedScope<InputsLayerState>) => Promise<void> {
  return async (scope) => (await loadStages()).declareArgumentsStage(scope, await layerOf(scope));
}
