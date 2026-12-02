import { flowChart } from 'footprintjs';
import { resolveChunkCeiling } from '../../memory/embedding/inputCeiling.js';
import { assertServesVectors } from '../../memory/store/capability.js';
import { DEFAULT_CORPUS_IDENTITY } from '../retriever/defineRAG.js';
import { byHeading } from '../splitters/byHeading.js';
import type { Chunk } from '../types.js';
import type { IndexCorpusConfig } from '../indexCorpus.js';
import { embedBatchChart } from './embedBatch.js';
import { loadStage } from './load.js';
import { planStage } from './plan.js';
import { removeStage } from './remove.js';
import { reportStage } from './report.js';
import { splitStage } from './split.js';
import type { IndexState } from './state.js';
import { moreBatches } from './moreBatches.js';
import { takeWindow } from './takeWindow.js';
import { tallyWindow } from './tallyWindow.js';

export function compile(config: IndexCorpusConfig) {
  // Before the chart exists, before a byte is embedded: a store that has
  // declared it cannot serve vectors back would make this whole run a
  // successful report about an unreachable corpus. Refused at BUILD, so
  // `buildIndexChart` refuses it too rather than handing back a chart that
  // is guaranteed to lie.
  assertServesVectors(config.store, 'indexCorpus');
  const corpus = config.corpus ?? DEFAULT_CORPUS_IDENTITY;
  const splitter = config.splitter ?? byHeading();
  const embedderId = config.embedderId ?? config.embedder.id ?? 'default-embedder';
  const batchSize = Math.max(1, Math.floor(config.batchSize ?? 64));
  const maxBatches = Math.max(1, Math.floor(config.maxConcurrentBatches ?? 4));
  const attempts = Math.max(1, Math.floor(config.attempts ?? 3));
  // The ceiling comes from the embedder unless the caller stated one. The
  // number lives where the knowledge is: an indexer's own default is a guess
  // about a backend it has never met, and the safe guess (the smallest cliff
  // any embedder might have) cuts every larger embedder short.
  const ceiling = resolveChunkCeiling(config.maxChunkChars, config.embedder);
  const maxChunkChars = ceiling.chars;
  const removeMissing = config.removeMissing ?? true;
  const startedAt = Date.now();
  const fingerprint = `${embedderId}@${config.embedder.dimensions}`;

  return (
    flowChart<IndexState>('Discover + load', loadStage(config), 'discover-load', {
      description: 'Walk the source and read every document a loader claims',
    })
      .addFunction(
        'Split',
        splitStage(splitter, maxChunkChars),
        'split',
        `Cut every document with '${splitter.name}'`,
      )

      // ── The plan. A decider, because "skip" is a decision with evidence. ──
      .addDeciderFunction(
        'Plan',
        planStage(config, corpus, fingerprint, batchSize, removeMissing) as never,
        'plan',
        'Decide what to embed, what to skip, and what to remove',
      )
      .addFunctionBranch(
        'nothing-to-do',
        'NothingToDo',
        noop as never,
        'No work — index is current',
      )
      .addFunctionBranch('incremental', 'Incremental', noop as never, 'Embed only what changed')
      .addFunctionBranch('full-index', 'FullIndex', noop as never, 'Embed everything discovered')
      // Back to the trunk: the branch above is the RECORD of which plan was
      // taken, and the work after it is the same whichever one fired — an
      // empty `toEmbed` fans out over nothing, which costs nothing and still
      // files a report.
      .end()

      // ── Embed, one WINDOW of batches at a time. ──────────────────────────
      // `maxBranches` is a hard ceiling, and footprintjs does not queue the
      // extra items — it TRUNCATES them. Fanning out over every batch at once
      // would therefore embed only the first `maxConcurrentBatches` of them
      // and report success: an index silently containing a fraction of the
      // corpus, which is the worst thing this release could ship.
      //
      // So the fan-out runs over a WINDOW that can never exceed the ceiling,
      // and the loop after it comes back for the next one. Bounded
      // parallelism, unbounded total work, nothing dropped.
      .addFunction(
        'Take window',
        takeWindow(maxBatches),
        'take-window',
        `Take up to ${maxBatches} batches for this pass`,
      )
      .addParallelForEach<readonly Chunk[]>(
        'Embed batches',
        'embed',
        {
          items: (scope) => scope.window ?? [],
          branch: (batch, index) =>
            embedBatchChart(config, corpus, embedderId, attempts, batch, index) as never,
          maxBranches: maxBatches,
          into: 'batchResults',
          // A failed batch must fail the RUN. Best-effort (the default) leaves a
          // half-indexed corpus that keeps answering and quietly cannot see the
          // documents that did not land — which reads as "the model does not know
          // that" rather than as a failure, and is the single most expensive way
          // for this to go wrong.
          failFast: true,
        },
        'Embed and store each batch in the current window.',
      )

      .addFunction(
        'Tally window',
        tallyWindow,
        'tally-window',
        'Add this window to the running total',
      )

      // Continue with the next window once the current window's writes are
      // counted. This is an ordinary loop edge and produces no checkpoint.
      .addDeciderFunction(
        'More batches?',
        moreBatches as never,
        'more-batches-decider',
        'Is there another window of batches to embed?',
      )
      .addFunctionBranch('more-batches', 'MoreBatches', noop as never, 'Another window remains')
      .loopTo('take-window')
      .addFunctionBranch('batches-done', 'BatchesDone', noop as never, 'Every batch is embedded')
      .end()

      .addFunction(
        'Store removals',
        removeStage(config, corpus),
        'store-removals',
        'Delete chunks whose document changed or disappeared',
      )

      .addFunction(
        'Report',
        reportStage(fingerprint, splitter, startedAt, ceiling, embedderId),
        'report',
        'File what this run did — the commit log IS the report',
      )
      .build()
  );
}

const noop = (): void => {
  /* The branch itself is the record; the work is downstream. */
};
