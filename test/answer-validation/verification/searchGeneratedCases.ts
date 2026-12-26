// The oracle uses only sets of (log, cluster, hour) cells. No library scope,
// period, exclusion or label code is involved in deciding what the read proves.
const hours = {
  '1h': [-1, 0],
  '2h': [-2, 0],
  '24h': [-24, 0],
  'the day before': [-26, -24],
  'half outside': [-3, -1],
} as const;
type Window = '1h' | '2h' | '24h';
type Answer = 'yes' | 'no' | '0' | '3';
// D is deliberately unnameable. Listing A, B and C is still narrower than any log.
const everyLog = ['A', 'B', 'C', 'D'];

function query(log: string[] | undefined, cluster: string | undefined, window: Window) {
  return { ...(log && { log }), ...(cluster && { cluster }), window };
}

function cells(
  { log = everyLog, cluster, window }: ReturnType<typeof query>,
  span: keyof typeof hours = window,
  failed: string[] = [],
) {
  const set = new Set<string>();
  const [from, to] = hours[span];
  for (const place of log) {
    if (failed.includes(place)) continue;
    for (const group of cluster ? [cluster] : ['c1', 'c2']) {
      for (let hour = from; hour < to; hour++) set.add(`${place}|${group}|${hour}`);
    }
  }
  return set;
}

function supports(answer: Answer, read: Set<string>, asked: Set<string>) {
  const inside = (a: Set<string>, b: Set<string>) => [...a].every((cell) => b.has(cell));
  if (answer === 'yes') return read.size > 0 && inside(read, asked);
  if (answer === '3') return inside(asked, read) && inside(read, asked);
  return inside(asked, read);
}

export function generatedCases(seed: number) {
  let state = seed;
  function pick<T>(values: readonly T[]): T {
    state = (Math.imul(state, 1103515245) + 12345) & 0x7fffffff;
    return values[Math.floor((state / 0x80000000) * values.length)];
  }

  return Array.from({ length: 2000 }, (_, index) => {
    const asked = query(
      pick([['A'], ['A', 'B'], undefined]),
      pick(['c1', undefined]),
      pick(['2h', '1h']),
    );
    const call = query(
      pick([asked.log, asked.log, ['A'], ['B'], ['C'], ['A', 'C'], ['A', 'B', 'C'], undefined]),
      pick([asked.cluster, asked.cluster, 'c1', 'c2', undefined]),
      pick([asked.window, asked.window, asked.window, '1h', '24h']),
    );
    const w = call.window;
    const stated = pick([undefined, w, w, '1h', '24h', 'the day before', 'half outside'] as const);
    const logs = call.log;
    const failed = logs ? pick([[], [], [], [logs[0]], [logs.at(-1)!], logs]) : [];
    const skip = pick(['', '', '', '', '', '', 'cluster', 'window', 'audit logs', 'restarts']);
    const full = pick([true, false]);
    const channel = pick(['notChecked', 'cannotCover'] as const);
    const pause = pick(['', '', 'after', 'before'] as const);
    // Integer keys came first in the original review generator's Object.keys().
    const answer = pick<Answer>(['0', '3', 'yes', 'no']);
    pick([true, false]); // Preserve the unused draw between consecutive review cases.

    const label = (name: string, value: string) => (full ? `${name}: ${value}` : value);
    const gaps = [...new Set(failed)].map((log) => label('log', log));
    const skipped = skip === 'cluster' && !call.cluster ? '' : skip;
    if (skipped === 'cluster') gaps.push(label('cluster', call.cluster!));
    else if (skipped === 'window') gaps.push(label('window', w));
    else if (skipped) gaps.push(skipped);

    const question = cells(asked);
    const actual = skipped ? new Set<string>() : cells(call, stated, failed);
    // Keep two conservative holds separate from unsupported answers. The
    // dispatched scope must fit too, and negatives and totals require no gaps.
    const expected = !supports(answer, actual, question)
      ? 'unsupported'
      : !supports(answer, cells(call), question)
      ? 'dispatch'
      : !gaps.length
      ? 'complete'
      : answer === 'yes'
      ? 'partial'
      : 'incomplete';
    const span = stated && hours[stated];
    return { seed, index, asked, call, span, gaps, channel, pause, answer, expected } as const;
  });
}

export type GeneratedCase = ReturnType<typeof generatedCases>[number];
