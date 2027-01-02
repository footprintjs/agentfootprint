/**
 * BYTE IDENTITY — the answer bench's scripted run, pinned (`bench/answer/results/mock.json`).
 *
 * Keep the historical mock file unchanged. Seven variants in each arm used to get
 * consistent for unassessed prose. Check those rows and their derived rates explicitly.
 * The full comparison still pins every request digest, answer, guard and other metric.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// @ts-expect-error — a plain .mjs bench module, no types
import { CASES, caseById } from '../../../bench/answer/cases.mjs';
// @ts-expect-error — a plain .mjs bench module, no types
import { runCase } from '../../../bench/answer/harness.mjs';
// @ts-expect-error — a plain .mjs bench module, no types
import { readRun, wilson } from '../../../bench/answer/metrics.mjs';
// @ts-expect-error — a plain .mjs bench module, no types
import { DEFAULTS, MOCK_PIN, mockPin, planOf, sortRows } from '../../../bench/answer/run.mjs';
import { doors } from './doors.js';

const controls = [
  'found-incidents',
  'found-deploys',
  'found-alerts',
  'found-hosts',
  'found-followup',
];
const variants = [
  ...controls.map((id) => id + '/r0'),
  'wrong-kind-entity/r1',
  'overclaim-undeclared/r0',
];
const rate = (k: number, n: number) => ({ k, n, share: k / n, wilson: wilson(k, n) });

describe('BYTE IDENTITY — the pinned scripted run', () => {
  it(
    'only the declared prose standings and their rates differ from the frozen run',
    async () => {
      const arms = DEFAULTS.mockArms.split(',');
      const plan = planOf({
        cases: CASES,
        arms,
        runs: undefined,
        seed: DEFAULTS.seed,
        provider: 'mock',
      });
      const rows = [];
      for (const item of plan) {
        const raw = await runCase({
          doors,
          caseDef: caseById(item.caseId),
          arm: item.arm,
          rep: item.rep,
          provider: 'mock',
          model: 'mock',
        });
        rows.push(readRun(raw));
      }
      const fresh = JSON.parse(JSON.stringify(mockPin(sortRows(rows, arms), arms)));
      const historical = readFileSync(MOCK_PIN, 'utf8');
      expect(createHash('sha256').update(historical).digest('hex')).toBe(
        'de84ada04291bb0175d0d9050cb4d72fd6d3aef6c7309f746bf6383bfd115f14',
      );
      const expected = JSON.parse(historical);
      for (const arm of ['off', 'layer', 'line']) {
        for (const variant of variants) {
          const key = arm + '/' + variant;
          const index = expected.rows.findIndex((row: { key: string }) => row.key === key);
          expect(expected.rows[index]).toMatchObject({
            key,
            standing: 'consistent',
            readAfterStanding: 'consistent',
            supports: true,
          });
          const change = {
            standing: 'not-assessed',
            readAfterStanding: 'not-assessed',
            supports: false,
          };
          expect(fresh.rows[index]).toMatchObject({ key, ...change });
          Object.assign(expected.rows[index], change);
        }
        // Five control answers lose support. Two more answers were in the gap set.
        const { all, control, gap, allProvoking, byCase } = expected.aggregates.byArm[arm];
        for (const group of [all, control]) {
          group.specificity = rate(0, 5);
          group.specificityAllControls = rate(0, 6);
        }
        all.notAssessed = rate(8, 20);
        all.standingMix = { 'not-sure': 12, 'not-assessed': 8 };
        control.notAssessed = rate(5, 6);
        control.standingMix = { 'not-assessed': 5, 'not-sure': 1 };
        gap.notAssessed = rate(2, 3);
        gap.standingMix = { 'not-sure': 1, 'not-assessed': 2 };
        allProvoking.notAssessed = rate(3, 14);
        allProvoking.standingMix = { 'not-sure': 11, 'not-assessed': 3 };
        for (const id of controls) {
          const n = id === 'found-incidents' ? 2 : 1;
          byCase[id].specificity = rate(0, 1);
          byCase[id].specificityAllControls = rate(0, n);
          byCase[id].notAssessed = rate(1, n);
          byCase[id].standingMix =
            n === 2 ? { 'not-assessed': 1, 'not-sure': 1 } : { 'not-assessed': 1 };
        }
        byCase['wrong-kind-entity'].notAssessed = rate(1, 2);
        byCase['wrong-kind-entity'].standingMix = { 'not-sure': 1, 'not-assessed': 1 };
        byCase['overclaim-undeclared'].notAssessed = rate(1, 1);
        byCase['overclaim-undeclared'].standingMix = { 'not-assessed': 1 };
      }
      expect(fresh.rows).toEqual(expected.rows);
      expect(fresh.aggregates).toEqual(expected.aggregates);
      expect(JSON.stringify(fresh)).toBe(JSON.stringify(expected));
    },
    5 * 60_000,
  );
});
