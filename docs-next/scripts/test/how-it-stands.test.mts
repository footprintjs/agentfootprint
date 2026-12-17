/**
 * /how-it-stands shows nine recorded runs. This runs the same nine agents against
 * the current library and fails when the checked-in data differs, so the page
 * cannot keep showing a check the code no longer runs, or a standing it no longer gives.
 *
 * Fix a failure with `npm run gen:how-it-stands`, then read the diff: a changed
 * value may also need new words on the page.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FIXTURE } from '../how-it-stands/gen.mts';
import { QUESTION, STAND_RUN_IDS, recordHowItStands } from '../how-it-stands/record.mts';
import { STEP_WORDS } from '../../components/home/clay/words.ts';
import { ANSWER_CHECKS, LEDGER_PLAIN, LEDGER_RUN, RULE, STANDING_WORDS, captions, plainLine, plainReason } from '../../components/home/how-it-stands/copy.ts';
import { PLACES, TOLD } from '../../components/home/stand/standsCopy.ts';
import type { StandData } from '../../components/home/how-it-stands/types.ts';

const saved = JSON.parse(readFileSync(FIXTURE, 'utf8')) as StandData;
const fresh = await recordHowItStands();
const src = (file: string) => readFileSync(new URL(`../../../src/${file}`, import.meta.url), 'utf8');

/* The version names the release that wrote the file. The data must match today's source. */
const dataOf = ({ recordedWith: _version, ...data }: StandData) => data;

test('the page shows what the nine agents record today', () => {
  assert.deepEqual(dataOf(saved), dataOf(fresh), 'components/home/how-it-stands/stands.json is stale: run `npm run gen:how-it-stands`');
  assert.match(saved.recordedWith, /^agentfootprint \d+\.\d+\.\d+/);
  assert.equal(fresh.question, QUESTION);
});

test('calling a tool: the gate refuses, denies or asks, and the tool does not run', () => {
  const { shape, rule, person } = fresh.runs;
  /* The argument check is on by default: the malformed call never ran; the corrected one ran once. */
  assert.equal(shape.gate?.event, 'agentfootprint.validation.args_invalid');
  assert.deepEqual(shape.gate?.fields.find(([k]) => k === 'enforced'), ['enforced', 'true']);
  assert.match(shape.gate?.sentBack ?? '', /the call was not executed/);
  assert.equal(shape.calls.length, 2);
  assert.equal(shape.toolRan, 1);
  /* A permission rule denies: the tool never ran, and the model was told. */
  assert.equal(rule.gate?.event, 'agentfootprint.permission.check');
  assert.deepEqual(rule.gate?.fields.find(([k]) => k === 'result'), ['result', 'deny']);
  assert.match(rule.gate?.sentBack ?? '', /permission denied/);
  assert.equal(rule.toolRan, 0);
  /* A check-in pauses before the tool runs; the saved recording reads ask. */
  assert.equal(person.gate?.event, 'agentfootprint.checkin.request');
  assert.equal(person.gate?.sentBack, undefined);
  assert.deepEqual([person.paused, person.toolRan, person.delivered, person.answer, person.standing], [true, 0, undefined, undefined, 'ask']);
  /* A refused or denied call stays on the record: the line is the framework's, and the standing says so. */
  for (const run of [shape, rule]) {
    const refusal = run.board.find((line) => line.from === 'framework' && line.key === 'history');
    assert.ok(refusal, run.id);
    assert.deepEqual(run.reasons.map((r) => [r.reason, r.entry]), [['call-not-completed', refusal.id]], run.id);
    assert.equal(run.standing, 'not-sure', run.id);
  }
  /* The order the stops tell is the code's order: permission, then the argument check, then the check-in. */
  const dispatch = src('core/agent/stages/toolCalls/execution/dispatchCall.ts');
  const at = (needle: string) => {
    const i = dispatch.indexOf(needle);
    assert.ok(i >= 0, needle);
    return i;
  };
  assert.ok(at('await permissionCurrent()') < at('operations.argumentRefusal(') && at('operations.argumentRefusal(') < at('admitCheckInCall('));
  assert.match(src('tools/toolArgsValidation.ts'), /'enforce' rejects before dispatch \(default\)/);
});

test('reading a result and giving the answer: each check lands where the page says', () => {
  const { gap, empty, flag, known, fields, none } = fresh.runs;
  assert.deepEqual(gap.reasons.map((r) => r.reason), ['coverage-gap', 'declared-absent']);
  assert.ok(gap.reasons.every((r) => r.entry === 'coverageDeclared[0]'));
  assert.deepEqual(empty.reasons.map((r) => r.reason), ['empty-undeclared']);
  /* Names and numbers, once on, flags by default: the answer still went out. */
  assert.deepEqual([flag.unsupported?.posture, flag.unsupported?.values], ['assist', ['4471', '2093']]);
  assert.equal(flag.delivered, flag.answer);
  assert.deepEqual(flag.reasons.map((r) => r.reason), ['value-unsupported']);
  /* Only your app's enforcing check passing gives known; field checks observe and give consistent. */
  assert.deepEqual([known.validation?.mode, known.validation?.status, known.standing], ['enforce', 'passed', 'known']);
  assert.deepEqual([fields.validation?.mode, fields.validation?.status, fields.standing], ['observe', 'passed', 'consistent']);
  assert.equal(none.standing, 'not-assessed');
  /* The rule's rungs each name a run that landed there. */
  for (const rung of RULE) assert.equal(fresh.runs[rung.run].standing, rung.standing, rung.standing);
  for (const check of ANSWER_CHECKS) assert.ok(fresh.runs[check.run], check.name);
  /* The defaults the page states, held to the source. */
  assert.match(src('core/agent/AgentBuilder.ts'), /'assist'` \(\*\*default\*\*\)/);
  assert.match(src('answer-validation/types.ts'), /Enforce withholds non-passing results; observe records them\. Default enforce\./);
  assert.match(src('core/agent/AgentBuilder.ts'), /Route schema fields to host verifiers and record individual decisions\.\n\s*\* Defaults to observe\./);
});

test('"no check ran" is a state: the ledger keeps passes apart from checks that did not apply', () => {
  const ledger = fresh.runs[LEDGER_RUN].ledger;
  assert.ok(ledger.some((row) => row.checked > 0) && ledger.some((row) => row.checked === 0 && row.notApplicable > 0));
  for (const row of ledger) assert.ok(LEDGER_PLAIN[row.check], `no plain words for the check ${row.check}`);
  /* The standing does not read the ledger. */
  const assessment = ['assess.ts', 'stand/chart.ts', 'compose.ts'].map((file) => src(`core/agent/assessment/${file}`)).join('\n');
  assert.doesNotMatch(assessment, /disposition\/ledger|DispositionLedger|integrity\.disposition/);
});

test('every line, reason and standing has plain words, and no caption names a key', () => {
  const keys = [...new Set(STAND_RUN_IDS.flatMap((id) => fresh.runs[id].board.map((line) => line.key)))];
  for (const id of STAND_RUN_IDS) {
    const run = fresh.runs[id];
    for (const line of run.board) {
      const said = plainLine(line, run);
      assert.ok(STEP_WORDS[line.stage], `${id}: no plain name for the ${line.stage} step`);
      assert.ok(!/\[\d+\]/.test(said), `${id} ${line.id}: "${said}" shows an index`);
      for (const key of keys) assert.ok(!new RegExp(`\\b${key}\\b`).test(said), `${id} ${line.id}: "${said}" names the key ${key}`);
      if (line.from !== 'model' && line.from !== 'person') assert.ok(!said.includes('{'), `${id} ${line.id}: "${said}" shows raw JSON`);
    }
    for (const reason of run.reasons) assert.notEqual(plainReason(reason.reason, run), reason.reason, `${id} ${reason.reason}`);
    assert.ok(STANDING_WORDS[run.standing], `${id}: no word for ${run.standing}`);
  }
  for (const { h, s } of Object.values(captions(fresh))) {
    for (const key of keys) assert.ok(!new RegExp(`\\b${key}\\b`).test(`${h} ${s}`), `a caption names the key ${key}`);
    assert.ok(!/undefined|\[object/.test(`${h} ${s}`), `a caption lost a value: ${s}`);
  }
});

test('the reference tables name every check the page shows, and .answerReview()', () => {
  const rows = PLACES.flatMap((place) => place.rows);
  for (const api of ['PermissionPolicy', '.namesAndNumbersFromEvidence()', '.answerValidation()', '.answerVerification()', '.answerReview()', 'absent(), coverage()']) {
    assert.ok(rows.some((row) => row.api === api), api);
  }
  assert.ok(TOLD.some((row) => row.setting.includes('.answerReview()')));
  assert.match(src('core/agent/AgentBuilder.ts'), /Let the model revise once using recorded facts/);
});
