import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseFragment, renderEntryBody } from './changes.mjs';
import { fixture } from './release-writer/fixture.mjs';

const fragment = '.changes/one-note.md';
const priorText = '---\ntype: internal\n---\n\nOriginal fragment.\n';
const correctedText = '---\ntype: changed\n---\n\nA corrected user-facing note.\n';
const version = '13.9.1';
const changelog = '# Changelog\n\n## [13.9.0] - 2026-11-27\n\nA prior release.\n';

function commitMain(f, changes, message) {
  const { git, producer } = f;
  git(producer, 'fetch', '--no-tags', 'origin', 'main');
  git(producer, 'checkout', '-B', 'main', 'origin/main');
  for (const [path, bytes] of Object.entries(changes)) {
    const file = join(producer, path);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, bytes);
  }
  git(producer, 'add', '-A');
  git(producer, 'commit', '-m', message);
  git(producer, 'push', 'origin', 'main');
}

function prepare(f, text, changes = {}) {
  const notes = renderEntryBody([parseFragment(fragment, text)]);
  const input = f.makePreparation(version, {
    notes,
    consumed: [fragment],
    sourceChangelog: changelog,
    ...changes,
  });
  return input;
}

function corrected(t, options = {}) {
  const f = fixture(t);
  commitMain(f, { [fragment]: priorText, 'CHANGELOG.md': changelog }, 'Original release inputs');
  const original = prepare(f, priorText);
  const first = f.writer(original);
  good(first.plan());
  good(first.apply());
  const old = f.get(f.ref);
  commitMain(f, { [fragment]: correctedText }, 'Reviewed fragment correction');
  if (options.extraSource) commitMain(f, options.extraSource, 'Unrelated main movement');

  if (options.repairBase) {
    commitMain(
      f,
      { 'scripts/release-writer/README.md': 'writer-only repair\n' },
      'Reviewed writer repair',
    );
  }
  const input = prepare(f, correctedText, options.preparation);
  const planner = f.writer(input, options.env);
  f.clearWrites();
  return { f, old, input, planner };
}

function good(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function refused(result, error) {
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, error);
}

function retain({ f, old, input, planner }) {
  good(planner.plan());
  assert.equal(planner.output('retain'), 'true');
  assert.equal(planner.output('apply'), undefined);
  assert.deepEqual(f.writes(), []);
  assert.equal(f.get(f.ref), old);
  const intent = JSON.parse(readFileSync(join(planner.dir, 'intent.json'), 'utf8'));
  assert.ok(intent.correction);
  return intent;
}

function authorize(example) {
  const { f, input, planner } = example;
  const approved = f.writer(input, {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_RUN_ID: '52',
    APPROVED_PROPOSAL: f.artifact(planner, input.base),
  });
  good(approved.plan());
  return approved;
}

test('retains one exact notes correction and applies two tree-equal merges by fast-forward', (t) => {
  const example = corrected(t, { repairBase: true });
  const { f, input, old } = example;
  const plan = retain(example);
  const approved = authorize(example);
  const result = approved.apply();
  good(result);
  assert.match(result.stdout, /Acknowledged release ref advance/);
  assert.deepEqual(
    f.writes().map(([kind]) => kind),
    ['push'],
  );
  assert.equal(f.get(f.ref), plan.head);
  assert.equal(f.git(f.remote, 'show', '-s', '--format=%P', plan.correction.head), old);
  assert.equal(f.git(f.remote, 'diff', '--name-only', old, plan.correction.head), 'CHANGELOG.md');
  const [base, joined] = plan.orderedParents;
  assert.equal(base, input.base);
  assert.deepEqual(f.git(f.remote, 'show', '-s', '--format=%P', joined).split(' '), [
    plan.prepared,
    plan.correction.head,
  ]);
  assert.equal(
    f.git(f.remote, 'merge-tree', '--write-tree', plan.prepared, plan.correction.head),
    plan.target,
  );
  assert.equal(f.git(f.remote, 'merge-tree', '--write-tree', base, joined), plan.target);
  const retry = f.writer(input);
  f.clearWrites();
  const readOnly = retry.plan();
  good(readOnly);
  assert.match(readOnly.stdout, /already current/);
  assert.deepEqual(f.writes(), []);
});

test('refuses a conflict with an unrelated source delta before retaining an intent', (t) => {
  const { f, old, planner } = corrected(t, { extraSource: { source: 'unrelated change\n' } });
  refused(planner.plan(), /one reviewed fragment amendment/);
  assert.equal(planner.output('retain'), undefined);
  assert.equal(f.get(f.ref), old);
  assert.deepEqual(f.writes(), []);
});

test('refuses notes that do not reproduce the pinned fragment', (t) => {
  const { f, old, planner } = corrected(t, { preparation: { notes: 'Forged notes.' } });
  refused(planner.plan(), /does not match its generated notes/);
  assert.equal(f.get(f.ref), old);
  assert.deepEqual(f.writes(), []);
});

test('rejects an intent whose correction metadata no longer identifies the source fragment', (t) => {
  const example = corrected(t);
  const plan = retain(example);
  const { f, input, old, planner } = example;
  const path = join(planner.dir, 'intent.json');
  plan.correction.fragmentAfter = 'a'.repeat(40);
  writeFileSync(path, JSON.stringify(plan) + '\n');
  const runner = f.writer(input, {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_RUN_ID: '52',
    APPROVED_PROPOSAL: f.artifact(planner, input.base),
  });
  refused(runner.plan(), /fragment coordinates differ/);
  assert.equal(f.get(f.ref), old);
  assert.deepEqual(f.writes(), []);
});

for (const condition of ['late-main', 'late-review', 'lost', 'lost-before-write']) {
  test('notes correction readback preserves the observed state on ' + condition, (t) => {
    const example = corrected(t);
    const { f, old } = example;
    const plan = retain(example);
    const approved = authorize(example);
    const result = approved.apply({ FIXTURE_AFTER_PREFLIGHT: condition });
    if (condition === 'late-review') {
      good(result);
      assert.match(result.stdout, /Late review state on the superseded head/);
      assert.match(result.stdout, /fresh exact-head review and CI/);
      const reviews = f.api({}).reviews;
      assert.deepEqual(
        reviews.map(({ commit_id: head }) => head),
        [old],
      );
    } else if (condition === 'late-main') {
      refused(result, /Main or the release head moved after push/);
      assert.match(result.stdout, /Acknowledged release ref advance/);
      assert.notEqual(f.get('refs/heads/main'), plan.base);
    } else {
      refused(result, /No acknowledged exact ref advance/);
      assert.match(result.stdout, /Read-only release readback/);
      assert.match(result.stdout, /acknowledgement is unknown/);
      assert.doesNotMatch(result.stdout, /Acknowledged release ref advance/);
    }
    assert.equal(f.get(f.ref), condition === 'lost-before-write' ? old : plan.head);
    assert.deepEqual(
      f.writes().map(([kind]) => kind),
      ['push'],
    );
    if (condition.startsWith('lost')) {
      f.clearWrites();
      const next = f.writer(example.input);
      good(next.plan());
      assert.equal(next.output('apply'), undefined);
      assert.equal(next.output('retain'), condition === 'lost-before-write' ? 'true' : undefined);
      assert.deepEqual(f.writes(), []);
      assert.equal(f.get(f.ref), condition === 'lost-before-write' ? old : plan.head);
    }
  });
}
