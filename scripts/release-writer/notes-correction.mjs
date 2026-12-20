import { generatedCorrection } from './generated-correction.mjs';
import { incVersion, parseFragment, renderEntryBody, requiredBump } from '../changes.mjs';
import {
  ancestor,
  changelogCorrection,
  generatedPaths,
  metadataCorrection,
  git,
  gitText,
  isOid,
  mergeConflictPaths,
  parents,
} from './git.mjs';
import { releaseHeadingDate } from './heading-date.mjs';

const changelog = 'CHANGELOG.md';
const packageFiles = ['package.json', 'package-lock.json'];
const fragmentPath = /^\.changes\/[A-Za-z0-9][A-Za-z0-9_-]*\.md$/;
const writerPath =
  /^(scripts\/release-writer\/[A-Za-z0-9_.-]+|scripts\/release-route-[A-Za-z0-9-]+\.test\.mjs|test\/docs\/release-route\.test\.ts)$/;
const failure = 'The automatic merge conflicts or differs from the prepared tree';
const lines = (text) => (text === '' ? [] : text.split('\n'));
const changed = (left, right) => lines(git('diff', '--no-renames', '--name-only', left, right));
const status = (left, right) => lines(git('diff', '--no-renames', '--name-status', left, right));
const file = (oid, path) => gitText('show', oid + ':' + path);
const manifest = (oid) => JSON.parse(file(oid, 'package.json'));

function blob(oid, path) {
  const row = git('ls-tree', oid, '--', path);
  const match = /^100644 blob ([a-f0-9]{40})\t(.+)$/.exec(row);
  if (match?.[2] !== path) throw new Error('Expected an ordinary release input file');
  return match[1];
}

function consumed(oid) {
  const files = lines(git('ls-tree', '--name-only', oid + ':.changes'))
    .filter((name) => name.endsWith('.md') && name !== 'README.md')
    .sort()
    .map((name) => '.changes/' + name);
  if (!files.length || files.some((path) => !fragmentPath.test(path))) {
    throw new Error('Expected ordinary consumed release fragments');
  }
  for (const path of files) blob(oid, path);
  return files;
}

function generatedNotes(base, proposal, paths, version, date) {
  const fragments = paths.map((path) => parseFragment(path, file(base, path)));
  const bump = requiredBump(fragments);
  if (!bump || incVersion(manifest(base).version, bump) !== version) {
    throw new Error('The source fragments do not reproduce the exact stable release version');
  }
  const body = renderEntryBody(fragments);
  const source = file(base, changelog);
  const at = source.search(/^## \[/m);
  if (
    at < 0 ||
    source.includes('## [' + version + ']') ||
    file(proposal, changelog) !==
      source.slice(0, at) +
        '## [' +
        version +
        '] - ' +
        date +
        '\n\n' +
        body +
        '\n\n' +
        source.slice(at)
  ) {
    throw new Error('The proposal does not match its generated notes');
  }
  return body + '\n';
}

function expectedCorrection({ base, old, prepared, version }, notes) {
  const [oldBase, ...extra] = parents(old);
  if (
    !isOid(oldBase) ||
    extra.length ||
    !ancestor(oldBase, base) ||
    git('merge-base', '--all', prepared, old) !== oldBase ||
    parents(prepared).join(' ') !== base
  ) {
    throw new Error('Notes recovery requires an ordinary and uniquely based prior proposal');
  }

  const sourceChanges = changed(oldBase, base);
  const candidates = sourceChanges.filter((path) => fragmentPath.test(path));
  const [fragment] = candidates;
  if (
    candidates.length !== 1 ||
    sourceChanges.some((path) => path !== fragment && !writerPath.test(path))
  ) {
    throw new Error(
      'Notes recovery requires one reviewed fragment amendment and only writer base changes',
    );
  }
  const corrections = lines(
    git(
      'log',
      '--first-parent',
      '--max-count=2',
      '--format=%H',
      oldBase + '..' + base,
      '--',
      fragment,
    ),
  );
  const [source] = corrections;
  const sourceParents = source ? parents(source) : [];
  if (
    corrections.length !== 1 ||
    sourceParents.length !== 1 ||
    changed(sourceParents[0], source).join('\n') !== fragment
  ) {
    throw new Error(
      'Notes recovery requires one reviewed fragment amendment in ordinary main history',
    );
  }

  const oldPaths = consumed(oldBase);
  const newPaths = consumed(base);
  const expected = [changelog, ...packageFiles]
    .map((path) => 'M\t' + path)
    .concat(oldPaths.map((path) => 'D\t' + path))
    .sort()
    .join('\n');
  if (
    !oldPaths.includes(fragment) ||
    newPaths.join('\n') !== oldPaths.join('\n') ||
    status(oldBase, old).sort().join('\n') !== expected ||
    status(base, prepared).sort().join('\n') !== expected ||
    packageFiles.some((path) => blob(old, path) !== blob(prepared, path)) ||
    manifest(old).version !== version ||
    manifest(prepared).version !== version
  ) {
    throw new Error(
      'Notes recovery requires identical non-changelog release outputs and consumed paths',
    );
  }
  const date = releaseHeadingDate(file(old, changelog), version);
  const oldNotes = generatedNotes(oldBase, old, oldPaths, version, date);
  const newNotes = generatedNotes(base, prepared, newPaths, version, date);
  if (oldNotes === newNotes || newNotes !== notes) {
    throw new Error(
      'The prepared bundle does not match its generated notes and exact notes artifact',
    );
  }
  return {
    source,
    fragment,
    fragmentBefore: blob(oldBase, fragment),
    fragmentAfter: blob(base, fragment),
    changelogBefore: blob(old, changelog),
    changelogAfter: blob(prepared, changelog),
  };
}

function generatedConflict(plan) {
  return (
    mergeConflictPaths(plan.prepared, plan.old)?.sort().join('\n') === generatedPaths.join('\n')
  );
}

/** The single amended note and the additive generated trio have distinct proofs. */
export function planNotesCorrection(plan, notes) {
  if (generatedConflict(plan)) {
    const coordinates = generatedCorrection(plan, notes, generatedNotes);
    return { ...coordinates, head: metadataCorrection(plan.old, coordinates.after) };
  }
  if (mergeConflictPaths(plan.prepared, plan.old)?.join('\n') !== changelog) return null;
  try {
    const coordinates = expectedCorrection(plan, notes);
    return { ...coordinates, head: changelogCorrection(plan.old, coordinates.changelogAfter) };
  } catch (error) {
    throw new Error(failure + '; ' + error.message, { cause: error });
  }
}

/** Check the same facts on the imported authenticated plan without creating a commit. */
export function verifyNotesCorrection(plan, notes) {
  if (plan.correction == null) return;
  const { head, ...coords } = plan.correction;
  const generated = coords.kind === 'generated';
  const expected = generated
    ? generatedCorrection(plan, notes, generatedNotes)
    : expectedCorrection(plan, notes);
  if (
    !isOid(head) ||
    plan.number === null ||
    plan.landing !== null ||
    (generated
      ? !generatedConflict(plan)
      : mergeConflictPaths(plan.prepared, plan.old)?.join('\n') !== changelog) ||
    JSON.stringify(expected) !== JSON.stringify(coords)
  ) {
    throw new Error('The authorized notes correction or fragment coordinates differ');
  }
}
