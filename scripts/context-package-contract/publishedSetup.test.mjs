import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { getPublishedInputs, packedEnginePairs, sourceProductionManifest, consumerProductionManifest } from './publishedSetup.mjs';

function fixture() {
  const manifest = {
    name: 'agentfootprint', version: '15.0.0-rc.0', type: 'commonjs',
    dependencies: { contextfootprint: '0.1.1', foottrace: '^3.4.0 || ^4.0.0', unrelated: '^7.1.0' },
    devDependencies: { footprintjs: '^14.11.0 || ^15.0.0 || ^16.0.0 || ^17.0.0', typescript: '~5.4.5' },
    peerDependencies: { footprintjs: '^14.11.0 || ^15.0.0 || ^16.0.0 || ^17.0.0', 'required-peer': '^4.0.0' },
    peerDependenciesMeta: { 'optional-peer': { optional: true } },
    optionalDependencies: { 'optional-library': '^3.0.0' },
    scripts: { build: 'original build' }, exports: { '.': './dist/index.js' },
  };
  const versions = { footprintjs: '17.0.0', foottrace: '4.0.0', contextfootprint: '0.1.1' };
  const packages = Object.fromEntries(Object.entries(versions).map(([name, version], i) => [
    `node_modules/${name}`,
    { version, resolved: `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`,
      integrity: `sha512-${Buffer.alloc(64, i + 1).toString('base64')}`,
      ...(name === 'footprintjs' ? { dev: true, peerDependencies: { foottrace: '^3.1.0 || ^4.0.0' } } : {}) },
  ]));
  const lock = { name: manifest.name, version: manifest.version, lockfileVersion: 3,
    packages: { '': structuredClone(manifest), ...packages } };
  return { manifest, lock };
}
const admit = ({ manifest, lock }) => getPublishedInputs(JSON.stringify(manifest), JSON.stringify(lock));
const artifact = () => ({ path: '/tmp/original source#15.tgz', sha256: 'a'.repeat(64), sourceVersion: '15.0.0-rc.0' });

function withTooling() {
  const { manifest, lock } = fixture();
  const row = (name, version, dependencies) => ({
    version, dev: true, dependencies,
    resolved: `https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${version}.tgz`,
    integrity: `sha512-${Buffer.alloc(64, 5).toString('base64')}`,
  });
  manifest.overrides = {
    eslint: { 'file-entry-cache@6': '8.0.0' },
    '@typescript-eslint/typescript-estree@8.71.2': { minimatch: '11.0.19' },
    typedoc: { 'minimatch@10': '6.2.3' },
    'googleapis-common@8.0.3': { gaxios: '7.3.1' },
  };
  Object.assign(lock.packages, {
    'node_modules/eslint': row('eslint', '8.57.1', { 'file-entry-cache': '^6.0.1' }),
    'node_modules/file-entry-cache': row('file-entry-cache', '8.0.0'),
    'node_modules/googleapis-common': row('googleapis-common', '8.0.3', { gaxios: '7.1.3' }),
    'node_modules/gaxios': row('gaxios', '7.3.1'),
    'node_modules/typedoc': row('typedoc', '0.28.20', { minimatch: '^10.2.5' }),
    'node_modules/typedoc/node_modules/minimatch': row('minimatch', '6.2.3'),
    'node_modules/@typescript-eslint/typescript-estree': row('@typescript-eslint/typescript-estree', '8.71.2', { minimatch: '^10.2.2' }),
    'node_modules/@typescript-eslint/typescript-estree/node_modules/minimatch': row('minimatch', '11.0.19'),
    'node_modules/minimatch': row('minimatch', '3.1.5'),
  });
  return { manifest, lock };
}

test('retains the reviewed dev tool pins in the source oracle only, with the same published package identities', () => {
  const f = withTooling(), held = admit(f), plain = admit(fixture());
  assert.deepEqual(held.manifest.overrides, f.manifest.overrides);
  assert.ok(Object.isFrozen(held.manifest.overrides.typedoc));
  assert.notEqual(held.source.manifestSha256, plain.source.manifestSha256);
  assert.deepEqual(held.selected, plain.selected);
  assert.deepEqual(sourceProductionManifest(held), sourceProductionManifest(plain));
  assert.deepEqual(consumerProductionManifest(held, artifact()), consumerProductionManifest(plain, artifact()));
});

for (const [name, mutate] of [
  ['empty overrides', (m) => { m.overrides = {}; }],
  ['partial overrides', (m) => { delete m.overrides.eslint; }],
  ['additional resolution', (m) => { m.resolutions = { minimatch: '11.0.19' }; }],
  ['extra engine pin', (m) => { m.overrides.footprintjs = '17.0.0'; }],
  ['nested reader pin', (m) => { m.overrides.typedoc.foottrace = '4.0.0'; }],
  ['context alias', (m) => { m.overrides['googleapis-common@8.0.3'].gaxios = 'npm:contextfootprint@0.1.1'; }],
  ['range replacing a pin', (m) => { m.overrides.eslint['file-entry-cache@6'] = '^8.0.0'; }],
  ['broader minimatch selection', (m) => { m.overrides.typedoc = { minimatch: '6.2.3' }; }],
  ['optional runtime parent', (m) => { m.optionalDependencies.eslint = '8.57.1'; }],
  ['transitive runtime parent', (_, p) => { p['node_modules/foottrace'].dependencies = { typedoc: '0.28.20' }; }],
  ['promoted engine edge', (_, p) => { p['node_modules/footprintjs'].dependencies = { minimatch: '^3.1.5' }; }],
  ['runtime peer alias', (m) => { m.peerDependencies.another = 'npm:gaxios@7.3.1'; }],
  ['runtime target in lock root', (_, p) => { p[''].dependencies.gaxios = '7.3.1'; }],
  ['non-dev parent', (_, p) => { delete p['node_modules/googleapis-common'].dev; }],
  ['non-dev child', (_, p) => { p['node_modules/file-entry-cache'].dev = false; }],
  ['dev and optional production child', (_, p) => { p['node_modules/gaxios'].devOptional = true; }],
  ['missing reviewed parent', (_, p) => { delete p['node_modules/typedoc']; }],
  ['different parent version', (_, p) => { p['node_modules/eslint'].version = '8.57.0'; }],
  ['missing parent declaration', (_, p) => { delete p['node_modules/googleapis-common'].dependencies.gaxios; }],
  ['changed parent declaration', (_, p) => { p['node_modules/typedoc'].dependencies.minimatch = '*'; }],
  ['wrong nested target', (_, p) => { p['node_modules/typedoc/node_modules/minimatch'].version = '10.2.6'; }],
  ['TypeDoc using the ESTree matcher without matchOne', (m, p) => {
    m.overrides.typedoc['minimatch@10'] = '11.0.19';
    p['node_modules/typedoc/node_modules/minimatch'] =
      p['node_modules/@typescript-eslint/typescript-estree/node_modules/minimatch'];
  }],
  ['missing nested target', (_, p) => { delete p['node_modules/typedoc/node_modules/minimatch']; }],
  ['nested matcher replacing the legacy root', (_, p) => {
    p['node_modules/minimatch'] = p['node_modules/typedoc/node_modules/minimatch'];
  }],
  ['alias of reviewed target', (_, p) => { p['node_modules/another'] = { ...p['node_modules/gaxios'], name: 'gaxios' }; }],
  ['shadowing nested target', (_, p) => {
    p['node_modules/googleapis-common/node_modules/gaxios'] = { ...p['node_modules/gaxios'], version: '7.1.3' };
  }],
  ['nested parent copy', (_, p) => { p['node_modules/other/node_modules/eslint'] = p['node_modules/eslint']; }],
  ['linked tool', (_, p) => { p['node_modules/gaxios'].link = true; }],
  ['tool aliased to a selected package', (_, p) => { p['node_modules/file-entry-cache'].name = 'foottrace'; }],
  ['non-registry tool source', (_, p) => { p['node_modules/typedoc'].resolved = 'file:other'; }],
]) {
  test(`refuses unreviewed development setup with ${name}`, () => {
    const { manifest, lock } = withTooling();
    mutate(manifest, lock.packages);
    assert.throws(() => admit({ manifest, lock }), TypeError);
  });
}

test('the packed consumers exercise all supported engine floors and the previous lock', () => {
  const read = (path) => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');
  const inputs = getPublishedInputs(read('package.json'), read('package-lock.json'));
  const { manifest, selected } = inputs;
  assert.equal(Object.hasOwn(sourceProductionManifest(inputs), 'overrides'), false);
  assert.equal(manifest.peerDependencies.footprintjs, '^14.11.0 || ^15.0.0 || ^16.0.0 || ^17.0.0');
  assert.equal(manifest.devDependencies.footprintjs, manifest.peerDependencies.footprintjs);
  assert.equal(selected.footprintjs.version, '17.0.0');
  assert.equal(manifest.dependencies.foottrace, '^3.4.0 || ^4.0.0');
  assert.equal(selected.foottrace.version, '4.0.0');
  assert.deepEqual(packedEnginePairs(inputs), [
    { footprintjs: '14.11.0', foottrace: '3.4.0' },
    { footprintjs: '15.0.0', foottrace: '3.4.0' },
    { footprintjs: '15.2.0', foottrace: '4.0.0' },
    { footprintjs: '16.0.0', foottrace: '4.0.0' },
    { footprintjs: '17.0.0', foottrace: '4.0.0' },
    { footprintjs: '14.11.0' },
    { footprintjs: '15.0.0' },
    { footprintjs: '15.2.0' },
    { footprintjs: '16.0.0' },
    { footprintjs: '17.0.0' },
  ]);
  const docs = JSON.parse(read('docs-next/package-lock.json')).packages;
  const docsRange = JSON.parse(read('docs-next/package.json')).dependencies.footprintjs;
  assert.equal(docsRange, '^17.0.0');
  assert.equal(docs[''].dependencies.footprintjs, docsRange);
  assert.equal(docs['node_modules/agentfootprint'].peerDependencies.footprintjs, manifest.peerDependencies.footprintjs);
  assert.equal(docs['node_modules/footprintjs'].version, selected.footprintjs.version);
  assert.equal(docs['node_modules/footprintjs'].integrity, selected.footprintjs.integrity);
  assert.equal(docs['node_modules/agentfootprint'].dependencies.foottrace, manifest.dependencies.foottrace);
  assert.equal(docs['node_modules/foottrace'].version, selected.foottrace.version);
  assert.equal(docs['node_modules/foottrace'].integrity, selected.foottrace.integrity);
  assert.equal(docs['node_modules/footprintjs'].peerDependencies.foottrace, selected.footprintjs.peerDependencies.foottrace);
});

test('refuses prerelease, narrowed or unreviewed engine ranges even when both documents agree', () => {
  for (const extra of ['15.0.0-rc.0', '^15.0.0-rc.0', '15.0.0-rc.1', '15.0.0', '^15.0.0', '^16.0.0', '^15.0.0 || ^16.0.0-rc.0', '^15.0.0 || ^16.0.0', '^15.0.0 || ^17.0.0', '^15.0.0 || ^16.0.0 || ^17.0.0-rc.0', '^15.0.0 || ^16.0.0 || ^18.0.0']) {
    const f = fixture();
    for (const pkg of [f.manifest, f.lock.packages['']]) {
      pkg.peerDependencies.footprintjs = pkg.devDependencies.footprintjs = '^14.11.0 || ' + extra;
    }
    assert.throws(() => admit(f), /engine range/);
  }
});

test('refuses the coherent previous engine 13 and Foottrace 2.0 cohort', () => {
  const f = fixture();
  for (const manifest of [f.manifest, f.lock.packages['']]) {
    manifest.dependencies.foottrace = '^2.0.0';
    manifest.peerDependencies.footprintjs = manifest.devDependencies.footprintjs = '^13.0.0';
  }
  for (const [name, version] of [['footprintjs', '13.0.0'], ['foottrace', '2.0.0']]) {
    const row = f.lock.packages[`node_modules/${name}`];
    row.version = version;
    row.resolved = `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`;
  }
  f.lock.packages['node_modules/footprintjs'].peerDependencies.foottrace = '^2.0.0';
  assert.throws(() => admit(f), TypeError);
});

test('refuses the previous engine 14.0 range, even with its original Foottrace peer ^2.1.0', () => {
  const f = fixture();
  for (const manifest of [f.manifest, f.lock.packages['']]) {
    manifest.peerDependencies.footprintjs = manifest.devDependencies.footprintjs = '^14.0.0';
  }
  const row = f.lock.packages['node_modules/footprintjs'];
  row.version = '14.0.0';
  row.resolved = 'https://registry.npmjs.org/footprintjs/-/footprintjs-14.0.0.tgz';
  row.peerDependencies.foottrace = '^2.1.0';
  assert.throws(() => admit(f), /engine range/);
});

test('refuses earlier Foottrace 2.0 even when its source ranges and engine peer agree', () => {
  const f = fixture();
  f.manifest.dependencies.foottrace = f.lock.packages[''].dependencies.foottrace = '^2.0.0';
  const row = f.lock.packages['node_modules/foottrace'];
  row.version = '2.0.0';
  row.resolved = 'https://registry.npmjs.org/foottrace/-/foottrace-2.0.0.tgz';
  f.lock.packages['node_modules/footprintjs'].peerDependencies.foottrace = '^2.0.0';
  assert.throws(() => admit(f), TypeError);
});

test('refuses prereleases and unselected stable archives including the older supported floor in the source lock', () => {
  for (const version of ['13.0.0', '14.0.0', '14.2.0', '14.3.0-rc.0', '14.3.0-rc.1', '14.3.0', '14.3.1', '14.6.0', '14.8.0-rc.0', '14.8.0', '14.8.1', '14.10.0', '14.10.1', '14.11.0-rc.0', '14.11.0', '14.11.1', '15.0.0-rc.0', '15.0.0', '15.0.1', '15.1.0', '15.2.0-rc.0', '15.2.0', '15.2.1', '16.0.0-rc.0', '16.0.0', '16.0.1', '17.0.0-rc.0', '17.0.1']) {
    const f = fixture(), row = f.lock.packages['node_modules/footprintjs'];
    row.version = version;
    row.resolved = `https://registry.npmjs.org/footprintjs/-/footprintjs-${version}.tgz`;
    assert.throws(() => admit(f), /footprintjs version/);
  }
});

test('refuses the prior reader range even when both source documents and locked reader agree', () => {
  const f = fixture();
  f.manifest.dependencies.foottrace = f.lock.packages[''].dependencies.foottrace = '^2.3.2';
  const row = f.lock.packages['node_modules/foottrace'];
  row.version = '2.3.2';
  row.resolved = 'https://registry.npmjs.org/foottrace/-/foottrace-2.3.2.tgz';
  assert.throws(() => admit(f), /foottrace range/);
});

test('the published proof requires its exact reader even when the version satisfies the public range', () => {
  for (const version of ['2.3.2', '3.1.0', '3.3.0', '3.3.1', '3.4.0-rc.0', '3.4.0', '3.4.1', '3.5.0', '4.0.0-rc.0', '4.0.1']) {
    const f = fixture(), row = f.lock.packages['node_modules/foottrace'];
    row.version = version;
    row.resolved = `https://registry.npmjs.org/foottrace/-/foottrace-${version}.tgz`;
    assert.throws(() => admit(f), /foottrace version/);
  }
});

test('the authored source version remains bound to the manifest, lock and original archive', () => {
  for (const version of ['14.10.0', '15.0.0', '15.0.1', '15.1.0-rc.2', '16.0.0']) {
    const f = fixture();
    f.manifest.version = f.lock.version = f.lock.packages[''].version = version;
    const inputs = admit(f);
    assert.equal(sourceProductionManifest(inputs).version, version);
    assert.equal(consumerProductionManifest(inputs, { ...artifact(), sourceVersion: version }).dependencies.agentfootprint, pathToFileURL(artifact().path).href);
    assert.throws(() => consumerProductionManifest(inputs, artifact()), /artifact version/);
  }
});

test('coherent source documents still refuse noncanonical and oversized versions', () => {
  for (const version of ['014.10.0', '14.10.00', '14.10.0\n', '15.0.0-rc.01', '9007199254740992.0.0']) {
    const f = fixture();
    f.manifest.version = f.lock.version = f.lock.packages[''].version = version;
    assert.throws(() => admit(f), /source identity/);
  }
});

test('keeps selected published records and original document identities, including the dev-only engine fact', () => {
  const f = fixture(), manifestText = JSON.stringify(f.manifest), lockText = JSON.stringify(f.lock);
  const held = getPublishedInputs(manifestText, lockText);
  assert.deepEqual(held.selected.footprintjs, f.lock.packages['node_modules/footprintjs']);
  assert.equal(held.selected.footprintjs.dev, true);
  assert.equal(held.source.manifestSha256, createHash('sha256').update(manifestText).digest('hex'));
  assert.equal(held.source.lockSha256, createHash('sha256').update(lockText).digest('hex'));
  assert.equal(held.policy.sourceDocuments, 'immutable-oracle');
  assert(Object.isFrozen(held.selected.foottrace));
});

test('promotes the required engine peer into a detached exact production setup without losing unrelated constraints', () => {
  const f = fixture(), before = JSON.stringify(f), held = admit(f);
  const temporary = sourceProductionManifest(held);
  assert.deepEqual(temporary.dependencies, { contextfootprint: '0.1.1', foottrace: '4.0.0', unrelated: '^7.1.0', footprintjs: '17.0.0' });
  assert.equal(Object.hasOwn(temporary, 'devDependencies'), false);
  assert.deepEqual(temporary.peerDependencies, f.manifest.peerDependencies);
  assert.deepEqual(temporary.optionalDependencies, f.manifest.optionalDependencies);
  assert.deepEqual(temporary.peerDependenciesMeta, f.manifest.peerDependenciesMeta);
  assert.deepEqual(temporary.exports, f.manifest.exports);
  assert.deepEqual(temporary.scripts, f.manifest.scripts);
  assert.equal(temporary.version, f.manifest.version);
  temporary.peerDependencies['required-peer'] = 'changed';
  assert.equal(held.manifest.peerDependencies['required-peer'], '^4.0.0');
  assert.equal(JSON.stringify(f), before);
});

test('uses a neutral consumer and original archive URL without relabel, alias, override or source self-reference', () => {
  const held = admit(fixture()), pack = artifact(), before = structuredClone(pack);
  const consumer = consumerProductionManifest(held, pack);
  assert.deepEqual(consumer, { name: 'agentfootprint-context-package-consumer', private: true, type: 'module',
    dependencies: { agentfootprint: pathToFileURL(pack.path).href, footprintjs: '17.0.0', foottrace: '4.0.0' } });
  assert.deepEqual(pack, before);
  assert.equal(Object.hasOwn(consumer, 'overrides'), false);
  assert.equal(Object.hasOwn(consumer, 'devDependencies'), false);
});

for (const [name, mutate] of [
  ['mismatched source version', (f) => { f.manifest.version = '15.0.0'; }],
  ['engine alias', (f) => { f.manifest.peerDependencies.footprintjs = 'npm:other@13.0.0'; }],
  ['broader engine range', (f) => { f.manifest.peerDependencies.footprintjs = '^12 || ^13'; }],
  ['old authored Foottrace range', (f) => {
    f.manifest.dependencies.foottrace = '^2.1.0';
    f.lock.packages[''].dependencies.foottrace = '^2.1.0';
  }],
  ['prior reader range', (f) => {
    f.manifest.dependencies.foottrace = f.lock.packages[''].dependencies.foottrace = '^3.4.0';
  }],
  ['prerelease reader range', (f) => {
    f.manifest.dependencies.foottrace = f.lock.packages[''].dependencies.foottrace = '^3.4.0 || ^4.0.0-rc.0';
  }],
  ['prior engine reader peer', (f) => {
    f.lock.packages['node_modules/footprintjs'].peerDependencies.foottrace = '^3.1.0';
  }],
  ['candidate engine reader peer', (f) => {
    f.lock.packages['node_modules/footprintjs'].peerDependencies.foottrace = '^3.1.0 || ^4.0.0-rc.0';
  }],
  ['context range', (f) => { f.manifest.dependencies.contextfootprint = '^0.1.1'; }],
  ['mismatched root lock', (f) => { f.lock.packages[''].dependencies.foottrace = '^1.0.0'; }],
  ['missing selected record', (f) => { delete f.lock.packages['node_modules/footprintjs']; }],
  ['previous selected Foottrace version', (f) => {
    const row = f.lock.packages['node_modules/foottrace'];
    row.version = '2.1.0';
    row.resolved = 'https://registry.npmjs.org/foottrace/-/foottrace-2.1.0.tgz';
  }],
  ['non-registry selected input', (f) => { f.lock.packages['node_modules/foottrace'].resolved = 'file:/tmp/foottrace.tgz'; }],
  ['malformed integrity', (f) => { f.lock.packages['node_modules/contextfootprint'].integrity = 'sha512-YQ=='; }],
  ['linked selected input', (f) => { f.lock.packages['node_modules/foottrace'].link = true; }],
  ['nested duplicate', (f) => { f.lock.packages['node_modules/other/node_modules/foottrace'] = { ...f.lock.packages['node_modules/foottrace'] }; }],
  ['optional selected input', (f) => { f.manifest.optionalDependencies.footprintjs = '14.11.0'; }],
  ['previous dual-major reader range on the locked engine', (f) => {
    f.lock.packages['node_modules/footprintjs'].peerDependencies.foottrace = '^2.3.1 || ^3.1.0';
  }],
  ['previous published engine peer on the current engine', (f) => {
    f.lock.packages['node_modules/footprintjs'].peerDependencies.foottrace = '^2.3.1';
  }],
  ['optional engine peer', (f) => { f.manifest.peerDependenciesMeta.footprintjs = { optional: true }; }],
  ['override', (f) => { f.manifest.overrides = { foottrace: '2.1.0' }; }],
  ['substituting the source range for the engine peer range', (f) => {
    f.lock.packages['node_modules/footprintjs'].peerDependencies.foottrace = f.manifest.dependencies.foottrace;
  }],
]) {
  test(`refuses ${name} rather than manufacture a supported input`, () => {
    const f = fixture(); mutate(f);
    assert.throws(() => admit(f), TypeError);
  });
}

test('refuses malformed document roots and absent source shapes', () => {
  const f = fixture();
  for (const bad of [null, Buffer.from('{}'), 'null', '[]', '{', '{}']) {
    assert.throws(() => getPublishedInputs(bad, JSON.stringify(f.lock)), TypeError);
    assert.throws(() => getPublishedInputs(JSON.stringify(f.manifest), bad), TypeError);
  }
});

test('preserves own JSON keys without changing output prototypes', () => {
  const f = fixture();
  f.manifest.extra = JSON.parse('{"__proto__":{"kept":true},"constructor":"own"}');
  const temporary = sourceProductionManifest(admit(f));
  assert.equal(Object.getPrototypeOf(temporary), Object.prototype);
  assert.equal(Object.hasOwn(temporary.extra, '__proto__'), true);
  assert.deepEqual(temporary.extra.__proto__, { kept: true });
  assert.equal(temporary.extra.constructor, 'own');
});

test('refuses wrong archive identity, malformed paths/digest and accessor data before calling getters', () => {
  const held = admit(fixture());
  for (const patch of [
    { sourceVersion: '14.9.2' }, { sha256: 'short' }, { path: 'relative.tgz' },
    { path: 'file:///tmp/source.tgz' }, { path: '/tmp/source\0.tgz' }, { path: '/tmp/source.zip' },
  ]) assert.throws(() => consumerProductionManifest(held, { ...artifact(), ...patch }), TypeError);
  let reads = 0;
  const hostile = { ...artifact(), get sourceVersion() { reads++; throw new Error('unread'); } };
  assert.throws(() => consumerProductionManifest(held, hostile), TypeError);
  assert.equal(reads, 0);
});
