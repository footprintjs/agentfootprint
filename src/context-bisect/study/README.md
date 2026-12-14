**Fold** — score several decisions over the same controlled removals. Collection
invokes your runner and holds its observations in memory for the study's lifetime.

## Score outcomes without retaining answers

```ts
import { createAblationStudy } from 'agentfootprint/observe';

const study = createAblationStudy({
  mode: 'outcome',
  codes: ['read.a', 'read.b', 'write'],
  scope: () => ({
    scenario: 'example', authorization: 'reader-1', request: 'capture-1',
    adapter: 'offline', model: 'script', settings: 'defaults', generation: 'first',
  }),
  runner: async (specs, { rep }) => ({
    outcome: specs.length ? 'write' : rep === 1 ? 'read.b' : 'read.a',
  }),
});

const rows = await study.compare({
  specs: [{ kind: 'memory', excludeMemoryIds: ['one'] }],
  reference: 'read.a',
  samples: 3,
  answerChanged: {
    action: (a, b) => a.split('.')[0] !== b.split('.')[0],
    identity: (a, b) => a !== b,
  },
});
console.log(rows, study.counts());
study.clear();
```

`study.compare` takes at least two samples per side and defaults to three.
A cold comparison runs the unchanged control and the removal once per repetition.
For example, `samples: 2` needs four executions and `samples: 1` rejects before
any cache lookup, admission or runner call. This applies to both study modes.
The existing `runAblationProbe` still rounds one sample up to two.

Six executions supply both decisions. The action stays stable in the control and
changes in all three removal trials. Identity changes once in the control, so that
verdict is inconclusive. Each comparator needs zero control changes and a strict
majority of changed removals to confirm. A minority or tie is inconclusive.
With stable controls, zero changes gives `not-confirmed`. Pass
`answerChanged: 'exact'` for strict inequality alone.

In this mode the runner may also return `output`. The study reads only
`outcome`, validates it against the declared codes and keeps no answer or reference
in the cache. There is no text embedding or similarity band. Results contain
comparator names, counts, stability and verdicts. Errors use fixed messages.
Keep codes, labels, target IDs and scope revisions non-sensitive. Free-form
`arg` overrides are unavailable in outcome mode. Your adapter owns its own
logging, access checks and correct application of the requested removals.

## Reuse a control across existing APIs

Select `mode: 'text'` with an ordinary `AblationRunner` to opt into in-memory
answer retention. Pass the returned `study.runner` to `runAblationProbe`,
`rerunWithoutSources` or `bisectCulprits`. Those APIs retain their usual text,
similarity and reporting behavior. This study covers removal specs. Substitution
arms have their own application and manifest checks.

Bind one study to one runner. Supply the current, non-recycled revisions of
the authorization, scenario, exact request, adapter, model, settings and sample
generation. Open a new study if any change. The library checks these revisions
but cannot detect an undisclosed change in a runner closure. Reuse respects
the order and boundaries of specs and their identifiers. A repetition number
identifies a slot within this study and makes no promise about provider randomness.

`counts()` reports lifetime logical requests, runner entries (including failures)
and hits (including coalesced requests). A runner may perform multiple provider
attempts. To admit only fresh work, supply a study `beforeRun` that returns true
to proceed. Admission decisions run in order. Keep this callback independent
of the same study. A refusal or runner failure stops the comparison without
caching that repetition. A retry can reuse earlier successes. An ordinary
probe's own sample count still includes logical reads.

Use `fresh: true` on `compare` to take independent samples without changing
the cached set. `clear()` drops the cache and invalidates pending comparisons.
It cannot cancel a provider request that has already started. The cache is local
to the instance and has no automatic eviction. Clear it after a bounded study.
