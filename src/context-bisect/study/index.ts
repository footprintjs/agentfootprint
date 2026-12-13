import { resolveSamples } from '../ablation.js';
import type { AblationSpec } from '../types.js';
import { comparisons, score } from './score.js';
import { snapshotRemovals } from './snapshot.js';
import { openStore, type StudyObservation } from './store.js';
import type {
  OutcomeStudyOptions,
  RemovalStudy,
  TextRemovalStudy,
  TextStudyOptions,
} from './types.js';

export type {
  OutcomeStudyOptions,
  RemovalStudy,
  StudyComparison,
  StudyCounts,
  StudyScope,
  StudyScore,
  TextRemovalStudy,
  TextStudyOptions,
} from './types.js';

type Options = TextStudyOptions | OutcomeStudyOptions;

function collector(
  options:
    | Pick<TextStudyOptions, 'mode' | 'runner'>
    | Pick<OutcomeStudyOptions, 'mode' | 'runner' | 'codes'>,
) {
  if (typeof options.runner !== 'function') throw new TypeError('Missing study runner.');
  if (options.mode === 'outcome') {
    const { runner } = options;
    if (!Array.isArray(options.codes)) throw new TypeError('Missing code list.');
    const codes = new Set(options.codes);
    if (!codes.size || [...codes].some((code) => typeof code !== 'string' || !code.trim()))
      throw new TypeError('Declare the permitted outcome codes.');
    const validate = (code: string) => {
      if (!codes.has(code)) throw new Error('Undeclared outcome.');
    };
    const invoke = async (
      specs: readonly AblationSpec[],
      rep: number,
    ): Promise<StudyObservation> => {
      const { outcome } = await runner(specs, { seed: rep, rep });
      validate(outcome);
      return { value: outcome };
    };
    return { invoke, validate };
  }
  const { runner } = options;
  const invoke = async (specs: readonly AblationSpec[], rep: number): Promise<StudyObservation> => {
    const run = { seed: rep, rep };
    const raw = await runner(specs, run);
    const value = typeof raw === 'string' ? raw : raw.output;
    if (typeof value !== 'string') throw new TypeError('Missing answer.');
    const cost = typeof raw === 'string' ? undefined : raw.cost;
    if (cost === undefined) return { value };
    const { loops, tokens } = cost;
    return {
      value,
      cost: Object.freeze({
        ...(loops !== undefined && { loops }),
        ...(tokens !== undefined && { tokens }),
      }),
    };
  };
  return {
    invoke,
    validate: (value: string) => {
      if (typeof value !== 'string') throw new TypeError('Missing reference.');
    },
  };
}

/** One study per captured scenario. Call clear() to retire cached repetitions. */
export function createAblationStudy(options: TextStudyOptions): TextRemovalStudy;
export function createAblationStudy(options: OutcomeStudyOptions): RemovalStudy;
export function createAblationStudy(options: Options): RemovalStudy {
  const { mode } = options;
  if (mode !== 'text' && mode !== 'outcome') throw new TypeError('Select text or outcome mode.');
  try {
    const { invoke, validate } = collector(
      mode === 'outcome'
        ? { mode, runner: options.runner, codes: options.codes }
        : { mode, runner: options.runner },
    );
    const { begin, counts, clear } = openStore(options);
    const compare: RemovalStudy['compare'] = async (input) => {
      try {
        const { reference, samples: requested, answerChanged, fresh } = input;
        // A fixed configuration diagnostic is safe in both modes. Never round up an explicit request.
        if (requested !== undefined && (!Number.isSafeInteger(requested) || requested < 2)) {
          return Promise.reject(
            new RangeError('study.compare requires a safe integer of at least 2 samples per side.'),
          );
        }
        validate(reference);
        const decisions = comparisons(answerChanged);
        const specs = snapshotRemovals(input.specs);
        if (!specs.length) throw new TypeError('Choose at least one removal.');
        // Free-form override notes are not categorical identifiers.
        if (mode === 'outcome' && specs.some((s) => s.kind === 'arg'))
          throw new TypeError('Use tracked removals in outcome mode.');
        const samples = resolveSamples(requested);
        const { read, check } = begin(fresh === true);
        const collect = async (target: readonly AblationSpec[]) => {
          const values: string[] = [];
          for (let rep = 0; rep < samples; rep++) {
            const observation = await read(target, rep, () => invoke(target, rep));
            values.push(observation.value);
          }
          return values;
        };
        const control = await collect(Object.freeze([]));
        const removal = await collect(specs);
        const results = await score(decisions, reference, control, removal, check);
        check();
        return results;
      } catch (error) {
        // Never include raw runner, comparator or host errors, even as a cause.
        if (mode === 'outcome') throw new Error('Outcome comparison unavailable.');
        throw error;
      }
    };
    if (mode === 'outcome') return { compare, counts, clear };
    const study: TextRemovalStudy = {
      compare,
      counts,
      clear,
      async runner(input, { rep, seed }) {
        const repetition = rep ?? seed;
        const specs = snapshotRemovals(input);
        const { read, check } = begin(false);
        const { value, cost } = await read(specs, repetition, () => invoke(specs, repetition));
        check();
        return cost === undefined ? value : { output: value, cost };
      },
    };
    return study;
  } catch (error) {
    if (mode === 'outcome') throw new Error('Outcome study configuration unavailable.');
    throw error;
  }
}
