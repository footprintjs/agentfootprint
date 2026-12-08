/**
 * The cache decision's two corrections, as an audited overlay on the older
 * references (which stay byte-for-byte, as their manifests pin them):
 *
 *   • the `tools` breakpoint is a position in the served tool list — the last
 *     tool of its stable prefix — not an injection count (`CacheDecisionSubflow ·
 *     toolsMarkerFor`);
 *   • the ontology instruction is cacheable by default, so the system marker
 *     covers it and the conversation marker is no longer withheld.
 *
 * Both move only three families, and this overlay may hold nothing else:
 *
 *   commitLog/<n>/overwrite/cacheMarkers — the markers a commit records
 *     (present or absent: a merge-back that wrote nothing may write them now)
 *   commitLog/<n>/trace — that commit's trace, when its `cacheMarkers` row
 *     appears or goes (every other row must be unchanged)
 *   commitLog/<n>/overwrite/activeInjections/<i>/cache — an injection's policy
 *
 * Each edit is a WHOLE value at a path, before → after (`ABSENT` for a key
 * that is not there). Applying checks `before`; reverting checks `after`; so
 * any drift fails loudly instead of being absorbed.
 */
import { expect } from 'vitest';

export const ABSENT = { $absent: true } as const;
type Path = readonly (string | number)[];
export interface CacheDecisionEdit {
  readonly path: Path;
  readonly before: unknown;
  readonly after: unknown;
}

type Node = Record<string | number, unknown>;
const isNode = (value: unknown): value is Node => typeof value === 'object' && value !== null;
const isAbsent = (value: unknown) => isNode(value) && value.$absent === true;

function ownerOf(record: unknown, path: Path): Node {
  return path.slice(0, -1).reduce<Node>((node, key) => node[key] as Node, record as Node);
}

function readAt(record: unknown, path: Path): unknown {
  const owner = ownerOf(record, path);
  const key = path.at(-1)!;
  return Object.hasOwn(owner, key) ? owner[key] : ABSENT;
}

function writeAt(record: unknown, path: Path, value: unknown): void {
  const owner = ownerOf(record, path);
  const key = path.at(-1)!;
  if (isAbsent(value)) delete owner[key];
  else owner[key] = structuredClone(value);
}

/** The three families an edit may touch — checked on every load, not only at update. */
function assertFamily(path: Path): void {
  const [log, n, a, b, i, c] = path;
  const commit = log === 'commitLog' && typeof n === 'number';
  const ok =
    commit &&
    ((path.length === 4 && a === 'overwrite' && b === 'cacheMarkers') ||
      (path.length === 3 && a === 'trace') ||
      (path.length === 6 &&
        a === 'overwrite' &&
        b === 'activeInjections' &&
        typeof i === 'number' &&
        c === 'cache'));
  expect(ok, `cache-decision edit outside its families: ${path.join('/')}`).toBe(true);
}

function edit<T>(record: T, edits: readonly CacheDecisionEdit[], forward: boolean): T {
  for (const e of edits) {
    assertFamily(e.path);
    const [from, to] = forward ? [e.before, e.after] : [e.after, e.before];
    expect(readAt(record, e.path), e.path.join('/')).toEqual(from);
    writeAt(record, e.path, to);
  }
  return record;
}

/** A reference as today's run records it. Mutates and returns `record`. */
export function withCacheDecisionEdits<T>(record: T, edits: readonly CacheDecisionEdit[] = []): T {
  return edit(record, edits, true);
}

/** Today's record as the older fingerprints saw it (a copy). */
export function withoutCacheDecisionEdits<T>(
  record: T,
  edits: readonly CacheDecisionEdit[] = [],
): T {
  return edit(structuredClone(record), edits, false);
}

const traceWithoutMarkers = (trace: unknown) =>
  (trace as { path: string }[]).filter((row) => row.path !== 'cacheMarkers');

/**
 * The edits that turn `before` into `observed`, refusing any difference
 * outside the three families. Used only by the update mode.
 */
export function cacheDecisionEditsBetween(before: unknown, observed: unknown): CacheDecisionEdit[] {
  const log = (r: unknown) => (r as { commitLog: Node[] }).commitLog;
  const [a, b] = [log(before), log(observed)];
  expect(b.length, 'commit count').toBe(a.length);
  const edits: CacheDecisionEdit[] = [];
  const consider = (path: Path) => {
    const [x, y] = [readAt(before, path), readAt(observed, path)];
    if (JSON.stringify(x) !== JSON.stringify(y)) edits.push({ path, before: x, after: y });
  };
  for (let n = 0; n < a.length; n++) {
    consider(['commitLog', n, 'overwrite', 'cacheMarkers']);
    const [ta, tb] = [a[n]!.trace, b[n]!.trace];
    expect(traceWithoutMarkers(tb), `commitLog/${n}/trace outside cacheMarkers`).toEqual(
      traceWithoutMarkers(ta),
    );
    consider(['commitLog', n, 'trace']);
    const injections = (a[n]!.overwrite as Node | undefined)?.activeInjections;
    if (Array.isArray(injections))
      for (let i = 0; i < injections.length; i++)
        consider(['commitLog', n, 'overwrite', 'activeInjections', i, 'cache']);
  }
  // Nothing else may differ.
  expect(withCacheDecisionEdits(structuredClone(before), edits)).toEqual(observed);
  return edits;
}

export function cacheDecisionReferenceText(
  edits: Readonly<Record<string, readonly CacheDecisionEdit[]>>,
): string {
  const sorted = Object.fromEntries(Object.entries(edits).sort(([x], [y]) => x.localeCompare(y)));
  return `${JSON.stringify(sorted, null, 2)}\n`;
}
