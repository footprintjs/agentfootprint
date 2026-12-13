**Fold** — what may be claimed about WHY a run went wrong: ranked suspects
derived from the trace's causal DAG, with the claim tier spelled out on every
type.

## What it reads / what it writes
- Reads a recorded run: the commit log, the slice, and (for the causal tier) the
  consumer's own runner.
- Writes nothing into a run. Note the one thing the role name hides:
  `rerun.ts` and `ablation.ts` RE-EXECUTE the consumer's runner to produce a
  counterfactual, so one arm of this fold drives a new walk.

## The one law here
The claim tier travels with the number. Embedding scores are proxies; only
ablation verdicts are causal; slice completeness is bounded by what tracking
recorded, and says so.
Every value read off the log goes through footprintjs's basis twins
(`commitValueAtWithBasis` / `findLastWriterWithBasis`): a `ContextSource`,
`ProximateToolSource` or suspect's `valueBasis` names why its answer is not
exact (e.g. `['nested-rows']` for a value a subflow seed wrote only partly),
and every printed reason is footprintjs's own sentence, `HONESTY_CODES[code]` —
this folder keeps no copy.

## Files
- `localize.ts`, `bisect.ts`, `rankSuspects` callers — the ranked suspect set.
- `ablation.ts`, `rerun.ts`, `restoration.ts` — the counterfactual arms.
- `missingContext.ts` — context that was available and never reached the model.
- `trajectory.ts`, `loop-recall.ts`, `walk-to-root.ts` — per-loop framing.
- `variable-recall.ts`, `sliceToBacktrackTrace.ts`, `toBacktrackTrace.ts`,
  `variableToBacktrackTrace.ts` — serializations for a viewer.
- `cost.ts`, `llmEdgeWeigher.ts`, `types.ts`, `index.ts`.
- [Removal studies](./study/README.md) — reuse repetitions and score categorical outcomes.
- `arms/` — substitution counterfactuals, kept separate on purpose.

## Budget a study before starting it

```ts
import { compareStrategyArms, planAblationRuns } from 'agentfootprint/observe';
import { mockEmbedder } from 'agentfootprint/memory';

const arms = [{ id: 'current' }, { id: 'alternate', facets: { model: 'other' } }];
const plan = planAblationRuns({ kind: 'arms', arms, samples: 3 });
const result = await compareStrategyArms({
  arms, samples: 3, embedder: mockEmbedder(), runner: async () => 'same answer',
  maxRuns: 6,
  beforeRun: async ({ runsUsed }) => runsUsed < 6,
});
console.log(plan, result.runsUsed); // exact, 6 scheduled and 6 executed
```

Use `AblationStudy` to preview a fixed `arms`, `removal` or `probe` study, or an
adaptive `bisect`, `walk` or `localize` search. The `AblationRunPlan` includes
baselines. Localization includes possible pairs across the reported items and
a separate restoration budget when supplied units are missing. Its default
removal bound is 48 runs. Set `pairSearchTop: 0` on the rerun to disable pairs.
Counts must be positive safe integers. An ordinary probe rounds one sample up
to two. The separate `study.compare` API rejects an explicit count below two.

Supply `AblationRunBudget` fields on the operation itself. A fixed study that
cannot fit refuses up front. An adaptive search may finish below its bound.
A zero `maxRuns` admits no runner. The optional `beforeRun` receives a
`PendingAblationRun` with its target, zero-based `rep` and prior fresh
`runsUsed`. Only true permits entry. Refusal, abort or running out of slots
throws `AblationRunStopped` with the reason and count, without a partial
verdict. Bisection's separate probe limit retains its inconclusive result.

A probe reused inside a search consumes no new invocation. When you pass
`study.runner` to a probe, the probe counts calls to that wrapper, including
hits. The study's own `beforeRun` and `counts().executions` cover cache misses
and explicitly fresh runs only. A runner can make zero or several
provider attempts, including retries. Count those at the adapter and cap
paid requests there. Embedding and scoring are outside this runner budget.
Pass the abort signal to in-flight work yourself.

Keep arms, suspects, removal specs and restoration units as plain data. The
study captures the runner, schedule and expected declarations before the first
callback. Changing your input array or raising a sample count after start
cannot expand the schedule. With any of `maxRuns`, `beforeRun` or `signal`,
the hook and runner share the same frozen target. Without those settings,
strategy runners keep the original arm object for identity-based lookup.
Changing that object can only produce a contradiction or stop collection. A raw `collectArmRuns` call accepts budget
options as a fourth argument. Its `collection` plan allows one observation
because collecting answers alone makes no verdict.

### Repetitions and provider seeds


The library passes `{ rep: 0, seed: 0 }`, then `{ rep: 1, seed: 1 }`, and so
on for each arm or probe. `seed` remains an alias for the repetition index.
Use `rep ?? seed` if old code also calls your runner directly with just
`seed`. A scripted runner can select `replies[rep ?? seed]`. With a provider
that has no seed setting, issue a fresh request and treat each repetition
as a separate sample. Equal indices across arms do not pair random draws.
Record any actual provider seed and evidence of its use separately. Even
zero observed spread cannot establish deterministic model behavior.
