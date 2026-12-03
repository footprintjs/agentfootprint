import type { TypedScope } from 'footprintjs';
import type { SourceCorpus } from '../../arguments/checks.js';
import type { BatchCall } from '../../arguments/resolve.js';
import type { ArgumentRow } from '../../arguments/rows.js';
import type { InputsLayerDeps, InputsLayerState, SourceInputs } from '../../arguments/subflow.js';
import { emitRow, type FindingsScope } from '../../findings/ledger.js';
import { willDispatch } from '../../stages/routeDispatch/willDispatch.js';
import type { InputsMountDeps } from '../inputsMountContract.js';

type StageModule = typeof import('../../arguments/subflow.js');
type CorpusModule = typeof import('../sourceCorpus.js');

let corpusModule: Promise<CorpusModule> | undefined;

/** The corpus builder, loaded once per process on first use (the optional-family law). */
function loadCorpus(): Promise<CorpusModule> {
  corpusModule ??= import('../sourceCorpus.js');
  return corpusModule;
}

let stageModule: Promise<StageModule> | undefined;

/** The four stage bodies, loaded once per process on first use. */
export function loadStages(): Promise<StageModule> {
  stageModule ??= import('../../arguments/subflow.js');
  return stageModule;
}

/** The ledger's emit half, one event per row, from inside the subflow. */
function emitRows(scope: TypedScope<InputsLayerState>, rows: readonly ArgumentRow[]): void {
  for (const row of rows) emitRow(scope as unknown as FindingsScope, row);
}

export function inputLayerFor(deps: InputsMountDeps, sources: InputsMountDeps['sources']) {
  return (scope: object): InputsLayerDeps | Promise<InputsLayerDeps> => {
    const toolOf = deps.toolOfFor(scope);
    const base: InputsLayerDeps = {
      toolOf,
      willDispatch,
      emitRows,
      ...(deps.declarationCorrection !== undefined && {
        declarationCorrection: deps.declarationCorrection,
      }),
      ...(deps.time !== undefined && { time: deps.time }),
      ...(deps.toolsOffAfterRevision === true && { toolsOffAfterRevision: true as const }),
    };
    // Declared sources: the reader of each call's `from` and the corpora the checks
    // read live in `sourceCorpus.ts`, loaded on the first armed batch — so neither
    // is on a plain agent's graph.
    if (sources === undefined) return base;
    return loadCorpus().then((corpus) => ({
      ...base,
      sources: {
        ...(sources.argumentViews === true && { argumentViews: true as const }),
        declaredOf: (calls: readonly BatchCall[]) =>
          corpus.declaredSourcesOf(
            calls,
            toolOf,
            sources.basisRows === true || deps.declarationCorrection !== undefined
              ? {
                  ...(sources.basisRows === true && { basisRows: true }),
                  ...(deps.declarationCorrection !== undefined && { declarationCorrection: true }),
                }
              : undefined,
          ),
        corpusOf: async (
          inputs: SourceInputs,
          calls: readonly BatchCall[],
          turn: number,
        ): Promise<SourceCorpus> =>
          corpus.sourceCorpusOf(inputs, calls, turn, {
            toolOf,
            ...(sources.externalGrounds !== undefined && {
              externalGrounds: sources.externalGrounds,
            }),
          }),
      },
    }));
  };
}

export type InputLayerFor = ReturnType<typeof inputLayerFor>;
