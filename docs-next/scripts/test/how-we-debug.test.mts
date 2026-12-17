/**
 * /how-we-debug walks one saved run back from a wrong answer, with the read tools'
 * real answers. This records the same run against the current library, reads it
 * back with the same tools, and fails when the checked-in data differs, so the page
 * cannot keep showing an answer the library no longer gives.
 *
 * Fix a failure with `npm run gen:how-we-debug`, then read the diff: a changed
 * answer may also need new words on the page.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { FIXTURE } from '../how-we-debug/gen.mts';
import { ANSWER, BUG, QUESTION, recordHowWeDebug } from '../how-we-debug/record.mts';
import { GAP_PLAIN, MORE, ROLE_WORDS, captions, foundOf, howSureOf, plainLine } from '../../components/home/how-we-debug/copy.ts';
import { STEP_WORDS } from '../../components/home/clay/words.ts';
import type { DebugWalk } from '../../components/home/how-we-debug/types.ts';

const saved = JSON.parse(readFileSync(FIXTURE, 'utf8')) as DebugWalk;
const fresh = await recordHowWeDebug();

/**
 * What changes from one run to the next: a tool call's occurrence hash (and so the length of a value that holds one,
 * and where a cut window of it starts) and how long a call took. Everything else must match exactly.
 */
const stable = (text: string) =>
  text
    .replace(/[\d,]*\d{5,}[\d,]*/g, 'N')
    .replace(/\(\d+ chars total\)/g, '(N chars total)')
    .replace(/duration: \d+ms/g, 'duration: Nms');
const steady = (value: unknown): unknown => {
  if (typeof value === 'string') return stable(value);
  if (Array.isArray(value)) return value.map(steady);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, steady(v)]));
  return value;
};
/* The version names the release that wrote the file. The data must match today's source. */
const dataOf = ({ recordedWith: _version, ...data }: DebugWalk) => steady(data);

test('the page shows what the read tools answer today', () => {
  assert.deepEqual(dataOf(saved), dataOf(fresh), 'components/home/how-we-debug/walk.json is stale: run `npm run gen:how-we-debug`');
  assert.match(saved.recordedWith, /^agentfootprint \d+\.\d+\.\d+/);
});

test('the walk back holds together, read by read', () => {
  const walk = fresh;
  assert.equal(walk.question, QUESTION);
  assert.equal(walk.answer, ANSWER);
  /* 2. The answer's line on the board was written by the step who_wrote names: one of the model's calls. */
  const answerLine = walk.board.at(-1)!;
  assert.deepEqual([answerLine.key, answerLine.from, answerLine.value], [walk.who.key, 'model', ANSWER]);
  assert.equal(answerLine.runtimeStageId, walk.who.runtimeStageId);
  assert.ok(walk.who.callNumber >= 1 && walk.who.callNumber <= walk.who.calls);
  /* 3. servedAt rebuilt that same call, and its last message is the line backtrack follows. */
  assert.equal(walk.saw.callRuntimeStageId, walk.who.runtimeStageId);
  assert.equal(walk.saw.epoch, walk.who.callNumber);
  assert.equal(walk.saw.messages.at(-1)?.role, 'tool');
  assert.equal(walk.saw.messages.at(-1)?.text, walk.born.line);
  assert.ok(walk.saw.gaps.length > 0, 'servedAt always names what it cannot prove');
  /* 4. That line was born at the tool step the board shows for it, recorded by the engine, exactly. */
  const toolLine = walk.board.find((line) => line.from === 'tool');
  assert.equal(toolLine?.value, walk.born.line);
  assert.equal(toolLine?.runtimeStageId, walk.born.runtimeStageId);
  assert.equal(walk.born.how, 'engine-recorded, exact');
  /* "first by that step" */
  assert.equal(walk.find.matches[0]?.runtimeStageId, walk.born.runtimeStageId);
  assert.ok(walk.born.line.includes(walk.find.query));
  /* 5. The model asked for SF; the tool answered from station LAX; the record stops at the tool's edge. */
  assert.equal(walk.tool.runtimeStageId, walk.born.runtimeStageId);
  assert.deepEqual(JSON.parse(walk.tool.proposed), { city: BUG.city });
  assert.ok(walk.tool.result.includes(`station ${BUG.station}`));
  assert.equal(walk.tool.outcome, 'ok');
  assert.match(walk.tool.boundary, /INSIDE the tool is not traced/);
  /* 6. The account: what it found, and how sure: not assessed. It never says the answer was right. */
  assert.equal(foundOf(walk), `${walk.tool.toolName} returned a result.`);
  assert.equal(howSureOf(walk), 'Not assessed');
  assert.ok(walk.account.rows.every((row) => row.lines.every((line) => !/\bright\b|\bcorrect\b/i.test(line.text))));
});

test('every line and every gap has plain words, and no step id is the main text', () => {
  const ids = [...new Set(fresh.board.map((line) => line.runtimeStageId))];
  for (const line of fresh.board) {
    const said = plainLine(line);
    assert.ok(STEP_WORDS[line.stage], `no plain name for the ${line.stage} step`);
    assert.ok(!/\[\d+\]/.test(said) && !said.includes(line.key), `"${said}" reads like a key`);
  }
  for (const gap of fresh.saw.gaps) assert.ok(GAP_PLAIN[gap.gap], `no plain words for the gap ${gap.gap}`);
  for (const message of fresh.saw.messages) assert.ok(ROLE_WORDS[message.role], `no plain words for the role ${message.role}`);
  for (const { h, s } of Object.values(captions(fresh))) {
    for (const id of ids) assert.ok(!`${h} ${s}`.includes(id), `a caption names the step id ${id}`);
  }
});

/* Stop 7 says what the two tools that do more than read need. Hold those words to the source. */
test('"when you need more" matches the code', () => {
  const src = (file: string) => readFileSync(new URL(`../../../src/context-bisect/${file}`, import.meta.url), 'utf8');
  assert.match(src('index.ts'), /@beta/, 'the context-bisect module is marked beta');
  assert.match(src('localize.ts'), /@beta/);
  assert.match(src('localize.ts'), /readonly embedder: Embedder;/);
  assert.match(src('rerun.ts'), /readonly runner: AblationRunner;/, 'rerunWithoutSources runs the caller’s runner again');
  assert.deepEqual(MORE.map((more) => more.name), ['localizeContextBug', 'rerunWithoutSources']);
  assert.ok(MORE.every((more) => more.marks.includes('beta')));
  assert.ok(!JSON.stringify(captions(fresh)).toLowerCase().includes('replay the') && !MORE.some((more) => /replay/i.test(more.plain)));
});
