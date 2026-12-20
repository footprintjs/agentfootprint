import { foldCapabilities, parseCapabilityRows } from '../changes.mjs';
import { lineCount, tightenedBaseline } from '../release-size-baseline.mjs';
import { ancestor, generatedPaths, git, gitText, isOid, parents } from './git.mjs';
import { releaseHeadingDate } from './heading-date.mjs';

const file = (oid, path) => gitText('show', oid + ':' + path);
const outputs = [...generatedPaths, 'package.json', 'package-lock.json'];

function blob(oid, path) {
  const row = git('ls-tree', oid, '--', path);
  const match = /^100644 blob ([a-f0-9]{40})\t(.+)$/.exec(row);
  if (match?.[2] !== path) throw new Error('Expected ordinary release metadata');
  return match[1];
}

function inputs(base, folder) {
  return git('ls-tree', '--name-only', base + ':' + folder)
    .split('\n')
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort()
    .map((name) => {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]*\.md$/.test(name))
        throw new Error('Unexpected release input');
      const path = folder + '/' + name;
      return { path, name, oid: blob(base, path) };
    });
}

function oneAddition(before, after) {
  const entries = new Map(after.map(({ name, oid }) => [name, oid]));
  for (const { name, oid } of before) {
    if (entries.get(name) !== oid) throw new Error('Earlier release inputs must be unchanged');
    entries.delete(name);
  }
  if (entries.size !== 1) throw new Error('Expected one additional release input');
  return [...entries.keys()][0];
}

function sizeReport(base) {
  const source = file(base, '.file-size-baseline.json');
  const tree = new Set(git('ls-tree', '-r', '--name-only', base, '--', 'src').split('\n'));
  const updated = tightenedBaseline(source, (path) => {
    if (!/^src\/[\w./-]+$/.test(path) || path.includes('..'))
      throw new Error('Unexpected size baseline path');
    if (!tree.has(path)) return undefined;
    blob(base, path);
    return lineCount(Buffer.from(file(base, path)));
  });
  return updated ?? source;
}

// Both proposals must be the ordinary, reproducible product of their own Git
// inputs. No checkout or candidate program is executed to determine those bytes.
function inspect(base, proposal, version, date, generatedNotes) {
  const changes = inputs(base, '.changes');
  const capabilities = inputs(base, '.capabilities');
  const paths = [...changes, ...capabilities].map(({ path }) => path);
  const expected = [...outputs.map((path) => 'M\t' + path), ...paths.map((p) => 'D\t' + p)];
  const actual = git('diff', '--no-renames', '--name-status', base, proposal).split('\n');
  if (actual.sort().join('\n') !== expected.sort().join('\n'))
    throw new Error('Unexpected generated release paths');
  const notes = generatedNotes(
    base,
    proposal,
    changes.map((x) => x.path),
    version,
    date,
  );
  const manifest = file(base, 'package.json');
  const lock = JSON.parse(file(base, 'package-lock.json'));
  const current = JSON.parse(manifest).version;
  if (lock.version !== current || (lock.packages?.[''] && lock.packages[''].version !== current))
    throw new Error('Release input versions differ');
  lock.version = version;
  if (lock.packages?.['']) lock.packages[''].version = version;
  const rows = capabilities.map(({ path }) => parseCapabilityRows(path, file(base, path)));
  const sizes = sizeReport(base);
  if (
    file(proposal, 'package.json') !==
      manifest.replace('"version": "' + current + '"', '"version": "' + version + '"') ||
    JSON.parse(file(proposal, 'package.json')).version !== version ||
    file(proposal, 'package-lock.json') !== JSON.stringify(lock, null, 2) + '\n' ||
    file(proposal, 'CAPABILITIES.md') !==
      foldCapabilities(file(base, 'CAPABILITIES.md'), rows, version) ||
    file(proposal, '.file-size-baseline.json') !== sizes
  )
    throw new Error('Release metadata must match the generated outputs');
  return {
    changes,
    capabilities,
    notes,
    sizes: JSON.parse(sizes).files,
    blobs: Object.fromEntries(outputs.map((path) => [path, blob(proposal, path)])),
  };
}

export function generatedCorrection({ base, prepared, old, version }, notes, generatedNotes) {
  const [oldBase, ...more] = parents(old);
  if (
    !isOid(oldBase) ||
    more.length ||
    !ancestor(oldBase, base) ||
    git('merge-base', '--all', prepared, old) !== oldBase ||
    parents(prepared).join(' ') !== base
  )
    throw new Error('Expected ordinary, uniquely based proposals');
  for (const path of outputs) {
    if (blob(base, path) !== blob(oldBase, path)) throw new Error('Release sources differ');
  }
  const date = releaseHeadingDate(file(old, 'CHANGELOG.md'), version);
  const prior = inspect(oldBase, old, version, date, generatedNotes);
  const next = inspect(base, prepared, version, date, generatedNotes);
  const added = oneAddition(prior.changes, next.changes);
  if (
    added !== oneAddition(prior.capabilities, next.capabilities) ||
    next.notes !== notes ||
    next.notes === prior.notes
  )
    throw new Error('Expected a matching additive fragment, capability and exact notes');
  for (const [path, cap] of Object.entries(next.sizes)) {
    if (!Object.hasOwn(prior.sizes, path) || cap > prior.sizes[path])
      throw new Error('An earlier size limit cannot be relaxed');
  }
  return { kind: 'generated', oldBase, added, before: prior.blobs, after: next.blobs };
}
