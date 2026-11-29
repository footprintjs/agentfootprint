import { stagedPublish } from './publish-test-fixture.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  chmodSync,
  rmSync,
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  mkdtempSync,
  copyFileSync,
  readdirSync,
} from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import * as changes from './changes.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const workflow = readFileSync(path.join(ROOT, '.github/workflows/publish.yml'), 'utf8');
const active = (text) =>
  text
    .split('\n')
    .filter((line) => !line.trimStart().startsWith('#'))
    .join('\n')
    .replace(/\\\r?\n\s*/g, ' ');
function job(name) {
  const start = workflow.indexOf('\n  ' + name + ':\n');
  assert(start >= 0, 'existing ' + name + ' job missing');
  const after = workflow.slice(start + 1),
    end = after.slice(1).search(/\n  [a-z][a-z0-9-]*:\n/);
  return active(end < 0 ? after : after.slice(0, end + 1));
}
function preparation(t, label, args = []) {
  const parent = os.tmpdir();
  mkdirSync(parent, { recursive: true });
  const root = mkdtempSync(path.join(parent, 'release-' + label + '-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, 'scripts'));
  mkdirSync(path.join(root, '.changes'));
  for (const name of ['changes.mjs', 'release-prepare.mjs', 'release-size-baseline.mjs'])
    copyFileSync(path.join(ROOT, 'scripts', name), path.join(root, 'scripts', name));
  const fragment =
    '---\ntype: breaking\n---\nA synthetic breaking change.\n\nMigration: use the new synthetic contract.\n';
  writeFileSync(path.join(root, '.changes/change.md'), fragment);
  writeFileSync(
    path.join(root, 'package.json'),
    JSON.stringify({ name: 'agentfootprint', version: '13.2.0' }, null, 2) + '\n',
  );
  writeFileSync(
    path.join(root, 'package-lock.json'),
    JSON.stringify(
      {
        name: 'agentfootprint',
        version: '13.2.0',
        lockfileVersion: 3,
        packages: { '': { name: 'agentfootprint', version: '13.2.0' } },
      },
      null,
      2,
    ) + '\n',
  );
  writeFileSync(
    path.join(root, 'CHANGELOG.md'),
    '# Changelog\n\n## [13.2.0] - 2026-11-01\n\nPrevious synthetic release.\n',
  );
  const capabilities =
    '| Capability | Since |\n| --- | --- |\n| Synthetic next feature | unreleased |\n';
  writeFileSync(path.join(root, 'CAPABILITIES.md'), capabilities);
  // A size baseline with one loose entry, one tight, one for a file now small and one for a file gone.
  mkdirSync(path.join(root, 'src'));
  writeFileSync(path.join(root, 'src/loose.ts'), 'x\n'.repeat(650));
  writeFileSync(path.join(root, 'src/tight.ts'), 'x\n'.repeat(700) + 'unterminated');
  writeFileSync(path.join(root, 'src/small.ts'), 'x\n'.repeat(600));
  writeFileSync(
    path.join(root, '.file-size-baseline.json'),
    JSON.stringify(
      {
        files: { 'src/gone.ts': 800, 'src/loose.ts': 700, 'src/small.ts': 900, 'src/tight.ts': 701 },
        exclude: [],
      },
      null,
      2,
    ) + '\n',
  );
  // One file per waiting row (.capabilities/); the README there is the format doc, not a row.
  mkdirSync(path.join(root, '.capabilities'));
  writeFileSync(path.join(root, '.capabilities/README.md'), '# format\n');
  writeFileSync(path.join(root, '.capabilities/b-second.md'), '| Second waiting feature | `second` | `src/second.ts` | unreleased |\n');
  writeFileSync(path.join(root, '.capabilities/a-first.md'), '| First waiting feature | `first` | `src/first.ts` | unreleased |\n');
  const output = spawnSync(
    process.execPath,
    ['scripts/release-prepare.mjs', '--bump', 'major', '--date', '2026-11-04', ...args],
    {
      cwd: root,
      encoding: 'utf8',
      timeout: 10000,
      maxBuffer: 512 * 1024,
      env: { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', TZ: 'UTC' },
    },
  );
  assert.equal(output.error, undefined, 'preparation setup/timeout must not earn a product red');
  assert.equal(output.signal, null);
  assert.equal(output.status, 0, output.stderr);
  return {
    root,
    fragment,
    capabilities,
    output,
    read: (name) => readFileSync(path.join(root, name), 'utf8'),
  };
}
test('release route: positive: unprivileged preparation remains separate from the App writer', () => {
  assert(!/create-github-app-token@/.test(job('propose')));
  assert(/create-github-app-token@/.test(job('release-pr')));
  assert(/permission-contents:\s*write/.test(job('release-pr')));
  assert(/permission-pull-requests:\s*write/.test(job('release-pr')));
  assert(!/\bnpm\s+(?:ci|install|run)\b/.test(job('release-pr')));
});
test('release route: version-only preview uses the release bump without changing the tree', (t) => {
  const f = preparation(t, 'version-preview', ['--version-only']);
  assert.equal(f.output.stdout.trim(), '14.0.0');
  assert.equal(JSON.parse(f.read('package.json')).version, '13.2.0');
  assert(!f.read('CHANGELOG.md').includes('## [14.0.0]'));
  assert.deepEqual(readdirSync(path.join(f.root, '.changes')), ['change.md']);
});
test('release route: positive: final release consumes fragments and stamps the stable version', (t) => {
  const f = preparation(t, 'final-control');
  assert.equal(JSON.parse(f.read('package.json')).version, '14.0.0');
  assert.equal(JSON.parse(f.read('package-lock.json')).version, '14.0.0');
  assert.deepEqual(readdirSync(path.join(f.root, '.changes')), []);
  assert.equal(
    f.read('CAPABILITIES.md'),
    '| Capability | Since |\n| --- | --- |\n| First waiting feature | `first` | `src/first.ts` | 14.0.0 |\n' +
      '| Second waiting feature | `second` | `src/second.ts` | 14.0.0 |\n| Synthetic next feature | 14.0.0 |\n',
  );
  assert.deepEqual(readdirSync(path.join(f.root, '.capabilities')), ['README.md']);
  // The release writes each size entry down to the measured file and drops the stale ones.
  assert.deepEqual(JSON.parse(f.read('.file-size-baseline.json')), {
    files: { 'src/loose.ts': 650, 'src/tight.ts': 701 },
    exclude: [],
  });
  assert(f.read('CHANGELOG.md').includes('## [14.0.0] - 2026-11-04'));
});
test('release route: a waiting capability row is refused unless it is a table row ending in unreleased', async () => {
  const { parseCapabilityRows, foldCapabilities } = await import('./changes.mjs');
  const good = '| a thing | `sym` | `src/a.ts` | unreleased |';
  assert.deepEqual(parseCapabilityRows('.capabilities/a.md', good + '\n\n').rows, [good]);
  for (const bad of [
    '',
    'prose, not a row',
    '| a thing | `sym` | `src/a.ts` | 18.2.0 |',
    '| a thing | unreleased |',
    '|---|---|---|---|',
    good + '\nstray prose',
    '| a thing | `sym` | `src/a.ts` | extra | unreleased |',
    '| If you are about to build… | It is | Where | unreleased |',
  ])
    assert.throws(() => parseCapabilityRows('.capabilities/a.md', bad), /\.capabilities\/a\.md/, bad);
  // An escaped pipe inside a cell is not a cell boundary.
  const piped = '| `a \\| b` thing | `sym` | `src/a.ts` | unreleased |';
  assert.deepEqual(parseCapabilityRows('.capabilities/a.md', piped).rows, [piped]);
  // Only the Since cell is stamped, in a waiting row and in a row already in the table.
  assert.equal(
    foldCapabilities(
      '|---|\n| old unreleased words | unreleased |\n',
      [{ rows: ['| new unreleased words | `s` | `p` | unreleased |'] }],
      '2.0.0',
    ),
    '|---|\n| new unreleased words | `s` | `p` | 2.0.0 |\n| old unreleased words | 2.0.0 |\n',
  );
  // A Since cell that names several versions has only the word replaced.
  assert.equal(
    foldCapabilities('| x | 9.1.0, refusal unreleased |\n', [], '2.0.0'),
    '| x | 9.1.0, refusal 2.0.0 |\n',
  );
  // A row written into the table by hand is found by the same rule the release stamps with.
  const { handWrittenUnreleasedRows, addedHandWrittenRows } = await import('./changes.mjs');
  assert.deepEqual(
    handWrittenUnreleasedRows(
      'prose unreleased\n| x | unreleased |\n|y|9.1.0, more unreleased|\n| unreleased words | 1.0.0 |\n',
    ),
    ['| x | unreleased |', '|y|9.1.0, more unreleased|'],
  );
  // Only the rows a pull request adds are its to fix: one already on the base is not refused.
  assert.deepEqual(
    addedHandWrittenRows('| old | unreleased |\n| new | unreleased |\n', '| old | unreleased |\n'),
    ['| new | unreleased |'],
  );
  assert.deepEqual(addedHandWrittenRows('| old | unreleased |\n', '| old | unreleased |\n'), []);
  const { tightenedBaseline, lineCount } = await import('./release-size-baseline.mjs');
  assert.equal(lineCount(Buffer.from('')), 0);
  assert.equal(lineCount(Buffer.from('a\nb')), 2);
  const tight = JSON.stringify({ files: { 'src/a.ts': 700 }, exclude: [] }, null, 2) + '\n';
  assert.equal(tightenedBaseline(tight, () => 700), undefined, 'a tight baseline keeps its bytes');
  assert.equal(tightenedBaseline(tight, () => 750), undefined, 'an entry is never raised');
  // Rows wait but the index has no table: refuse, never drop them.
  assert.throws(() => foldCapabilities('# no table\n', [{ rows: [good] }], '1.0.0'), /no table/);
  // Nothing waiting: the index changes only where a row already said unreleased.
  assert.equal(foldCapabilities('prose unreleased\n| x | unreleased |\n', [], '1.0.0'), 'prose unreleased\n| x | 1.0.0 |\n');
});
test('release route: changes check refuses a hand-written row the pull request adds, and only that', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'release-rows-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = { PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', HOME: root, TZ: 'UTC' };
  const run = (command, args) =>
    spawnSync(command, args, { cwd: root, encoding: 'utf8', timeout: 10000, env });
  const git = (...args) => {
    const done = run('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args]);
    assert.equal(done.status, 0, done.stderr);
    return done.stdout.trim();
  };
  const check = (base) => run(process.execPath, ['scripts/changes.mjs', 'check', '--base', base]);
  mkdirSync(path.join(root, 'scripts'));
  copyFileSync(path.join(ROOT, 'scripts/changes.mjs'), path.join(root, 'scripts/changes.mjs'));
  writeFileSync(path.join(root, 'package.json'), '{"name":"agentfootprint","version":"1.0.0"}\n');
  // The base already holds one hand-written row: merged before the rule, not this pull request's.
  const table = '| what | it | where | since |\n|---|---|---|---|\n| old | `o` | `p` | unreleased |\n';
  writeFileSync(path.join(root, 'CAPABILITIES.md'), table);
  git('init', '-q');
  git('add', '-A');
  git('commit', '-q', '-m', 'base');
  const base = git('rev-parse', 'HEAD');
  writeFileSync(path.join(root, 'README.md'), 'a change that adds no row\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'no row');
  assert.equal(check(base).status, 0, check(base).stderr);
  writeFileSync(path.join(root, 'CAPABILITIES.md'), table + '| new | `n` | `p` | unreleased |\n');
  git('add', '-A');
  git('commit', '-q', '-m', 'adds a row by hand');
  const refused = check(base);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /adds 1 row\(s\) marked unreleased[\s\S]*\.capabilities\//);
  assert.match(refused.stderr, /\| new \|/);
  assert.doesNotMatch(refused.stderr, /\| old \|/);
  // The release's own bare check never refuses a row: it must pass on such a main.
  assert.equal(run(process.execPath, ['scripts/changes.mjs', 'check']).status, 0);
});
test('release route: release job refuses every force push spelling and force refspec', () => {
  const commands = job('release-pr');
  assert(
    !/\bgit[^\n]*\bpush[^\n]*(?:--force(?:-with-lease)?(?:[=\s]|$)|\s-f(?:\s|$)|\s\+\S+)/m.test(
      commands,
    ),
    'release-pr still rewrites a remote ref with force',
  );
});
test('release route: release job never invokes automatic PR merge', () => {
  assert(
    !/\bgh\s+pr\s+merge\b[^\n]*--auto\b/m.test(job('release-pr')),
    'release PR must wait for its exact-head verdict',
  );
});
function candidate(current, fragments, tags) {
  assert.equal(
    typeof changes.candidateVersion,
    'function',
    'candidate version function is missing',
  );
  return changes.candidateVersion(current, fragments, tags);
}
const fixed = () =>
  changes.parseFragment('.changes/fix.md', '---\ntype: fixed\n---\nA synthetic correction.\n');
const breaking = () =>
  changes.parseFragment(
    '.changes/break.md',
    '---\ntype: breaking\n---\nA synthetic break. Migration: use the new contract.\n',
  );
test('release route: dispatch exposes a boolean RC mode in the existing workflow', () => {
  const dispatch = active(
    workflow.slice(workflow.indexOf('  workflow_dispatch:'), workflow.indexOf('\n  release:\n')),
  );
  assert(/\n      rc:\n/.test(dispatch), 'dispatch has no RC input');
  assert(/rc:\n[^]*?type: boolean/.test(dispatch), 'RC dispatch must be boolean');
  assert(job('plan').includes('mode=rc'), 'plan has no separate RC mode');
});
test('release route: pure candidate version starts at rc.0 without changing source', () => {
  assert.equal(candidate('13.2.0', [fixed()], []), '13.2.1-rc.0');
});
test('release route: pure candidate version increments only the matching candidate tag cohort', () => {
  assert.equal(
    candidate('13.2.0', [fixed()], ['v13.2.1-rc.0', 'v13.2.1-rc.9', 'v14.0.0-rc.70']),
    '13.2.1-rc.10',
  );
});
test('release route: pure candidate version preserves the major floor implied by fragments', () => {
  assert.equal(candidate('13.2.0', [fixed(), breaking()], ['v14.0.0-rc.1']), '14.0.0-rc.2');
});
test('release route: pure candidate version refuses an empty fragment set', () => {
  assert.equal(
    typeof changes.candidateVersion,
    'function',
    'candidate version function is missing',
  );
  assert.throws(() => changes.candidateVersion('13.2.0', [], []), /no fragments/i);
});
test('release route: RC never reaches proposal or docs jobs and never invokes the preparer', () => {
  assert(/needs.plan.outputs.mode == 'propose'/.test(job('propose')));
  assert(
    /needs.plan.outputs.mode == 'propose'/.test(job('release-pr')),
    'RC must never enter the App proposal writer',
  );
  assert(
    /needs.plan.outputs.mode == 'publish'/.test(job('docs')),
    'RC must never deploy docs or re-dispatch',
  );
  assert(!/--rc\b/.test(job('propose')), 'RC must not use the committing preparer');
  assert(
    job('build').includes('jq --arg version "$VERSION"'),
    'RC package version must change only after the untouched-source gates',
  );
});
test('release route: publisher disables scripts and uses an explicit tag only for RC', () => {
  const publish = job('publish');
  assert(
    publish.includes('--ignore-scripts'),
    'archive publication must disable package lifecycle scripts',
  );
  assert(
    !publish.includes('NPM_TAG=latest'),
    'stable must retain implicit npm latest safety checks',
  );
  assert(
    publish.includes('verify.cjs" stage "$INCOMING_DIR/package.tgz" "$PWD"'),
    'publish classifies the inspected archive manifest',
  );
});

test('release route: pure candidate refuses ambiguous matching tags', () => {
  assert.throws(
    () => changes.candidateVersion('13.2.0', [fixed()], ['v13.2.1-rc.01']),
    /noncanonical/,
  );
  assert.throws(
    () => changes.candidateVersion('13.2.0', [fixed()], ['v13.2.1-rc.9007199254740992']),
    /noncanonical/,
  );
});
test('release route: candidate preserves raise-only explicit bump selection', () => {
  assert.equal(changes.candidateVersion('13.2.0', [fixed()], [], 'minor'), '13.3.0-rc.0');
  assert.throws(() => changes.candidateVersion('13.2.0', [breaking()], [], 'patch'), /floor/);
});

test('release route: actual publisher shell binds canonical RC package data to npm next', (t) => {
  const { r, args } = stagedPublish(t, '14.0.0-rc.10');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(args, [
    'publish',
    './package.tgz',
    '--ignore-scripts',
    '--provenance',
    '--access',
    'public',
    '--registry=https://registry.npmjs.org',
    '--tag',
    'next',
  ]);
});
test('release route: actual publisher shell preserves stable implicit latest and disables lifecycle scripts', (t) => {
  const { r, args } = stagedPublish(t, '13.2.0');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(args, [
    'publish',
    './package.tgz',
    '--ignore-scripts',
    '--provenance',
    '--access',
    'public',
    '--registry=https://registry.npmjs.org',
  ]);
});
for (const version of ['014.0.0', '14.0.0-rc.01', '14.0.0-beta.1', '14.0.0+build.1', 4]) {
  test('release route: publisher refuses unsupported package version ' + String(version), (t) => {
    const { r, args } = stagedPublish(t, version);
    assert.notEqual(r.status, 0);
    assert.deepEqual(args, []);
  });
}

test('release route: data-only candidate staging leaves lock and fragments unchanged', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'release-staging-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const pkg = path.join(root, 'package'),
    temp = path.join(root, 'runner');
  mkdirSync(pkg);
  mkdirSync(temp);
  mkdirSync(path.join(pkg, '.changes'));
  writeFileSync(
    path.join(pkg, 'package.json'),
    JSON.stringify({
      name: 'synthetic-package',
      version: '13.2.0',
      scripts: { version: 'exit 88' },
    }),
  );
  const lock = '{"version":"13.2.0","lockfileVersion":3}\n',
    fragment = 'original fragment bytes\n';
  writeFileSync(path.join(pkg, 'package-lock.json'), lock);
  writeFileSync(path.join(pkg, '.changes/change.md'), fragment);
  const build = job('build'),
    start = build.indexOf('      - name: Set only the staged candidate package version');
  assert(start >= 0);
  const rest = build.slice(start),
    end = rest.indexOf('\n      - ', 1),
    step = end < 0 ? rest : rest.slice(0, end);
  const marker = '        run: |\n',
    at = step.indexOf(marker);
  assert(at >= 0);
  const script = step
    .slice(at + marker.length)
    .split('\n')
    .map((l) => (l.startsWith('          ') ? l.slice(10) : l))
    .join('\n');
  const r = spawnSync(
    '/bin/bash',
    ['--noprofile', '--norc', '-e', '-o', 'pipefail', '-c', script],
    {
      cwd: pkg,
      encoding: 'utf8',
      timeout: 10000,
      maxBuffer: 512 * 1024,
      env: { PATH: '/usr/bin:/bin', VERSION: '14.0.0-rc.4', RUNNER_TEMP: temp },
    },
  );
  assert.equal(r.error, undefined);
  assert.equal(r.signal, null);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(
    JSON.parse(readFileSync(path.join(pkg, 'package.json'), 'utf8')).version,
    '14.0.0-rc.4',
  );
  assert.equal(readFileSync(path.join(pkg, 'package-lock.json'), 'utf8'), lock);
  assert.equal(readFileSync(path.join(pkg, '.changes/change.md'), 'utf8'), fragment);
});

for (const [staged, planned] of [
  ['14.0.0', '14.0.0-rc.0'],
  ['14.0.0-rc.0', '13.2.0'],
]) {
  test('release route: publisher refuses staged version different from plan ' + staged, (t) => {
    const { r, args } = stagedPublish(t, staged, planned);
    assert.notEqual(r.status, 0);
    assert.deepEqual(args, []);
  });
}
test('release route: OIDC publisher directly needs the plan version', () => {
  assert(/needs: \[plan, build, release\]/.test(job('publish')));
  assert(job('publish').includes('PLANNED_VERSION: ${{ needs.plan.outputs.version }}'));
});

for (const config of [
  null,
  false,
  '',
  {},
  { registry: 'http://127.0.0.1:9/evil/' },
  { 'https-proxy': 'http://127.0.0.1:9/' },
  { tag: 'latest' },
])
  test(
    'release route: publisher refuses every own publishConfig ' + JSON.stringify(config),
    (t) => {
      const { r, args } = stagedPublish(t, '14.0.0-rc.10', '14.0.0-rc.10', {
        publishConfig: config,
      });
      assert.notEqual(r.status, 0);
      assert.deepEqual(args, []);
    },
  );
test('release route: staged package identity is checked before npm receives publishing authority', (t) => {
  const { r, args } = stagedPublish(t, '14.0.0-rc.10', '14.0.0-rc.10', { name: 'other-package' });
  assert.notEqual(r.status, 0);
  assert.deepEqual(args, []);
});
test('release route: hostile lifecycle declarations cannot remove ignore-scripts from either native route', (t) => {
  for (const version of ['13.2.0', '14.0.0-rc.10']) {
    const scripts = { prepublishOnly: 'exit 91', publish: 'exit 92', postpublish: 'exit 93' };
    const { r, args } = stagedPublish(t, version, version, { scripts }, null, {
      name: 'agentfootprint',
      version: version.includes('-rc.') ? '13.2.0' : version,
      scripts,
    });
    assert.equal(r.status, 0, r.stderr);
    assert(args.includes('--ignore-scripts'));
  }
});

for (const version of ['13.2.0', '14.0.0-rc.10'])
  for (const [key, value] of [
    ['tag', 'latest'],
    ['scripts', { postinstall: 'exit 94' }],
    ['dependencies', { unreviewed: '9.0.0' }],
    ['bin', { tool: 'dist/other.js' }],
    ['dist', { tarball: 'unreviewed' }],
  ])
    test('publisher requires pinned-source equality for ' + version + ' ' + key, (t) => {
      const { r, args } = stagedPublish(t, version, version, { [key]: value });
      assert.equal(r.status, 1);
      assert.match(r.stdout, new RegExp('manifest-source:' + key));
      assert.deepEqual(args, []);
    });
test('publisher compares missing source keys separately from null and keeps object key order irrelevant', (t) => {
  const source = {
    name: 'agentfootprint',
    version: '13.2.0',
    scripts: { build: 'source' },
    dependencies: { b: '2', a: '1' },
  };
  const ok = stagedPublish(
    t,
    '14.0.0-rc.10',
    '14.0.0-rc.10',
    { dependencies: { a: '1', b: '2' }, scripts: { build: 'source' } },
    null,
    source,
  );
  assert.equal(ok.r.status, 0, ok.r.stderr);
  for (const changed of [
    { scripts: { build: 'source' } },
    { scripts: { build: 'source' }, dependencies: null },
  ]) {
    const bad = stagedPublish(t, '14.0.0-rc.10', '14.0.0-rc.10', changed, null, source);
    assert.equal(bad.r.status, 1);
    assert.match(bad.r.stdout, /manifest-source:dependencies/);
    assert.deepEqual(bad.args, []);
  }
});
test('publisher names the first differing key without echoing unknown raw names or values', (t) => {
  const marker = 'private-value\nmarker',
    key = 'unknown-key-' + marker;
  const bad = stagedPublish(t, '14.0.0-rc.10', '14.0.0-rc.10', { [key]: marker });
  assert.equal(bad.r.status, 1);
  assert.match(bad.r.stdout, /manifest-source:key-[a-f0-9]{12}/);
  assert(!bad.r.stdout.includes(marker));
  assert(!bad.r.stderr.includes(marker));
  assert.deepEqual(bad.args, []);
});
test('publisher source is fetched before artifact extraction at the native pinned SHA', () => {
  const publish = job('publish'),
    source = publish.indexOf('- name: Read the pinned source manifest');
  assert(source >= 0, 'missing trusted source read');
  assert(source < publish.indexOf('actions/download-artifact@'));
  assert(publish.includes('SOURCE_SHA: ${{ needs.plan.outputs.sha }}'));
  assert(publish.includes('SOURCE_MANIFEST: ${{ steps.source.outputs.manifest }}'));
  assert(publish.includes('repos/$REPO/contents/package.json?ref=$SOURCE_SHA'));
  assert.equal(
    (publish.match(/GH_TOKEN:/g) || []).length,
    1,
    'read credential is scoped to the source read step only',
  );
  assert(!/npm (ci|run)/.test(publish), 'no dependency execution in the OIDC job');
});
