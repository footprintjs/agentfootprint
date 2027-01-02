import { flowChart, type FlowChart, type StructureRecorder, type TypedScope } from 'footprintjs';
import { parentRunIn, withParentRun } from '../../core/memberRun.js';
import { composedInput } from '../../core/messageFrom.js';
import { typedEmit } from '../../recorders/core/typedEmit.js';
import {
  childError,
  childOutcome,
  failedChildren,
  landVerdict,
  readRefusalMarks,
  recallSignIns,
} from '../childOutcome.js';
import { rememberBranchFailure, wrapBranchOutputMapper } from './mapper.js';
import { mergeWithLLM, truncate } from './merge.js';
import type {
  BranchEntry,
  BranchErrorRecord,
  BranchOutcome,
  MergeStrategy,
  ParallelState,
  ParallelInput,
} from './types.js';

export const MERGE_STAGE_ID = 'merge';

export interface ParallelChartContext {
  readonly branches: readonly BranchEntry[];
  readonly merge: MergeStrategy;
  readonly id: string;
  readonly name: string;
  readonly structureRecorders?: readonly StructureRecorder[];
  readonly requiredIds: ReadonlySet<string>;
  readonly failFastEngaged: boolean;
  readonly enterComposition: (scope: TypedScope<ParallelState>, args: ParallelInput) => void;
  readonly errorsFor: (scope: unknown) => Map<string, BranchErrorRecord>;
  readonly groupExit?: (
    scope: unknown,
  ) => ReturnType<typeof import('../groupAssessment/install.js').groupExit>;
  readonly runStartFor: (scope: unknown) => number;
}

export function buildParallelChart(context: ParallelChartContext): FlowChart {
  const branches = context.branches;
  const merge = context.merge;
  const compositionId = context.id;
  const compositionName = context.name;

  const seed = (scope: TypedScope<ParallelState>) => {
    const args = scope.$getArgs<ParallelInput>();
    context.enterComposition(scope, args);
    scope.userMessage = args.message;
    scope.branchResults = {};
    typedEmit(scope, 'agentfootprint.composition.enter', {
      kind: 'Parallel',
      id: compositionId,
      name: compositionName,
      childCount: branches.length,
    });
    typedEmit(scope, 'agentfootprint.composition.fork_start', {
      parentId: compositionId,
      branches: branches.map((b) => ({ id: b.id, name: b.name })),
    });
  };

  // Root description prefix `Parallel:` is the taxonomy marker — see
  // FlowchartRecorder.mapTopologyToSteps for the consumer side.
  // The 4th arg threads the consumer's `structureRecorders` (when set)
  // into footprintjs's builder so every node in this chart is observed
  // by them at construction time.
  let builder = flowChart<ParallelState>('Initialize', seed, 'seed', {
    ...(context.structureRecorders !== undefined && {
      structureRecorders: [...context.structureRecorders],
    }),
    description: `Parallel: ${branches.length}-way fanout`,
  });

  // Fork children — each branch is mounted as a proper subflow via
  // footprintjs's native fork mode. Multiple `addSubFlowChart` calls
  // on the same builder cursor produce a fork node (`type: 'fork'`);
  // `ChildrenExecutor` runs them concurrently via `Promise.allSettled`.
  //
  // The branch's OWN chart (its `getSpec()`) is mounted directly — no
  // wrapper. This preserves the parent's `runtimeStageId` address
  // space across branch internals: every LLM call, tool execution,
  // and commit inside a branch appears in the parent executor's
  // commitLog with a globally-unique id. Recorder events flow
  // naturally — no `scope.$emit` forwarding needed.
  //
  // Error handling: a failing branch's `outputMapper` does NOT fire
  // (footprintjs convention: `subflowError` skips output mapping).
  // The branch id is absent from `branchResults`. The merge stage
  // detects this via `branches.map(b => b.id) \ keys(branchResults)`
  // and either throws (strict mode) or synthesizes `BranchOutcome`
  // entries for the tolerant `outcomes-fn` merge.
  //
  // The wrapper records mapper failures even on engines that omit
  // the corresponding event.
  for (const branch of branches) {
    builder = builder.addSubFlowChart(branch.id, branch.runner.getSpec(), branch.name, {
      inputMapper: (parent) => {
        // The caller's own message — composed only when this composition was
        // handed a composed one (`core/messageFrom.ts`).
        const input = { message: (parent.userMessage as string) ?? '' };
        const mapped =
          parent.messageFrom === 'composed' ? composedInput(branch.runner, input) : input;
        // Every branch runs for this run (`core/memberRun.ts`).
        return withParentRun(mapped, parentRunIn(parent), branch.runner);
      },
      // The child reads its own outcome (`childOutcome.ts`). A branch that
      // ended on a verdict is a FAILED branch: its error is remembered and no
      // answer is landed, so the branch is absent and the merge reports it.
      // Only a fork that stops at the first failure needs the throw. Elsewhere
      // it would also fire an engine error on FootPrintJS 16 and later, and an
      // outer composition would keep that bare reason: without this Parallel's
      // name, or even when this merge forgave it.
      outputMapper: wrapBranchOutputMapper(
        branch.id,
        (binding) => context.errorsFor(binding),
        (sfOutput, branchErrors) => {
          const outcome = childOutcome(branch.runner, sfOutput);
          if ('verdict' in outcome) {
            const refusal = childError(outcome.verdict);
            if (context.failFastEngaged) throw refusal;
            rememberBranchFailure(branchErrors, branch.id, refusal, true);
            return landVerdict(branch.id, outcome.verdict);
          }
          return {
            branchResults: {
              [branch.id]: typeof outcome.answer === 'string' ? outcome.answer : '',
            },
          };
        },
      ),
    });
  }

  // The merge reads this actual runtime's error map, including mounted use.
  const requiredIds = context.requiredIds;
  const mergeStage = async (scope: TypedScope<ParallelState>): Promise<string> => {
    const branchErrors = context.errorsFor(scope);
    const results = (scope.branchResults as Record<string, string>) ?? {};

    // Detect failures by absence: any expected branch id missing
    // from `branchResults` is a branch whose `outputMapper` didn't
    // fire — i.e., one whose subflow errored. The specific error
    // message comes from the recorder-captured `branchErrors` map.
    //
    // The recorder and mapper share the first error for each branch.
    const failedIds = branches.map((b) => b.id).filter((id) => !Object.hasOwn(results, id));
    recallSignIns(scope, failedIds, branchErrors, (errors, id, error) =>
      rememberBranchFailure(errors, id, error, true),
    );
    const isTolerant = merge.kind === 'outcomes-fn';
    const failedRequired = failedIds.filter((id) => requiredIds.has(id));
    if (failedIds.length > 0 && (!isTolerant || failedRequired.length > 0)) {
      typedEmit(scope, 'agentfootprint.composition.exit', {
        ...context.groupExit?.(scope),
        kind: 'Parallel',
        id: compositionId,
        name: compositionName,
        status: 'err',
        durationMs: Date.now() - context.runStartFor(scope),
      });
      // A REQUIRED branch failed under a tolerant merge: required
      // overrides tolerance — reject the run, naming the branch(es).
      // (Strict merges below already reject on ANY failure, required
      // or not, with the pre-existing aggregate message.)
      if (isTolerant) {
        const details = failedRequired
          .map((id) => `  ${id}: ${branchErrors.get(id)?.message ?? 'unknown error'}`)
          .join('\n');
        throw failedChildren(
          scope,
          `Parallel '${compositionId}': ${failedRequired.length} required branch(es) failed:\n${details}`,
          failedRequired,
          branchErrors,
        );
      }
      const details = failedIds
        .map((id) => `  ${id}: ${branchErrors.get(id)?.message ?? 'unknown error'}`)
        .join('\n');
      throw failedChildren(
        scope,
        `Parallel '${compositionId}': ${failedIds.length} branch(es) failed:\n${details}\n` +
          `(use .mergeOutcomesWithFn() for tolerant-mode partial-failure handling)`,
        failedIds,
        branchErrors,
      );
    }

    // This merge goes on without them. The engine recorded a branch that threw,
    // but not one that was refused, nor one from before a resume: say so here,
    // or the finished run would read as if nothing had failed. Only the KIND of
    // error is written: its text can hold what the app hides in the record.
    const unrecorded = failedIds.filter((id) => {
      const known = branchErrors.get(id);
      return known === undefined || known.refused === true;
    });
    if (unrecorded.length > 0) {
      scope.$error(
        'failedBranches',
        unrecorded.map((id) => {
          const raw = branchErrors.get(id)?.raw;
          return `${id}: ${raw instanceof Error ? raw.name : 'unknown error'}`;
        }),
      );
    }

    // Run the merge strategy. Wrap in try/catch so that a merge-stage
    // failure (e.g., merge LLM throws) still produces a
    // `composition.exit` event with `status: 'err'` — without this the
    // event stream would have a `composition.enter` without a matching
    // `composition.exit`, breaking dashboards that pair the two.
    let merged: string;
    try {
      if (merge.kind === 'fn') {
        merged = merge.fn(results);
      } else if (merge.kind === 'llm') {
        merged = await mergeWithLLM(scope, merge.opts, results);
      } else {
        // Tolerant-mode: synthesize BranchOutcome map for the consumer.
        if (failedIds.length > 0) readRefusalMarks(scope);
        const outcomes: Record<string, BranchOutcome> = {};
        for (const b of branches) {
          if (Object.hasOwn(results, b.id)) {
            outcomes[b.id] = { ok: true, value: results[b.id]! };
          } else {
            outcomes[b.id] = {
              ok: false,
              error: branchErrors.get(b.id)?.message ?? 'unknown error',
            };
          }
        }
        merged = merge.fn(outcomes);
      }
    } catch (err) {
      typedEmit(scope, 'agentfootprint.composition.exit', {
        ...context.groupExit?.(scope),
        kind: 'Parallel',
        id: compositionId,
        name: compositionName,
        status: 'err',
        durationMs: Date.now() - context.runStartFor(scope),
      });
      throw err;
    }
    const succeededCount = Object.keys(results).length;
    typedEmit(scope, 'agentfootprint.composition.merge_end', {
      parentId: compositionId,
      // Emit the merge.kind verbatim so consumers can distinguish
      // tolerant (`outcomes-fn`) from strict (`fn` / `llm`).
      strategy: merge.kind,
      resultSummary: truncate(merged, 80),
      // Number of branches that actually contributed a result to the
      // merge. Equals `totalBranchCount` on full success; smaller in
      // tolerant-mode runs where some branches failed.
      mergedBranchCount: succeededCount,
      totalBranchCount: branches.length,
    });
    typedEmit(scope, 'agentfootprint.composition.exit', {
      ...context.groupExit?.(scope),
      kind: 'Parallel',
      id: compositionId,
      name: compositionName,
      status: 'ok',
      durationMs: Date.now() - context.runStartFor(scope),
    });
    return merged;
  };

  builder = builder.addFunction('Merge', mergeStage, MERGE_STAGE_ID, 'Parallel merge');

  const chart = builder.build();

  // Required-branch fail-fast: when EVERY branch is required, engage
  // footprintjs's fork-level `failFast` (`Promise.all` — first branch
  // error rejects the whole run, aborting before the Merge join).
  //
  // The fan-out node here is the SEED node — stacked `addSubFlowChart`
  // calls fork from the builder cursor, which is the chart root.
  // footprintjs only exposes a `failFast` option on its selector/list
  // builders, so for a plain stacked-subflow fork we stamp the public
  // `StageNode.failFast` field on the built chart's root directly
  // (the exact field `ChildrenExecutor.executeNodeChildren` reads).
  //
  // Deliberately NOT engaged for a MIXED required/optional set:
  // fork-level failFast is all-or-nothing, so an OPTIONAL sibling's
  // throw would also abort the run. Mixed sets are enforced at the
  // Merge join instead (see `mergeStage`).
  if (context.failFastEngaged) {
    chart.root.failFast = true;
  }

  return chart;
}
