import { expect, it, vi } from 'vitest';
import { analyzeToolCatalog, formatToolCatalogReport } from '../../src/tool-lint';
import { mockEmbedder } from '../../src/memory/embedding/mockEmbedder';
import { embeddingCache } from '../../src/influence-core';

const tools = Array.from({ length: 25 }, (_, index) => ({
  name: 'lookup_record_' + index,
  description:
    'Look up the current account record when the caller provides a valid account number.',
}));

it('ranks all 300 mock pairs without treating a numerical similarity as a calibrated failure', async () => {
  const report = await analyzeToolCatalog(tools, { embedder: mockEmbedder() });
  expect(report.structural.filter((row) => row.severity === 'error')).toEqual([]);
  expect(report.similarity).toMatchObject({
    calibration: 'mock',
    gate: 'advisory',
    analyzed: true,
  });
  expect(report.similarity.ranked).toHaveLength(300);
  expect(report.similarity.ranked[0].similarity).toBeGreaterThan(0.85);
  expect(report.ok).toBe(true);
  expect(formatToolCatalogReport(report)).toContain('mock');
  expect(formatToolCatalogReport(report)).toContain('advisory');
});

it('retains the original gate for external models even without an ID', async () => {
  const anonymous = { dimensions: 2, embed: async () => [1, 0] };
  const named = { ...anonymous, id: 'sentence-model' };
  for (const embedder of [anonymous, named, embeddingCache(anonymous), embeddingCache(named)]) {
    const pair = tools.slice(0, 2);
    const report = await analyzeToolCatalog(pair, { embedder });
    expect(report.similarity).toMatchObject({
      calibration: 'unknown',
      gate: 'threshold',
      thresholds: { confusabilityThreshold: 0.85, watchBand: 0.05 },
    });
    expect(report.similarity.confusable).toHaveLength(1);
    expect(report.ok).toBe(false);
    const explicit = await analyzeToolCatalog(pair, { embedder, confusabilityThreshold: 0.9 });
    expect(explicit.similarity.gate).toBe('threshold');
    expect(explicit.ok).toBe(false);
  }
});

it('recognizes a declared mock through library caches without changing store identity', async () => {
  const embedder = embeddingCache(embeddingCache(mockEmbedder()));
  expect(embedder).not.toHaveProperty('id');
  const pair = tools.slice(0, 2);
  const report = await analyzeToolCatalog(pair, { embedder });
  expect(report.similarity).toMatchObject({ calibration: 'mock', gate: 'advisory' });
  expect(report.ok).toBe(true);
  const explicit = await analyzeToolCatalog(pair, { embedder, confusabilityThreshold: 0.9 });
  expect(explicit.ok).toBe(false);
});

it('labels explicit mock thresholds and retains structural error and strict gates', async () => {
  const embedder = mockEmbedder();
  const pair = tools.slice(0, 2);
  const gated = await analyzeToolCatalog(pair, { embedder, confusabilityThreshold: 0.95 });
  expect(gated.similarity).toMatchObject({ gate: 'threshold', calibration: 'mock' });
  expect(gated.ok).toBe(false);
  expect(gated.similarity.confusable).toHaveLength(1);
  const duplicate = await analyzeToolCatalog([...pair, pair[0]], { embedder });
  expect(duplicate.ok).toBe(false);
  expect(duplicate.structural.some((f) => f.rule === 'duplicate-name')).toBe(true);
  const short = [pair[0], { name: 'shorty', description: 'Too short for now.' }];
  expect((await analyzeToolCatalog(short, { embedder })).ok).toBe(true);
  expect((await analyzeToolCatalog(short, { embedder, failOn: 'warn' })).ok).toBe(false);
  expect((await analyzeToolCatalog(pair)).similarity).toMatchObject({
    calibration: 'none',
    gate: 'off',
    analyzed: false,
  });
});

it('does not serialize a nonfinite threshold as null', async () => {
  await expect(
    analyzeToolCatalog(tools, { embedder: mockEmbedder(), confusabilityThreshold: Infinity }),
  ).rejects.toThrow('finite');
});

it('keeps the declared source when cache and lint load in separate module graphs', async () => {
  vi.resetModules();
  const other = await import('../../src/influence-core');
  const lint = await import('../../src/tool-lint');
  expect(other.embeddingCache).not.toBe(embeddingCache);
  expect(lint.analyzeToolCatalog).not.toBe(analyzeToolCatalog);
  const pair = tools.slice(0, 2);
  for (const [wrap, analyze] of [
    [other.embeddingCache, analyzeToolCatalog],
    [embeddingCache, lint.analyzeToolCatalog],
  ] as const) {
    const cached = wrap(mockEmbedder());
    expect(cached).not.toHaveProperty('id');
    expect(Object.getOwnPropertySymbols({ ...cached })).toHaveLength(0);
    const report = await analyze(pair, { embedder: cached });
    expect(report.similarity).toMatchObject({ calibration: 'mock', gate: 'advisory' });
    expect(report.ok).toBe(true);
    const explicit = await analyze(pair, { embedder: cached, confusabilityThreshold: 0.85 });
    expect(explicit.similarity.ranked).toEqual(report.similarity.ranked);
    expect(explicit.ok).toBe(false);
    const constant = { dimensions: 2, embed: async () => [1, 0] };
    for (const provider of [constant, { ...constant, id: 'sentence-model' }]) {
      const external = await analyze(pair, { embedder: wrap(provider) });
      expect(external.similarity).toMatchObject({ calibration: 'unknown', gate: 'threshold' });
      expect(external.ok).toBe(false);
    }
  }
});

it('reads the declared ID only for lint, without changing ordinary cache construction', async () => {
  const id = vi.fn(() => 'mock');
  const inner = Object.defineProperty(mockEmbedder(), 'id', { get: id });
  const embedder = embeddingCache(inner);
  await embedder.embed({ text: 'ordinary' });
  expect(id).not.toHaveBeenCalled();
  expect((await analyzeToolCatalog(tools.slice(0, 2), { embedder })).ok).toBe(true);
  expect(id).toHaveBeenCalledTimes(1);
});
