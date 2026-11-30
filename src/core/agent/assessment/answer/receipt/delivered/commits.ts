import { commitValueAt, isCommitBundle, type CommitBundle } from 'foottrace';
import { readOwnList } from '../../../../../../lib/boundedJson.js';

const MAX_COMMITS = 4096;
const MAX_WRITES_PER_COMMIT = 256;

export function readCommits(value: unknown): readonly CommitBundle[] | undefined {
  const rows = readOwnList(value, MAX_COMMITS);
  if (rows === undefined || rows.unread !== 0) return undefined;
  const commits: CommitBundle[] = [];
  for (const row of rows.entries) {
    if (row === null || typeof row !== 'object') return undefined;
    const trace = readOwnList(
      Object.getOwnPropertyDescriptor(row, 'trace')?.value,
      MAX_WRITES_PER_COMMIT,
    );
    if (trace === undefined || trace.unread !== 0 || !isCommitBundle(row)) return undefined;
    commits.push(row);
  }
  return commits;
}

export function setValue(commit: CommitBundle | undefined, key: string): unknown {
  const writes = commit?.trace.filter((write) => isKeyPath(write.path, key));
  return commit !== undefined &&
    writes?.length === 1 &&
    writes[0]?.path === key &&
    writes[0].verb === 'set'
    ? commitValueAt([commit], 0, key)
    : undefined;
}

export function writesKey(commit: CommitBundle, key: string): boolean {
  return commit.trace.some(({ path }) => isKeyPath(path, key));
}

function isKeyPath(path: string, key: string): boolean {
  return path === key || path.startsWith(key + '\u001F');
}

/** The closest earlier writer is authoritative, even when its value is unavailable. */
export function lastWriteIndex(log: readonly CommitBundle[], through: number, key: string): number {
  for (let index = through; index >= 0; index--) {
    const commit = log[index];
    if (commit !== undefined && writesKey(commit, key)) return index;
  }
  return -1;
}
