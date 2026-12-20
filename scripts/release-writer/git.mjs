import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

export const releaseRef = 'refs/heads/release/next';
export const preparedRef = 'refs/heads/release/next';
export const planRef = 'refs/heads/release-writer-plan';
const importedRef = 'refs/release-writer/imported';
export const zero = '0'.repeat(40);
export const isOid = (value) => typeof value === 'string' && /^[0-9a-f]{40}$/.test(value);
const baseEnv = {
  GIT_NO_REPLACE_OBJECTS: '1',
  GIT_TERMINAL_PROMPT: '0',
  GIT_AUTHOR_NAME: 'github-actions[bot]',
  GIT_AUTHOR_EMAIL: '41898283+github-actions[bot]@users.noreply.github.com',
  GIT_COMMITTER_NAME: 'github-actions[bot]',
  GIT_COMMITTER_EMAIL: '41898283+github-actions[bot]@users.noreply.github.com',
};

function gitResult(args, env = {}, withAuth = false) {
  const { PROPOSAL_APP_TOKEN: appToken, ...readEnvironment } = process.env;
  const authentication = withAuth
    ? ['-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential']
    : [];
  const result = spawnSync('git', [...authentication, ...args], {
    env: { ...readEnvironment, ...baseEnv, ...env, ...(withAuth && { GH_TOKEN: appToken }) },
    encoding: 'utf8',
    timeout: 120_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (result.error || result.signal)
    throw new Error('Git command interrupted; inspect the exact remote ref before continuing');
  return result;
}
export function git(...args) {
  const result = gitResult(args);
  if (result.status !== 0) throw new Error('Git ' + args[0] + ' failed');
  return result.stdout.trim();
}
export function gitText(...args) {
  const result = gitResult(args);
  if (result.status !== 0) throw new Error('Git ' + args[0] + ' failed');
  return result.stdout;
}
export function remoteRefs() {
  // Keep the expected old ref separate from the remote advertisement seen at push.
  const rows = git('ls-remote', '--heads', 'origin', 'refs/heads/main', releaseRef)
    .split('\n')
    .filter(Boolean);
  const parsed = new Map();
  for (const line of rows) {
    const [oid, ref, ...extra] = line.split('\t');
    if (
      !isOid(oid) ||
      extra.length ||
      !['refs/heads/main', releaseRef].includes(ref) ||
      parsed.has(ref)
    ) {
      throw new Error('Unexpected remote ref response');
    }
    parsed.set(ref, oid);
  }
  const main = parsed.get('refs/heads/main');
  if (!main) throw new Error('Remote main is unavailable');
  return { main, old: parsed.get(releaseRef) ?? zero };
}
const ref = (name) => git('rev-parse', '--verify', name);
export const tree = (oid) => ref(oid + '^{tree}');
export const parents = (oid) => git('show', '-s', '--format=%P', oid).split(' ').filter(Boolean);
export function ancestor(old, head) {
  const status = gitResult(['merge-base', '--is-ancestor', old, head]).status;
  if (status > 1) throw new Error('Could not establish complete ancestry');
  return status === 0;
}
export function mergeTree(left, right) {
  const result = gitResult(['merge-tree', '--write-tree', left, right]);
  const output = result.stdout.trim();
  return result.status === 0 && isOid(output) ? output : null;
}
export function mergeConflictPaths(left, right) {
  const result = gitResult([
    'merge-tree',
    '--write-tree',
    '--name-only',
    '--no-messages',
    left,
    right,
  ]);
  const [oid, ...paths] = result.stdout.trim().split('\n');
  return result.status === 1 && isOid(oid) && paths.length > 0 ? paths : null;
}

export const generatedPaths = Object.freeze([
  '.file-size-baseline.json',
  'CAPABILITIES.md',
  'CHANGELOG.md',
]);

/** Prepare an ordinary commit on the old proposal without touching a ref or checkout. */
export function changelogCorrection(old, blob) {
  return correctionCommit(old, ['CHANGELOG.md'], { 'CHANGELOG.md': blob });
}

export function metadataCorrection(old, blobs) {
  return correctionCommit(old, generatedPaths, blobs);
}

function correctionCommit(old, paths, blobs) {
  const directory = mkdtempSync(join(tmpdir(), 'release-writer-index-'));
  try {
    const env = { GIT_INDEX_FILE: join(directory, 'index') };
    if (gitResult(['read-tree', old], env).status !== 0)
      throw new Error('Could not read the old proposal');
    for (const path of paths) {
      const blob = blobs[path];
      if (
        !isOid(blob) ||
        gitResult(['update-index', '--cacheinfo', '100644,' + blob + ',' + path], env).status !== 0
      )
        throw new Error('Could not prepare the metadata correction');
    }
    const written = gitResult(['write-tree'], env);
    const tree = written.stdout.trim();
    if (written.status !== 0 || !isOid(tree))
      throw new Error('Could not prepare the metadata correction tree');
    const title =
      paths === generatedPaths
        ? 'Refresh verified release metadata'
        : 'Correct the verified release changelog';
    return git('commit-tree', tree, '-p', old, '-m', title);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

function requireMerge(left, right, expected) {
  if (mergeTree(left, right) !== expected)
    throw new Error('The automatic merge conflicts or differs from the prepared tree');
}
function recordMerge(left, right, expected, message) {
  requireMerge(left, right, expected);
  return git('commit-tree', expected, '-p', left, '-p', right, '-m', message);
}
function exactParents(oid, expected) {
  return parents(oid).join(' ') === expected.join(' ');
}
function resolveBundle(path, inputRef, oid) {
  git('bundle', 'verify', path);
  const rows = git('bundle', 'list-heads', path).split('\n');
  if (rows.length !== 1 || !rows[0].endsWith(' ' + inputRef))
    throw new Error('Expected one exact bundle ref');
  const head = rows[0].split(' ')[0];
  if (!isOid(head) || rows[0] !== head + ' ' + inputRef || (oid && head !== oid)) {
    throw new Error('Bundle does not contain the authorized head');
  }
  git('fetch', '--no-tags', '--no-write-fetch-head', path, inputRef + ':' + importedRef);
  if (ref(importedRef) !== head || ref(importedRef + '^{commit}') !== head) {
    throw new Error('Imported bundle head is not the exact planned commit');
  }
  return head;
}
export function preparedCommit(path, base) {
  const prepared = resolveBundle(path, preparedRef);
  if (!exactParents(prepared, [base]))
    throw new Error('The release bundle must be one ordinary commit on pinned main');
  return prepared;
}
export function captureCandidate(path, plan) {
  git('update-ref', planRef, plan.head);
  git('bundle', 'create', path, planRef, '^' + plan.base);
}
export function importCandidate(path, plan) {
  return resolveBundle(path, planRef, plan.head);
}

export function proposeGraph(base, prepared, old, landing = null, correction = null) {
  const target = tree(prepared);
  if (old === zero || ancestor(old, base)) return prepared;
  const prior = landing
    ? recordMerge(landing, old, tree(landing), 'Link the verified squash to its proposal')
    : correction?.head ?? old;
  if (landing && git('merge-base', '--all', prepared, prior) !== landing) {
    throw new Error('The verified squash is not the sole common base');
  }
  const joined = recordMerge(
    prepared,
    prior,
    target,
    'Join the exact prepared and prior proposals',
  );
  return recordMerge(base, joined, target, 'Keep the release proposal on pinned main');
}

export function verifyGraph(plan) {
  const { base, head, prepared, old, landing, target, orderedParents, correction } = plan;
  if (
    !exactParents(head, orderedParents) ||
    !exactParents(prepared, [base]) ||
    tree(prepared) !== target ||
    tree(head) !== target
  ) {
    throw new Error('Prepared commit, ordered parents or candidate tree differs');
  }
  if (old === zero || ancestor(old, base)) {
    if (head !== prepared || correction != null)
      throw new Error('Expected the ordinary prepared commit');
    return;
  }
  const [first, joined] = parents(head);
  const [original, prior] = parents(joined ?? head);
  if (
    first !== base ||
    !joined ||
    original !== prepared ||
    !prior ||
    !exactParents(joined, [prepared, prior]) ||
    !exactParents(head, [base, joined]) ||
    tree(joined) !== target
  ) {
    throw new Error('Unrecognized release merge graph');
  }
  if (landing) {
    if (
      !exactParents(prior, [landing, old]) ||
      tree(prior) !== tree(landing) ||
      git('merge-base', '--all', prepared, prior) !== landing
    ) {
      throw new Error('Unrecognized verified squash anchor');
    }
    requireMerge(landing, old, tree(landing));
  } else if (correction != null) {
    const paths = correction.kind === 'generated' ? generatedPaths : ['CHANGELOG.md'];
    if (
      prior !== correction.head ||
      !exactParents(prior, [old]) ||
      git('diff', '--no-renames', '--name-only', old, prior).split('\n').sort().join('\n') !==
        paths.join('\n') ||
      paths.some(
        (path) => git('ls-tree', prior, '--', path) !== git('ls-tree', prepared, '--', path),
      )
    ) {
      throw new Error('The proposed correction is not the exact ordinary metadata-only commit');
    }
  } else if (prior !== old) {
    throw new Error('Candidate does not join the authorized prior proposal');
  }
  requireMerge(prepared, prior, target);
  requireMerge(base, joined, target);
}

export function verifyLandedTree(base, old, landing) {
  if (parents(landing).length !== 1 || !ancestor(landing, base) || tree(landing) !== tree(old)) {
    throw new Error('Prior proposal lacks an exact one-parent main squash');
  }
}

export function reusableHead(base, head, target) {
  if (tree(head) !== target) return false;
  const orderedParents = parents(head);
  if (orderedParents.join(' ') === base) return true;
  const [first, joined] = orderedParents;
  if (first !== base || !joined) return false;
  const [prepared, old] = parents(joined);
  if (!prepared || !old) return false;
  try {
    verifyGraph({ base, head, target, orderedParents, prepared, old, landing: null });
    return true;
  } catch {
    return false;
  }
}

const hook =
  '#!/bin/sh\n' +
  String.raw`set -eu
[ "$1" = origin ]
IFS=' ' read -r local new destination old extra
[ -z "$extra" ] && [ "$new" = "$RELEASE_NEW" ] && [ "$destination" = "$RELEASE_DEST" ] &&
  [ "$old" = "$RELEASE_OLD" ] || exit 1
if IFS= read -r extra; then exit 1; fi
`;

export function pushExact(plan) {
  const { old, head } = plan;
  if (old === head || (old !== zero && !ancestor(old, head)))
    throw new Error('Expected a genuine fast-forward');
  const hooks = mkdtempSync(join(tmpdir(), 'release-writer-hooks-'));
  try {
    writeFileSync(join(hooks, 'pre-push'), hook, { mode: 0o700 });
    const push = gitResult(
      [
        '-c',
        'core.hooksPath=' + hooks,
        'push',
        '--porcelain',
        '--no-follow-tags',
        'origin',
        head + ':' + releaseRef,
      ],
      { RELEASE_DEST: releaseRef, RELEASE_OLD: old, RELEASE_NEW: head },
      true,
    );
    const rows = push.stdout.split('\n').filter((line) => line.includes('\t'));
    const code = old === zero ? '*\t' : ' \t';
    if (push.status !== 0 || rows.length !== 1 || !rows[0].startsWith(code)) {
      throw new Error(
        'No acknowledged exact ref advance; reconcile read-only before any PR action',
      );
    }
  } finally {
    rmSync(hooks, { recursive: true, force: true });
  }
}
