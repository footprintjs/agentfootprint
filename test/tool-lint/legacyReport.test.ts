import { expect, it } from 'vitest';
import { formatToolCatalogReport, type ToolCatalogReport } from '../../src/doors/observe';

// Both report literals have the 21.1.0 shape, without calibration or gate.
const skipped: ToolCatalogReport = {
  ok: true,
  toolCount: 2,
  similarity: {
    analyzed: false,
    confusable: [],
    watch: [],
    ranked: [],
    thresholds: { confusabilityThreshold: 0.85, watchBand: 0.05 },
  },
  structural: [],
  summary: { confusable: 0, watch: 0, errors: 0, warnings: 0 },
};

const scored: ToolCatalogReport = {
  ...skipped,
  ok: false,
  similarity: {
    ...skipped.similarity,
    analyzed: true,
    confusable: [{ kind: 'confusable', a: 'a', b: 'b', similarity: 0.99, hint: 'Explain when.' }],
    ranked: [{ a: 'a', b: 'b', similarity: 0.99 }],
  },
  summary: { ...skipped.summary, confusable: 1 },
};

it('keeps an old scored report and its verdict without inferring calibration', () => {
  const text = formatToolCatalogReport(JSON.parse(JSON.stringify(scored)));
  expect(text).toContain('calibration and gate not recorded');
  expect(text).toContain('1 confusable');
  expect(text).toContain('0.9900  a <> b');
  expect(text).toContain('Explain when.');
  expect(text).toContain('RESULT: FAIL');
  expect(text).not.toMatch(/undefined|advisory/);
});

it('does not invent a reason when an old two-tool report skipped similarity', () => {
  const text = formatToolCatalogReport(JSON.parse(JSON.stringify(skipped)));
  expect(text).toContain('skipped (reason not recorded)');
  expect(text).toContain('RESULT: ok');
  expect(text).not.toMatch(/undefined|fewer than two|no embedder/);
});

it('keeps partial metadata neutral and handles the old CLI null threshold', () => {
  const text = formatToolCatalogReport(
    JSON.parse(
      JSON.stringify({
        ...scored,
        similarity: {
          ...scored.similarity,
          calibration: 'unknown',
          thresholds: { confusabilityThreshold: Infinity, watchBand: 0 },
        },
      }),
    ),
  );
  expect(text).not.toMatch(/undefined|null|advisory|threshold/);
  expect(text).toContain('RESULT: FAIL');
});
