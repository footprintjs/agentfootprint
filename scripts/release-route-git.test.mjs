import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fixture } from './release-writer/fixture.mjs';
import { digest } from './release-writer/github.mjs';
import { releaseHeadingDate } from './release-writer/heading-date.mjs';

function good(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
}
function refused(result, expected) {
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, expected);
}
const names = (f) => f.writes().map((entry) => entry[0]);

function firstProposal(f, flags = {}) {
  const input = f.makePreparation();
  const writer = f.writer(input, flags);
  good(writer.plan());
  assert.equal(writer.output('apply'), 'true');
  f.clearWrites();
  return { input, writer };
}
function ordinary(f) {
  const { input, writer } = firstProposal(f);
  good(writer.apply());
  assert.deepEqual(names(f), ['push', 'create']);
  return input;
}
function reviewPlan(f) {
  ordinary(f);
  f.nextMain();
  // The source changed, but the actual release edits are still identical.
  const input = f.makePreparation();
  const planner = f.writer(input);
  f.clearWrites();
  good(planner.plan());
  assert.equal(planner.output('apply'), undefined);
  assert.equal(planner.output('retain'), 'true');
  const intended = JSON.parse(readFileSync(join(planner.dir, 'intent.json'), 'utf8'));
  assert.deepEqual(names(f), []);
  return { input, planner, intended };
}
const dispatch = (selector, extra = {}) => ({
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_RUN_ID: '52',
  APPROVED_PROPOSAL: selector,
  ...extra,
});

test('first proposal is an ordinary commit and canonical retry is read-only', (t) => {
  const f = fixture(t);
  const input = ordinary(f);
  assert.equal(f.get(f.ref), input.head);
  assert.equal(f.git(f.remote, 'show', '-s', '--format=%P', input.head), input.base);
  const retry = f.writer(input);
  f.clearWrites();
  const result = retry.plan();
  good(result);
  assert.match(result.stdout, /already current/);
  assert.deepEqual(names(f), []);
});

test('malformed preparation or moved main stops before writes', (t) => {
  const f = fixture(t);
  const bad = f.makePreparation('14.0.0', { malformed: true });
  refused(f.writer(bad).plan(), /one ordinary commit/);
  const current = f.makePreparation();
  f.nextMain();
  refused(f.writer(current).plan(), /expected proposal ref moved/);
  assert.deepEqual(names(f), []);
});

for (const laterVisible of [false, true]) {
  test('uncertain create reconciles read-only on a fresh run, visible=' + laterVisible, (t) => {
    const f = fixture(t);
    f.api({ create: laterVisible ? 'lost-visible' : 'lost' });
    const first = firstProposal(f);
    refused(first.writer.apply(), /outcome is unknown/);
    assert.deepEqual(names(f), ['push', 'create']);
    const pinned = f.get(f.ref);
    const next = f.writer(first.input);
    f.clearWrites();
    if (laterVisible) {
      const result = next.plan();
      good(result);
      assert.match(result.stdout, /already current/);
    } else {
      refused(next.plan(), /no exact verified merged App proposal/);
    }
    assert.deepEqual(names(f), []);
    assert.equal(f.get(f.ref), pinned);
  });
}

test('create verifies exact App head in the response', (t) => {
  const f = fixture(t);
  f.api({ create: 'wrong-head' });
  const { writer } = firstProposal(f);
  refused(writer.apply(), /response did not identify the exact App head/);
  assert.deepEqual(names(f), ['push', 'create']);
});

test('fresh authorized run imports the exact plan and fast-forwards without editing the existing PR', (t) => {
  const f = fixture(t);
  const { input, planner, intended } = reviewPlan(f);
  const selector = f.artifact(planner, input.base);
  const fresh = f.writer(input, dispatch(selector));
  assert.throws(() => f.git(fresh.runner, 'cat-file', '-e', intended.head + '^{commit}'));
  good(fresh.plan());
  good(fresh.apply());
  assert.deepEqual(names(f), ['push']);
  assert.equal(f.get(f.ref), intended.head);
  const [main, joinHead] = intended.orderedParents;
  assert.equal(main, input.base);
  assert.equal(f.git(f.remote, 'merge-tree', '--write-tree', main, joinHead), intended.target);
  const joinParents = f.git(f.remote, 'show', '-s', '--format=%P', joinHead).split(' ');
  assert.deepEqual(joinParents, [intended.prepared, intended.old]);
  assert.equal(f.git(f.remote, 'merge-tree', '--write-tree', ...joinParents), intended.target);
});

test('untrusted origin, wrong actor, rerun and unknown artifact leave the branch untouched', (t) => {
  const f = fixture(t);
  const { input, planner, intended } = reviewPlan(f);
  let selector = f.artifact(planner, input.base);
  refused(
    f.writer(input, dispatch(selector, { GITHUB_ACTOR_ID: '200' })).plan(),
    /Only the release operator/,
  );
  refused(
    f.writer(input, dispatch(selector, { GITHUB_RUN_ATTEMPT: '2' })).plan(),
    /Only the release operator/,
  );
  refused(f.writer(input, dispatch(selector.replace(':51:', ':52:'))).plan(), /request failed/);
  selector = f.artifact(planner, input.base, { origin: { head_repository_id: 23 } });
  refused(f.writer(input, dispatch(selector)).plan(), /trusted main release workflow/);
  selector = f.artifact(planner, input.base, {
    artifacts: { total_count: 2, artifacts: [{ id: 51 }, { id: 53 }] },
  });
  refused(f.writer(input, dispatch(selector)).plan(), /uniquely attribute/);
  assert.equal(f.get(f.ref), intended.old);
  assert.deepEqual(names(f), []);
});

test('same-tree commit, wrong ordered parents and extra bundle tips cannot be authorized by tree equality', (t) => {
  const f = fixture(t);
  const { input, planner, intended } = reviewPlan(f);
  const bundle = join(planner.dir, 'proposal.bundle');
  const intentPath = join(planner.dir, 'intent.json');
  const original = readFileSync(bundle);
  const alternative = f.git(
    planner.runner,
    'commit-tree',
    intended.target,
    '-p',
    intended.orderedParents[0],
    '-p',
    intended.orderedParents[1],
    '-m',
    'Same tree but different authoring',
  );
  f.git(planner.runner, 'update-ref', 'refs/heads/release-writer-plan', alternative);
  const variant = join(planner.dir, 'variant.bundle');
  f.git(
    planner.runner,
    'bundle',
    'create',
    variant,
    'refs/heads/release-writer-plan',
    '^' + input.base,
  );
  renameSync(variant, bundle);
  writeFileSync(
    intentPath,
    JSON.stringify({ ...intended, bundleDigest: digest(readFileSync(bundle)) }),
  );
  refused(f.writer(input, dispatch(f.artifact(planner, input.base))).plan(), /authorized head/);
  writeFileSync(bundle, original);
  writeFileSync(
    intentPath,
    JSON.stringify({ ...intended, orderedParents: intended.orderedParents.toReversed() }),
  );
  refused(f.writer(input, dispatch(f.artifact(planner, input.base))).plan(), /ordered parents/);
  f.git(planner.runner, 'update-ref', 'refs/heads/release-writer-plan', intended.head);
  f.git(planner.runner, 'update-ref', 'refs/heads/extra', intended.head);
  f.git(
    planner.runner,
    'bundle',
    'create',
    variant,
    'refs/heads/release-writer-plan',
    'refs/heads/extra',
    '^' + input.base,
  );
  renameSync(variant, bundle);
  writeFileSync(
    intentPath,
    JSON.stringify({ ...intended, bundleDigest: digest(readFileSync(bundle)) }),
  );
  refused(
    f.writer(input, dispatch(f.artifact(planner, input.base))).plan(),
    /one exact bundle ref/,
  );
  assert.equal(f.get(f.ref), intended.old);
  assert.deepEqual(names(f), []);
});

test('new exact approval stops the write after initial validation', (t) => {
  const f = fixture(t);
  const { input, planner, intended } = reviewPlan(f);
  const approved = f.writer(input, dispatch(f.artifact(planner, input.base)));
  good(approved.plan());
  f.api({
    reviews: [
      {
        id: 108,
        commit_id: intended.old,
        state: 'APPROVED',
        submitted_at: 'date',
        user: { id: 200 },
      },
    ],
  });
  refused(approved.apply(), /approval snapshot changed/);
  assert.equal(f.get(f.ref), intended.old);
  assert.deepEqual(names(f), []);
});

for (const movement of ['delete', 'rewind']) {
  test('expected-old guard refuses ' + movement + ' after read and before advertisement', (t) => {
    const f = fixture(t);
    const { input, planner, intended } = reviewPlan(f);
    const approved = f.writer(input, dispatch(f.artifact(planner, input.base)));
    good(approved.plan());
    const rewind = f.git(f.remote, 'rev-parse', intended.old + '^');
    refused(
      approved.apply({ FIXTURE_RACE: movement === 'delete' ? 'delete' : rewind }),
      /No acknowledged exact ref advance/,
    );
    assert.deepEqual(names(f), ['push']);
    if (movement === 'delete') assert.throws(() => f.get(f.ref));
    else assert.equal(f.get(f.ref), rewind);
  });
}

test('the server keeps its right to refuse the guarded push', (t) => {
  const f = fixture(t);
  const { writer } = firstProposal(f);
  const hooks = join(f.root, 'server-policy');
  mkdirSync(hooks);
  writeFileSync(join(hooks, 'pre-receive'), '#!/bin/sh\nexit 1\n', { mode: 0o700 });
  f.git(f.remote, 'config', 'core.hooksPath', hooks);
  refused(writer.apply(), /No acknowledged exact ref advance/);
  assert.throws(() => f.get(f.ref));
  assert.deepEqual(names(f), ['push']);
});

test('verified published squash anchors next stable version automatically', (t) => {
  const f = fixture(t);
  ordinary(f);
  const { old, landed } = f.landing();
  const input = f.makePreparation('14.0.1', { notes: 'Subsequent version' });
  const normal = f.writer(input);
  f.clearWrites();
  good(normal.plan());
  assert.equal(normal.output('apply'), 'true');
  good(normal.apply());
  const next = f.get(f.ref);
  f.git(f.remote, 'merge-base', '--is-ancestor', old, next);
  assert.equal(f.git(f.remote, 'rev-parse', next + '^1'), landed);
  assert.deepEqual(f.git(f.remote, 'diff', '--name-only', landed, next).split('\n'), [
    'CHANGELOG.md',
    'notes',
    'package-lock.json',
    'package.json',
  ]);
  assert.deepEqual(names(f), ['push', 'create']);
});

test('wrong published tag or incompatible open proposal stops', (t) => {
  const f = fixture(t);
  ordinary(f);
  const incompatible = f.makePreparation('14.0.1', {
    notes: 'Subsequent version not yet authorized',
  });
  f.clearWrites();
  refused(f.writer(incompatible).plan(), /automatic merge conflicts/);
  assert.deepEqual(names(f), []);
  f.landing();
  f.git(f.remote, 'update-ref', '-d', 'refs/tags/v14.0.0');
  refused(f.writer(f.makePreparation('14.0.1')).plan(), /published stable tag/);
  assert.deepEqual(names(f), []);
});

test('tag-only and incomplete or crossed publication holds before rollover effects', (t) => {
  const f = fixture(t);
  ordinary(f);
  const { old, publication } = f.landing();
  const upcoming = f.makePreparation('14.0.1', { notes: 'New fragment' });
  f.clearWrites();
  for (const [changes, failure] of [
    [{ release: null, packument: null }, /request failed/],
    [{ packument: null }, /npm evidence is unavailable/],
    [
      { packument: { ...publication.packument, version: '13.9.0' } },
      /package identity or integrity differs/,
    ],
    [
      {
        packument: {
          ...publication.packument,
          dist: {
            ...publication.packument.dist,
            integrity: 'sha512-' + Buffer.alloc(64, 99).toString('base64'),
          },
        },
      },
      /does not match the exact archive/,
    ],
    [{ run: { ...publication.run, head_sha: old } }, /publisher attempt does not match/],
    [
      { jobs: { jobs: [{ name: 'publish', conclusion: 'failure', steps: [] }] } },
      /publisher did not complete/,
    ],
  ]) {
    f.api({ publication: { ...publication, ...changes } });
    refused(f.writer(upcoming).plan(), failure);
    assert.equal(f.get(f.ref), old);
    assert.deepEqual(names(f), []);
  }
  // The absent public package can become visible later. Only a complete
  // fresh read admits the ordinary next-version plan.
  f.api({ publication });
  const ready = f.writer(upcoming);
  good(ready.plan());
  assert.equal(ready.output('apply'), 'true');
  good(ready.apply());
  assert.deepEqual(names(f), ['push', 'create']);
});

test('exact same-version proposal contributes only its own heading day across midnight', (t) => {
  const f = fixture(t);
  const input = ordinary(f);
  const reader = f.writer(input);
  f.clearWrites();
  good(reader.heading());
  assert.equal(reader.output('date'), '2026-11-28');
  assert.deepEqual(JSON.parse(reader.output('source')), {
    number: 101,
    head: input.head,
    date: '2026-11-28',
  });
  const sameDay = f.writer(input, { HEADING_SOURCE: reader.output('source') });
  good(sameDay.plan());
  assert.equal(sameDay.output('apply'), undefined);
  assert.equal(sameDay.output('retain'), undefined);
  f.nextMain();
  const overnight = f.makePreparation('14.0.0', { headingDate: '2026-11-29' });
  const stale = f.writer(overnight, { HEADING_SOURCE: reader.output('source') });
  refused(stale.plan(), /did not retain the verified date/);
  const retained = f.makePreparation('14.0.0', { headingDate: '2026-11-28' });
  const newer = f.writer(retained, { HEADING_SOURCE: reader.output('source') });
  good(newer.plan());
  assert.equal(newer.output('retain'), 'true');
  refused(
    f.writer(retained, { HEADING_SOURCE: 'null' }).plan(),
    /source changed after preparation/,
  );
  const changed = f.makePreparation('14.0.0', { notes: 'A genuine change in public notes' });
  refused(
    f.writer(changed, { HEADING_SOURCE: reader.output('source') }).plan(),
    /automatic merge conflicts/,
  );
  assert.equal(f.get(f.ref), input.head);
  assert.deepEqual(names(f), []);
});

test('first and genuinely different versions keep their ordinary heading rule', (t) => {
  const f = fixture(t);
  const first = f.makePreparation();
  const unopened = f.writer(first);
  good(unopened.heading());
  assert.equal(unopened.output('source'), 'null');
  assert.equal(unopened.output('date'), undefined);
  ordinary(f);
  const bumped = f.writer(f.makePreparation('14.0.1'));
  good(bumped.heading());
  assert.equal(bumped.output('source'), 'null');
  assert.equal(bumped.output('date'), undefined);
});

test('malformed or ambiguous headings cannot supply a retained date', () => {
  assert.equal(releaseHeadingDate('## [1.2.3] - 2024-02-29\n', '1.2.3'), '2024-02-29');
  for (const changelog of [
    '## [1.2.3] - 2026-02-29\n',
    '## [1.2.3] - 2026-11-28 trailing\n',
    '## [1.2.3]\n',
    '## [1.2.4] - 2026-11-28\n## [1.2.3] - 2026-11-28\n',
    '## [1.2.3] - 2026-11-28\n##  [1.2.3 ] - 2026-11-29\n',
  ])
    assert.throws(() => releaseHeadingDate(changelog, '1.2.3'), /heading/);
});
