import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fixture } from './release-writer/fixture.mjs';
import { digest } from './release-writer/github.mjs';

const version = '13.9.1';
const sizes = '.file-size-baseline.json';
const generated = [sizes, 'CAPABILITIES.md', 'CHANGELOG.md'];
const outputs = [...generated, 'package.json', 'package-lock.json'];
const fragment = '---\ntype: fixed\n---\n\nRecord the second result.\n';
const row = '| Second result | result | src/example.ts | unreleased |\n';
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const files = (example, reader) => ({ 'src/example.ts': example, 'src/reader.ts': reader });
const source = (a, b) => files('// example\n'.repeat(a), '// reader\n'.repeat(b));
const addition = { '.changes/foo.md': fragment, '.capabilities/foo.md': row, ...source(611, 609) };

function write(root, changes) {
  for (const [name, bytes] of Object.entries(changes)) {
    const file = join(root, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, bytes);
  }
}

function main({ git, producer }, changes) {
  git(producer, 'checkout', '-B', 'main', 'origin/main');
  write(producer, changes);
  git(producer, 'add', '-A');
  git(producer, 'commit', '-m', 'Reviewed release inputs');
  git(producer, 'push', 'origin', 'main');
}

// Exercise the real preparation command on fixture files. Only the three
// checked-in generator modules run, never code from the proposal under review.
function prepare(f, edits = {}) {
  const { git, producer } = f;
  const dir = mkdtempSync(join(f.root, 'prepared-'));
  const base = f.get('refs/heads/main');
  git(producer, 'checkout', '-B', 'release/next', base);
  const actual = execFileSync(
    process.execPath,
    ['scripts/release-prepare.mjs', '--date', '2026-11-28', '--notes-out', join(dir, 'notes.md')],
    { cwd: producer, env: {}, stdio: 'pipe', encoding: 'utf8' },
  );
  assert.equal(actual.trim(), version);
  write(producer, edits);
  git(producer, 'add', '-A');
  git(producer, 'commit', '-m', 'Prepare ' + version);
  git(producer, 'bundle', 'create', join(dir, 'release.bundle'), base + '..release/next');
  return { dir, base, head: git(producer, 'rev-parse', 'HEAD'), version };
}

function good(result) {
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

function open(t, oldEdits) {
  const f = fixture(t);
  mkdirSync(join(f.producer, 'scripts'));
  for (const file of ['changes.mjs', 'release-prepare.mjs', 'release-size-baseline.mjs']) {
    copyFileSync(new URL(file, import.meta.url), join(f.producer, 'scripts', file));
  }
  const pkg = { name: 'fixture-agent', version: '13.9.0' };
  main(f, {
    ...source(631, 623),
    'package-lock.json': json({ ...pkg, lockfileVersion: 3, packages: { '': pkg } }),
    'CHANGELOG.md': '# Changelog\n\n## [13.9.0] - 2026-11-27\n\nPrior release.\n',
    'CAPABILITIES.md': '| Use | Symbol | Path | Since |\n| --- | --- | --- | --- |\n',
    [sizes]: json({ files: files(650, 640) }),
    '.changes/first.md': '---\ntype: fixed\n---\n\nRecord the first result.\n',
    '.capabilities/first.md': '| First result | read | src/reader.ts | unreleased |\n',
  });
  const original = prepare(f, oldEdits);
  const first = f.writer(original);
  good(first.plan());
  good(first.apply());
  assert.equal(f.get(f.ref), original.head);
  assert.equal(f.api({}).open.number, 101);
  f.clearWrites();
  return { ...f, old: original.head, oldBase: original.base };
}

function conflicts(f, input) {
  // git merge-tree returns status 1 and the real path set for a conflicted merge.
  assert.throws(
    () =>
      f.git(
        f.producer,
        'merge-tree',
        '--write-tree',
        '--no-messages',
        '--name-only',
        input.head,
        f.old,
      ),
    (error) => {
      assert.equal(error.status, 1);
      const [tree, ...paths] = error.stdout.trim().split('\n');
      assert.match(tree, /^[0-9a-f]{40}$/);
      assert.deepEqual(paths.sort(), generated);
      return true;
    },
  );
}

function dispatch(f, input, planner) {
  return f.writer(input, {
    GITHUB_EVENT_NAME: 'workflow_dispatch',
    GITHUB_RUN_ID: '52',
    APPROVED_PROPOSAL: f.artifact(planner, input.base),
  });
}

function retained(f, input) {
  const planner = f.writer(input);
  good(planner.plan());
  assert.equal(planner.output('retain'), 'true');
  assert.equal(planner.output('apply'), undefined);
  assert.equal(f.get(f.ref), f.old);
  assert.deepEqual(f.writes(), []);
  const path = join(planner.dir, 'intent.json');
  const bytes = readFileSync(path);
  assert.equal(planner.output('intent'), digest(bytes));
  const intent = JSON.parse(bytes);
  assert.equal(intent.bundleDigest, digest(readFileSync(join(planner.dir, 'proposal.bundle'))));
  assert.equal(intent.notesDigest, digest(readFileSync(join(input.dir, 'notes.md'))));
  return { planner, path, intent };
}

test('retains the same-version generated repair and advances only the exact approved merge graph', (t) => {
  const f = open(t);
  main(f, addition);
  const input = prepare(f);
  conflicts(f, input);
  const { planner, intent } = retained(f, input);
  assert.equal(intent.number, 101);
  assert.equal(intent.old, f.old);
  assert.equal(intent.prepared, input.head);
  assert.equal(intent.base, input.base);
  assert.equal(intent.version, version);
  const approved = dispatch(f, input, planner);
  good(approved.plan());
  assert.equal(approved.output('intent'), planner.output('intent'));
  assert.equal(approved.output('apply'), 'true');
  assert.deepEqual(f.writes(), []);
  const result = approved.apply();
  good(result);
  assert.match(result.stdout, /Acknowledged release ref advance/);
  assert.deepEqual(f.writes(), [['push']]);
  assert.equal(f.get(f.ref), intent.head);
  assert.equal(f.get('refs/heads/main'), input.base);
  const git = (...args) => f.git(f.remote, ...args);
  const blobs = (ref) => Object.fromEntries(outputs.map((path) => [path, f.get(ref + ':' + path)]));
  const { head } = intent.correction;
  assert.deepEqual(intent.correction, {
    kind: 'generated',
    oldBase: f.oldBase,
    added: 'foo.md',
    head,
    before: blobs(f.old),
    after: blobs(input.head),
  });
  for (const path of outputs)
    assert.equal(f.get(input.base + ':' + path), f.get(f.oldBase + ':' + path));
  for (const [ref, limits] of [
    [f.old, files(631, 623)],
    [input.head, files(611, 609)],
  ]) {
    assert.deepEqual(JSON.parse(git('show', ref + ':' + sizes)).files, limits);
  }
  assert.equal(git('show', '-s', '--format=%P', head), f.old);
  assert.deepEqual(git('diff', '--name-only', f.old, head).split('\n'), generated);
  assert.deepEqual(blobs(head), blobs(input.head));
  const [base, joined] = intent.orderedParents;
  assert.equal(base, input.base);
  const target = f.get(input.head + '^{tree}');
  assert.equal(intent.target, target);
  for (const [merge, left, right] of [
    [joined, input.head, head],
    [intent.head, base, joined],
  ]) {
    assert.equal(git('show', '-s', '--format=%P', merge), left + ' ' + right);
    assert.equal(f.get(merge + '^{tree}'), target);
    assert.equal(git('merge-tree', '--write-tree', left, right), target);
  }
  f.clearWrites();
  const replay = f.writer(input);
  good(replay.plan());
  assert.equal(replay.output('retain'), undefined);
  assert.equal(replay.output('apply'), undefined);
  assert.deepEqual(f.writes(), []);
});

function refused(f, planner, expected) {
  const result = planner.plan();
  assert.equal(result.status, 1, result.stderr || result.stdout);
  assert.match(result.stderr, expected);
  assert.equal(planner.output('retain'), undefined);
  assert.equal(planner.output('apply'), undefined);
  assert.equal(planner.output('intent'), undefined);
  assert.equal(f.get(f.ref), f.old);
  assert.deepEqual(f.writes(), []);
}

test('refuses altered generated outputs, unrelated proposal edits and a detached notes file', (t) => {
  const f = open(t);
  main(f, addition);
  const stale = (path) => f.git(f.remote, 'show', f.old + ':' + path) + '\n';
  const metadata = /match the generated outputs/;
  const paths = /Unexpected generated release paths/;
  for (const [path, bytes, expected] of [
    [
      'CHANGELOG.md',
      stale('CHANGELOG.md').replace('first result', 'forged result'),
      /match its generated notes/,
    ],
    ['CAPABILITIES.md', stale('CAPABILITIES.md').replace('First result', 'Forged row'), metadata],
    [sizes, json({ files: files(610, 609) }), metadata],
    ['source', 'Unrelated edit.\n', paths],
    ['.changes/foo.md', fragment, paths],
  ]) {
    const input = prepare(f, { [path]: bytes });
    conflicts(f, input);
    refused(f, f.writer(input), expected);
  }
  const input = prepare(f);
  write(input.dir, { 'notes.md': 'Different notes.\n' });
  refused(f, f.writer(input), /exact notes/);
});

test('matching alterations to both package locks still fail regeneration from the source', (t) => {
  const pkg = { name: 'fixture-agent', version };
  const altered = {
    'package-lock.json': json({ ...pkg, lockfileVersion: 3, packages: { '': pkg }, extra: true }),
  };
  const f = open(t, altered);
  main(f, addition);
  const input = prepare(f, altered);
  conflicts(f, input);
  refused(f, f.writer(input), /match the generated outputs/);
});

test('refuses missing or mismatched source evidence and changes to an earlier input', (t) => {
  const f = open(t);
  main(f, { ...source(611, 609), '.changes/foo.md': fragment });
  refused(f, f.writer(prepare(f)), /automatic merge conflicts/);
  main(f, { '.capabilities/other.md': row });
  const mismatched = prepare(f);
  conflicts(f, mismatched);
  refused(f, f.writer(mismatched), /matching additive fragment/);
  main(f, { '.changes/first.md': fragment });
  refused(f, f.writer(prepare(f)), /Earlier release inputs must be unchanged/);
});

test('rejects a regenerated limit above the old proposal even below the unchanged source cap', (t) => {
  const f = open(t);
  main(f, { ...addition, ...source(632, 609) });
  const input = prepare(f);
  conflicts(f, input);
  refused(f, f.writer(input), /earlier size limit cannot be relaxed/);
  // Even when both plans would compute the same limits, the source must stay pinned.
  main(f, { ...source(611, 609), [sizes]: json({ files: files(649, 640) }) });
  const changed = prepare(f);
  conflicts(f, changed);
  refused(f, f.writer(changed), /Release sources differ/);
});

test('dispatch independently reconstructs the source and output evidence in the retained intent', (t) => {
  const f = open(t);
  main(f, addition);
  const input = prepare(f);
  const { planner, path, intent } = retained(f, input);
  // The fixture authenticates a fresh archive for each alteration. Its digest
  // alone cannot establish that the correction follows from either source.
  for (const side of ['before', 'after']) {
    const changed = structuredClone(intent);
    delete changed.correction[side][sizes];
    writeFileSync(path, JSON.stringify(changed) + '\n');
    refused(f, dispatch(f, input, planner), /coordinates differ/);
  }
  delete intent.correction;
  writeFileSync(path, JSON.stringify(intent) + '\n');
  refused(f, dispatch(f, input, planner), /does not join the authorized prior proposal/);
});
