import { expect, it } from 'vitest';
import { InMemoryStore } from '../../memory/store/InMemoryStore.js';
import { mockEmbedder } from '../../memory/embedding/mockEmbedder.js';
import { buildIndexChart } from '../indexCorpus.js';
import type { IndexReport } from '../types.js';

it('records two bounded windows before filing the report', async () => {
  const chart = buildIndexChart({
    source: { text: 'first second third', uri: 'rules.txt' },
    store: new InMemoryStore(),
    embedder: mockEmbedder(),
    batchSize: 1,
    maxConcurrentBatches: 2,
    splitter: {
      name: 'fixture',
      split: ({ text }) =>
        Array.from(text.matchAll(/\w+/g), ({ 0: word, index }) => ({
          text: word,
          charStart: index!,
          charEnd: index! + word.length,
        })),
    },
  });

  const run = await chart.run({});
  const reopened = JSON.parse(JSON.stringify(run.commitLog)) as {
    stageId: string;
    overwrite?: { report?: IndexReport; embeddedCount?: number };
  }[];

  expect(
    reopened
      .filter(({ stageId }) => stageId === 'tally-window')
      .map(({ overwrite }) => overwrite?.embeddedCount),
  ).toEqual([2, 3]);
  expect(reopened.filter(({ stageId }) => stageId === 'more-batches')).toHaveLength(1);
  expect(reopened.filter(({ stageId }) => stageId === 'batches-done')).toHaveLength(1);
  const report = reopened.at(-1);
  expect(report?.stageId).toBe('report');
  expect(report?.overwrite?.report).toMatchObject({ chunks: 3, embedded: 3, skipped: 0 });
});
