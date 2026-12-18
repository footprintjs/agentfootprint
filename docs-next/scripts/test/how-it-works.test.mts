/**
 * /how-it-works shows five recorded runs. This runs the same five agents
 * against the current library and fails when the checked-in data differs, so the
 * page cannot keep showing a record the code no longer writes.
 *
 * Fix a failure with `npm run gen:how-it-works`, then read the diff: a changed
 * value may also need new words on the page.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FIXTURE } from '../how-it-works/gen.mts';
import { ANSWER, RUN_IDS, TOOLS, recordHowItWorks, unshownKeys, type Bundle } from '../how-it-works/record.mts';
import { STEP_WORDS, plainLine, plainReason, plainStanding } from '../../components/home/how-it-works/copy.ts';
import type { HowItWorksData } from '../../components/home/how-it-works/types.ts';

const saved = JSON.parse(readFileSync(FIXTURE, 'utf8')) as HowItWorksData;
const fresh = await recordHowItWorks();

/* The version names the release that wrote the file. The data must match today's source. */
const dataOf = ({ recordedWith: _version, ...data }: HowItWorksData) => data;

test('the page shows what the five agents record today', () => {
  assert.deepEqual(
    dataOf(saved),
    dataOf(fresh),
    'components/home/how-it-works/runs.json is stale: run `npm run gen:how-it-works`',
  );
  assert.match(saved.recordedWith, /^agentfootprint \d+\.\d+\.\d+/);
});

test('what the page says about every run holds', () => {
  for (const id of RUN_IDS) {
    const run = fresh.runs[id];
    /* "Same saved recording, same standing later" — when the live run gave one. */
    if (run.liveStanding !== null) assert.equal(run.standing, run.liveStanding, id);
    /* The person's question is filed by seed, as a person's words. */
    const asked = run.entries.find((entry) => entry.id === 'history[0]');
    assert.deepEqual([asked?.stage, asked?.from], ['seed', 'person'], id);
    /* The model's reply is on the page as the call stage committed it, when the call ended: first the call it asked
       for (before the tool's step), then its answer. Its words, never read by the check here. */
    const replies = run.entries.filter((entry) => entry.stage === 'call-llm');
    assert.deepEqual(replies.map((entry) => [entry.key, entry.from, entry.read]), [
      ['llmLatestToolCalls', 'model', false],
      ['llmLatestContent', 'model', false],
    ], id);
    const toolStep = run.entries.find((entry) => entry.stage === 'tool-calls');
    assert.ok(toolStep && replies[0]!.commit < toolStep.commit && replies[1]!.commit > toolStep.commit, id);
    assert.equal(replies[1]!.fields.find(([k]) => k === 'content')?.[1], run.answer.text, id);
    /* The model's request is also added to the conversation, as its words, by the tool-calls stage. */
    const request = run.entries.find((entry) => entry.from === 'model' && entry.key === 'history');
    assert.deepEqual([request?.id, request?.stage], ['history[1]', 'tool-calls'], id);
    /* Nothing the check reads is left off the page: every key it reads is a line or a listed value. */
    assert.ok(run.unshown.every((key) => !run.flags.some(([flag]) => flag === key) && !run.entries.some((entry) => entry.key === key)), id);
    /* By default every registered tool is sent on every call: weather and search, which the model never calls. */
    assert.ok(run.calls.length === 2 && run.calls.every((call) => call.tools.join() === TOOLS.join()), id);
    assert.ok(run.entries.every((entry) => entry.from !== 'model' || entry.key === 'llmLatestContent' || entry.fields.some(([k, v]) => k === 'toolCalls' && v.startsWith('weather('))), id);
    /* Only the tool's step has an order, read from the live writes: the call is entered before the tool starts, and
       how it ended, the model's request and the result are written after it. */
    const ordered = run.entries.filter((entry) => entry.order);
    assert.ok(ordered.length > 0 && ordered.every((entry) => entry.stage === 'tool-calls'), id);
    assert.ok(run.entries.every((entry) => entry.stage !== 'tool-calls' || entry.order), id);
    assert.deepEqual(ordered.filter((entry) => entry.order === 'before-tool').map((entry) => entry.id), ['enteredToolCalls[0]'], id);
    /* Each reason points at a line the page shows. */
    for (const reason of run.reasons) assert.ok(run.entries.some((entry) => entry.id === reason.entry), id);
    /* The account names a voucher on every line. */
    assert.ok(run.account.every((row) => row.lines.every((line) => line.source.length > 0)), id);
  }
});

test('runs a–c: same words, three standings', () => {
  const runs = (['a', 'b', 'c'] as const).map((id) => fresh.runs[id]);
  for (const run of runs) {
    assert.equal(run.answer.text, ANSWER);
    assert.ok(run.delivered.startsWith(ANSWER));
    assert.equal(run.plan, undefined);
  }
  assert.deepEqual(runs.map((run) => run.standing), ['not-assessed', 'not-sure', 'not-sure']);
  assert.deepEqual(fresh.runs.b.reasons.map((r) => r.reason), ['call-not-completed']);
  assert.deepEqual(fresh.runs.c.reasons.map((r) => r.reason), ['coverage-gap', 'declared-absent']);
});

test('runs d and e: the plan is fixed first, one algorithm per field, each decision its own step', () => {
  for (const id of ['d', 'e'] as const) {
    const run = fresh.runs[id];
    const pin = run.entries.find((entry) => entry.id === 'verificationPlanPin');
    const firstCall = run.entries.find((entry) => entry.stage === 'tool-calls');
    /* Written by seed, before the model's first request was filed. */
    assert.equal(pin?.stage, 'seed', id);
    assert.ok(pin && firstCall && pin.commit < firstCall.commit, id);
    assert.equal(run.plan?.mode, 'enforce', id);
    for (const field of run.plan?.fields ?? []) assert.match(field.algorithm, /^tool-[a-z]+@\d+$/, id);
    const steps = run.entries.filter((entry) => entry.key === 'standVerifierDecision');
    assert.deepEqual(steps.map((step) => step.id), ['stand-verifier-1', 'stand-verifier-2'], id);
    assert.ok(steps.every((step) => step.log === 'final' && step.points?.startsWith('answerValidation.checks[')), id);
    assert.equal(run.answer.heldBack, true, id);
  }
  assert.deepEqual([fresh.runs.d.standing, fresh.runs.d.support, fresh.runs.d.withheld], ['known', 'answer-validation', false]);
  const temp = fresh.runs.e.plan?.fields.find((field) => field.key === 'tempF');
  assert.deepEqual([temp?.decision, temp?.reason], ['checked-fail', 'differs-from-read']);
  assert.deepEqual([fresh.runs.e.standing, fresh.runs.e.withheld], ['not-sure', true]);
  assert.ok(!fresh.runs.e.delivered.includes('75'), 'the withheld answer never reached the caller');
});

/* The film's board says every line in plain words. Each sentence is built from its entry's own values: none is
   left as a key, every value it names is in the entry (or the entry it points at), and every reason has words. */
test('every line of the record has plain words, made from its own values', () => {
  const KEYS = [...new Set(RUN_IDS.flatMap((id) => fresh.runs[id].entries.flatMap((e) => [e.key, e.stage])))];
  for (const id of RUN_IDS) {
    const run = fresh.runs[id];
    for (const entry of run.entries) {
      const line = plainLine(entry, run);
      assert.ok(!/\[\d+\]|[A-Z][a-z]+[A-Z]|^[a-z]+[A-Z]/.test(line.split(': ')[0] ?? line), `${id} ${entry.id}: "${line}" reads like a key`);
      /* No record key, stage id or index anywhere in the line, before or after the colon. */
      for (const key of KEYS) assert.ok(!new RegExp(`\\b${key}\\b`).test(line), `${id} ${entry.id}: "${line}" names the key ${key}`);
      assert.ok(!/\[\d+\]/.test(line), `${id} ${entry.id}: "${line}" shows an index`);
      const values = entry.fields.filter(([k]) => ['content', 'checked', 'notChecked', 'status'].includes(k)).map(([, v]) => v);
      if (entry.from === 'person' || entry.key === 'coverageDeclared') for (const v of values) assert.ok(line.includes(v), `${id} ${entry.id}: "${line}" lacks ${v}`);
      if (entry.from !== 'model' && entry.from !== 'person') assert.ok(!line.includes('{'), `${id} ${entry.id}: "${line}" shows raw JSON`);
    }
    for (const reason of run.reasons) assert.notEqual(plainReason(reason.reason, run), reason.reason, `${id} ${reason.reason}`);
    assert.ok(plainStanding(run).length > 0, id);
    for (const entry of run.entries) if (entry.log !== 'final') assert.ok(STEP_WORDS[entry.stage], `${id}: no plain name for the ${entry.stage} step`);
  }
});

test('the footnote counts a key only when some commit wrote it a value: an empty write, a delete or an unchanged row holds nothing', () => {
  const bundle = (runtimeStageId: string, trace: Bundle['trace'], overwrite: Record<string, unknown> = {}, updates: Record<string, unknown> = {}): Bundle => ({
    stageId: runtimeStageId.split('#')[0]!,
    runtimeStageId,
    overwrite,
    updates,
    trace,
  });
  const log = [
    bundle('seed#0', [
      { path: 'thinkingBlocks', verb: 'set' },
      { path: 'noteText', verb: 'set' },
      { path: 'noteMap', verb: 'set' },
      { path: 'nothing', verb: 'set' },
      { path: 'totalInputTokens', verb: 'set' },
    ], { thinkingBlocks: [], noteText: '', noteMap: {}, nothing: undefined, totalInputTokens: 0 }),
    bundle('call-llm#1', [
      { path: 'thinkingBlocks', verb: 'append' },
      { path: 'receipt\u001ftotal', verb: 'set' },
      { path: 'unchanged', verb: 'set' },
      { path: 'gone', verb: 'delete' },
    ], { thinkingBlocks: [], receipt: { total: 3 } }),
  ];
  const final = [bundle('decide#0', [{ path: 'usage', verb: 'merge' }], {}, { usage: { calls: 1 } })];
  assert.deepEqual(unshownKeys(log, final, [], [], []), ['receipt', 'totalInputTokens', 'usage']);
  assert.throws(() => unshownKeys(log, [], [], [], ['thinkingBlocks']), /the check reads thinkingBlocks, which the page does not show/);
});

test('no run claims a key it never gave a value: these runs record no thinking', () => {
  for (const id of RUN_IDS) assert.ok(!saved.runs[id].unshown.includes('thinkingBlocks'), id);
});
