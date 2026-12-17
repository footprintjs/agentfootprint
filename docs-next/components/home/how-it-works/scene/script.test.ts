/**
 * When the record's lines move, for every recorded run: a line rises over the postman when the run shows it was
 * written, and every line of a step lands on the glass at that step's commit, never before. In the tool's step the
 * line written before the tool ran rises at the drop-off, and the lines written after it on the walk back.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import data from '../runs.json' with { type: 'json' };
import { FLIGHT } from '../../cinematic/record/timing';
import type { HowItWorksData } from '../types';
import { B, commitsOf, routeOf, fateOf, schedule } from './script';

const runs = Object.values((data as unknown as HowItWorksData).runs);

test('before-tool lines float up at the drop-off, after-tool lines on the walk back', () => {
  for (const run of runs) {
    const moments = schedule(run.entries);
    const route = routeOf(fateOf(run));
    /* he stands at the tool from the drop-off until he turns back; then he walks to the model */
    const leaves = route.find(([p]) => p > B.handTool[0] && p < B.handResult[0])?.[0] ?? B.takeResult[0];
    run.entries.forEach((entry, i) => {
      const m = moments[i]!;
      if (entry.order === 'before-tool') {
        assert.ok(m.up >= B.handTool[0] && m.up <= B.toolWork[0], `${run.id} ${entry.id} rises at ${m.up}, not at the drop-off`);
      }
      if (entry.order === 'after-tool') {
        assert.ok(m.up >= B.takeResult[0] && m.up <= B.handResult[0], `${run.id} ${entry.id} rises at ${m.up}, not on the walk back`);
        assert.ok(m.up >= leaves - 0.08, `${run.id} ${entry.id} rises at ${m.up}, before he picks the answer up`);
      }
    });
  }
});

test('all of a step’s lines land at its commit, in order, and only after they rose', () => {
  for (const run of runs) {
    const moments = schedule(run.entries);
    const steps = new Map<string, number[]>();
    moments.forEach((m, i) => steps.set(m.step, [...(steps.get(m.step) ?? []), i]));
    for (const [step, lines] of steps) {
      const commits = new Set(lines.map((i) => moments[i]!.commit));
      assert.equal(commits.size, 1, `${run.id} ${step}: one commit for the whole step`);
      const [commit] = [...commits];
      for (const i of lines) {
        const m = moments[i]!;
        assert.ok(m.up < commit!, `${run.id} ${run.entries[i]!.id} rises at ${m.up}, after its commit at ${commit}`);
        assert.ok(m.land - FLIGHT >= commit! - 1e-9, `${run.id} ${run.entries[i]!.id} leaves before its step commits`);
      }
      /* they land in the record's order */
      const lands = lines.map((i) => moments[i]!.land);
      assert.deepEqual([...lands].sort((a, b) => a - b), lands, `${run.id} ${step}: lines land in order`);
    }
    /* steps commit in the order the record holds them */
    assert.deepEqual([...commitsOf(moments)].sort((a, b) => a - b), commitsOf(moments), `${run.id}: steps commit in order`);
  }
});
