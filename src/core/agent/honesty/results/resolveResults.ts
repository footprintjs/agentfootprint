import { loadResultsStages } from './stageBoundary.js';

export async function resolveResults(): Promise<void> {
  return (await loadResultsStages()).resolveResultsStage();
}
