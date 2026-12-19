/** Install the same original CI archive in separate minimum and locked-version consumers. */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { getPublishedInputs, packedEnginePairs } from './publishedSetup.mjs';
import { publicProducerProbe } from './publicProducerProbe.mjs';

const readJson = async (path) => JSON.parse(await readFile(path, 'utf8'));
assert.equal(process.argv.length, 3, 'Supply the original source-candidate directory');
const directory = resolve(process.argv[2]);
const candidate = await readJson(join(directory, 'candidate.json'));
const inputs = getPublishedInputs(
  await readFile(join(directory, 'source-package.json'), 'utf8'),
  await readFile(join(directory, 'source-package-lock.json'), 'utf8'),
);
const source = inputs.manifest;
assert.equal(candidate.protocol, 'agentfootprint.source-candidate.v1');
assert.equal(candidate.archive.version, source.version);
assert.equal(candidate.source.manifestSha256, inputs.source.manifestSha256);
assert.equal(candidate.source.lockSha256, inputs.source.lockSha256);
const filename = candidate.archive.filename;
assert.equal(filename, basename(filename));
assert(filename.endsWith('.tgz'));
const archive = join(directory, filename);
const bytes = await readFile(archive);
assert.equal(createHash('sha256').update(bytes).digest('hex'), candidate.archive.sha256);
const agentIntegrity = 'sha512-' + createHash('sha512').update(bytes).digest('base64');

for (const pair of packedEnginePairs(inputs)) {
  const { footprintjs } = pair;
  const consumer = await mkdtemp(join(tmpdir(), 'af-engine-floor-'));
  try {
    await writeFile(
      join(consumer, 'package.json'),
      JSON.stringify({
        name: 'agentfootprint-engine-floor-smoke',
        private: true,
        dependencies: { agentfootprint: pathToFileURL(archive).href, ...pair },
      }),
    );
    const options = { cwd: consumer, env: { ...process.env, NODE_PATH: '' }, encoding: 'utf8' };
    execFileSync(
      'npm',
      [
        'install',
        '--ignore-scripts',
        '--strict-peer-deps',
        '--no-audit',
        '--no-fund',
        '--registry',
        'https://registry.npmjs.org',
      ],
      options,
    );
    const lock = await readJson(join(consumer, 'package-lock.json'));
    const direct = lock.packages[''].dependencies;
    assert.equal(Object.hasOwn(direct, 'foottrace'), Object.hasOwn(pair, 'foottrace'));
    const foottrace = pair.foottrace ?? lock.packages['node_modules/foottrace'].version;
    const reader = await realpath(join(consumer, 'node_modules/foottrace/package.json'));
    for (const owner of ['agentfootprint', 'footprintjs']) {
      const from = createRequire(join(consumer, 'node_modules', owner, 'package.json'));
      assert.equal(await realpath(from.resolve('foottrace/package.json')), reader);
    }
    execFileSync('npm', ['ls', 'foottrace', '--all'], options);
    for (const [name, version] of Object.entries({ agentfootprint: source.version, footprintjs, foottrace })) {
      const path = `node_modules/${name}`;
      assert.deepEqual(
        Object.keys(lock.packages).filter((key) => key.endsWith(path)),
        [path],
      );
      const installed = await readJson(join(consumer, path, 'package.json'));
      const row = lock.packages[path];
      assert.equal(row.version, version);
      assert.equal(installed.name, name);
      assert.equal(installed.version, version);
      if (name === 'agentfootprint') {
        assert.equal(row.integrity, agentIntegrity);
        assert.deepEqual(installed, source);
      } else {
        assert.equal(row.resolved, `https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`);
        assert.match(row.integrity, /^sha512-[A-Za-z0-9+/]{86}==$/);
        if (inputs.selected[name].version === version) {
          assert.equal(row.integrity, inputs.selected[name].integrity);
        }
        console.log(name, version, row.integrity);
      }
    }
    for (const format of ['cjs', 'esm']) {
      const probe = format === 'esm' ? 'probe.mjs' : 'probe.cjs';
      const loadAssert =
        format === 'cjs'
          ? "const assert = require('node:assert/strict');"
          : "import assert from 'node:assert/strict';";
      await writeFile(join(consumer, probe), loadAssert + publicProducerProbe(format));
      const output = execFileSync(process.execPath, [probe], options);
      const reports = output.split('\n').filter((line) => line.startsWith('af-public-producer '));
      assert.equal(reports.length, 1);
      const report = JSON.parse(reports[0].slice('af-public-producer '.length));
      assert.equal(report.format, format);
      assert.deepEqual(report.producer, {
        agentfootprintVersion: source.version,
        footprintjsVersion: footprintjs,
      });
    }
    console.log(
      `Packed CJS and ESM consumers (${pair.foottrace ? 'pinned' : 'default'}) ran and recorded on FootPrint ${footprintjs} + Foottrace ${foottrace}.`,
    );
  } finally {
    await rm(consumer, { recursive: true, force: true });
  }
}
