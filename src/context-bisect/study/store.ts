import { interventionKey } from '../intervention.js';
import type { AblationSpec, RunCost } from '../types.js';
import type { TextStudyOptions, OutcomeStudyOptions } from './types.js';

/** Stored privately. In outcome mode only a validated category is reachable. */
export type StudyObservation = { readonly value: string; readonly cost?: RunCost };

function binding({
  scenario,
  authorization,
  request,
  adapter,
  model,
  settings,
  generation,
}: ReturnType<TextStudyOptions['scope']>) {
  const parts = [scenario, authorization, request, adapter, model, settings, generation];
  if (parts.some((id) => typeof id !== 'string' || !id.trim()))
    throw new TypeError('Incomplete study scope.');
  return JSON.stringify(parts);
}

export function openStore({ scope, beforeRun }: TextStudyOptions | OutcomeStudyOptions) {
  if (beforeRun !== undefined && typeof beforeRun !== 'function')
    throw new TypeError('Invalid study admission callback.');
  const initial = binding(scope());
  const cache = new Map<string, Promise<StudyObservation>>();
  // Queue only admission. Two distinct concurrent misses must not both see the last free slot.
  let admission = Promise.resolve();
  let logicalRequests = 0,
    executions = 0,
    cacheHits = 0,
    generation = 0;
  function clear() {
    generation++;
    admission = Promise.resolve();
    cache.clear();
  }
  function begin(fresh: boolean) {
    const started = generation;
    const check = () => {
      if (binding(scope()) !== initial || started !== generation)
        throw new Error('Study scope changed or cleared.');
    };
    check();
    async function read(
      specs: readonly AblationSpec[],
      rep: number,
      invoke: () => Promise<StudyObservation>,
    ): Promise<StudyObservation> {
      if (!Number.isSafeInteger(rep) || rep < 0) throw new RangeError('Invalid repetition.');
      check();
      logicalRequests++;
      const key = JSON.stringify([rep, specs.map(interventionKey)]);
      const hit = fresh ? undefined : cache.get(key);
      if (hit) {
        cacheHits++;
        const result = await hit;
        check();
        return result;
      }
      // Install the pending observation before invoking even the first host callback.
      const pending = Promise.resolve().then(async () => {
        check();
        if (beforeRun) {
          const previous = admission;
          let release!: () => void;
          admission = new Promise<void>((resolve) => {
            release = resolve;
          });
          await previous;
          try {
            check();
            if ((await beforeRun({ kind: 'ablation', specs, rep, runsUsed: executions })) !== true)
              throw new Error('Study execution refused.');
            check();
          } finally {
            release();
          }
        }
        executions++;
        const result = await invoke();
        check();
        return result;
      });
      if (!fresh) cache.set(key, pending);
      try {
        const result = await pending;
        check();
        return result;
      } catch (error) {
        if (cache.get(key) === pending) cache.delete(key);
        throw error;
      }
    }
    return { read, check };
  }
  return { begin, clear, counts: () => ({ logicalRequests, executions, cacheHits }) };
}
