/**
 * When the record's lines move, for every recorded run: a line rises over the postman when the run shows it was
 * written, and every line of a step lands on the glass at that step's commit, never before. In the tool's step the
 * line written before the tool ran rises at the drop-off, and the lines written after it from the pick-up on: the
 * first of them rises as he takes the tool's answer.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import data from '../runs.json' with { type: 'json' };
import { FLIGHT } from '../../cinematic/record/timing';
import type { HowItWorksData } from '../types';
import { B, commitsOf, schedule, ticksOf } from './script';

const runs = Object.values((data as unknown as HowItWorksData).runs);

test('before-tool lines float up at the drop-off, after-tool lines from the pick-up on', () => {
  for (const run of runs) {
    const moments = schedule(run.entries);
    const after = run.entries.map((e, i) => (e.order === 'after-tool' ? moments[i]!.up : Infinity));
    if (after.some(Number.isFinite)) assert.ok(Math.min(...after) <= B.takeResult[1] + 0.03, `${run.id}: the first after-tool line rises at ${Math.min(...after)}, not at the pick-up`);
    run.entries.forEach((entry, i) => {
      const m = moments[i]!;
      if (entry.order === 'before-tool') {
        assert.ok(m.up >= B.handTool[0] && m.up <= B.toolWork[0], `${run.id} ${entry.id} rises at ${m.up}, not at the drop-off`);
      }
      if (entry.order === 'after-tool') {
        assert.ok(m.up >= B.takeResult[0] && m.up <= B.handResult[0], `${run.id} ${entry.id} rises at ${m.up}, before he picks the answer up or after he hands it on`);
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

test('a line written while he carries the tool’s answer is pending on the header until he hands it over', () => {
  for (const run of runs) {
    const moments = schedule(run.entries);
    run.entries.forEach((entry, i) => {
      if (entry.stage !== 'tool-calls') return;
      const m = moments[i]!;
      /* pending from its writing; written only once its step commits at the hand-over, and its light reaches the header */
      assert.ok(m.commit === B.handResult[1], `${run.id} ${entry.id}: the tool's step commits at the hand-over`);
      assert.ok(m.land > B.handResult[1] && m.land <= B.handResult[1] + 0.3, `${run.id} ${entry.id}: turns written at ${m.land}, not just after the hand-over`);
      if (entry.order === 'after-tool') assert.ok(m.up < B.handResult[0], `${run.id} ${entry.id}: written at ${m.up}, after he hands the answer over`);
    });
  }
});

test('the model’s reply is written when the model hands it over: the call before the tool starts, the answer at its pick-up', () => {
  for (const run of runs) {
    const moments = schedule(run.entries);
    const of = (key: string) => {
      const i = run.entries.findIndex((e) => e.key === key && e.stage === 'call-llm');
      assert.ok(i >= 0, `${run.id}: no ${key} line`);
      return { entry: run.entries[i]!, m: moments[i]! };
    };
    const request = of('llmLatestToolCalls');
    const answer = of('llmLatestContent');
    assert.equal(request.m.commit, B.pickRequest[0], `${run.id}: the call is committed as the model hands it over`);
    assert.equal(answer.m.commit, B.pickAnswer[0], `${run.id}: the answer is committed as the model hands it over`);
    assert.ok(request.m.up >= B.request[0] && request.m.up < request.m.commit, `${run.id}: the call is written while the model shows it`);
    /* the record's order: the call comes before the tool's first line, and it lands before that line rises */
    const started = run.entries.findIndex((e) => e.key === 'enteredToolCalls');
    assert.ok(run.entries.indexOf(request.entry) < started, `${run.id}: the call is before "Tool started" in the record`);
    assert.ok(request.m.land < moments[started]!.up, `${run.id}: the call is written before the tool starts`);
    /* the model's words are never read by the check here: the read list says so */
    assert.ok(!request.entry.read && !answer.entry.read, `${run.id}: the check does not read the model's reply`);
  }
});

test('the check never ticks or lights a line it does not read', () => {
  for (const run of runs) {
    const ticks = ticksOf(run);
    run.entries.forEach((entry, i) => {
      if (!entry.read) assert.equal(ticks[i], undefined, `${run.id} ${entry.id}: ticked though the check does not read it`);
    });
    for (const reason of run.reasons) assert.ok(run.entries.find((e) => e.id === reason.entry)?.read, `${run.id}: a reason points at an unread line`);
  }
});
