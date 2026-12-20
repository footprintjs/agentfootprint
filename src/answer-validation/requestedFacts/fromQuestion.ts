import { copyJson, ownData } from '../../lib/boundedJson.js';
import { readRequestedFacts } from './plan.js';
import type { RequestedFact, RequestedFacts } from './types.js';

/** Per-request, app-owned vocabulary for one authorized subject and scope. */
export interface RequestedFactCatalog {
  readonly requestId: string;
  /** Exact, case-sensitive aliases. Keep units and scope distinctions explicit. */
  readonly fields: readonly {
    readonly names: readonly string[];
    readonly fact: Omit<RequestedFact, 'origin'>;
  }[];
  /** Literal text surrounding a list. Defaults to an unadorned list. */
  readonly frames?: readonly { readonly prefix: string; readonly suffix: string }[];
  /** Exact joins, including spaces. Defaults to ' and ' and ', '. */
  readonly separators?: readonly string[];
}

export type RequestedFactPlan =
  | { readonly kind: 'ready'; readonly requestedFacts: RequestedFacts }
  | { readonly kind: 'ask'; readonly reason: 'unrecognized' | 'ambiguous' | 'invalid' };

function valid(ok: unknown): asserts ok {
  if (!ok) throw new Error('Invalid requested fact catalog.');
}

function literal(value: unknown, empty = false): asserts value is string {
  valid(typeof value === 'string' && value.length <= 128 && (empty || value.trim().length > 0));
}

function vocabulary(input: RequestedFactCatalog) {
  const catalog = copyJson(input, 32768, true, 8) as RequestedFactCatalog;
  ownData(catalog, ['requestId', 'fields', 'frames', 'separators']);
  const {
    requestId,
    fields,
    frames = [{ prefix: '', suffix: '' }],
    separators = [' and ', ', '],
  } = catalog;
  valid(Array.isArray(frames) && frames.length > 0 && frames.length <= 16);
  for (const frame of frames) {
    ownData(frame, ['prefix', 'suffix']);
    literal(frame.prefix, true);
    literal(frame.suffix, true);
  }
  valid(Array.isArray(separators) && separators.length > 0 && separators.length <= 8);
  for (const sep of separators) literal(sep);
  valid(Array.isArray(fields) && fields.length > 0 && fields.length <= 32);
  const aliases = new Map<string, number>();
  for (const [index, entry] of fields.entries()) {
    ownData(entry, ['names', 'fact']);
    ownData(entry.fact, ['field', 'checkId', 'tool', 'time']);
    valid(Array.isArray(entry.names) && entry.names.length > 0 && entry.names.length <= 16);
    for (const name of entry.names) {
      literal(name);
      valid(!aliases.has(name));
      aliases.set(name, index);
    }
  }
  const items = fields.map(({ fact }) => ({ ...fact, origin: 'app' }));
  const plan = readRequestedFacts(
    { requestId, source: 'app', items },
    { mode: 'observe', agentChecks: ['claims'] },
  );
  valid(plan);
  return { frames, separators, aliases, plan };
}

// Count whole parses up to two. Cache suffixes, including dead ends. Never
// choose the longest matching alias or silently skip an unknown qualifier.
function parse(text: string, aliases: ReadonlyMap<string, number>, joins: readonly string[]) {
  const paths = new Map<number, readonly number[] | null>();
  for (let start = text.length - 1; start >= 0; start--) {
    for (let end = start + 1; end <= Math.min(text.length, start + 128); end++) {
      const key = aliases.get(text.slice(start, end));
      if (key === undefined) continue;
      if (end === text.length) {
        paths.set(start, paths.has(start) ? null : [key]);
        continue;
      }
      for (const sep of joins) {
        if (!text.startsWith(sep, end)) continue;
        const tail = paths.get(end + sep.length);
        if (tail === undefined) continue;
        paths.set(start, !tail || paths.has(start) || tail.length >= 32 ? null : [key, ...tail]);
      }
    }
  }
  return paths.get(0);
}

/** Accept only a unique, whole-request match before starting any model or tool. */
export function planRequestedFacts(
  input: RequestedFactCatalog,
  question: string,
): RequestedFactPlan {
  try {
    valid(typeof question === 'string' && question.length > 0 && question.length <= 2048);
    const { frames, separators, aliases, plan } = vocabulary(input);
    let match: readonly number[] | undefined;
    for (const { prefix, suffix } of frames) {
      if (!question.startsWith(prefix) || !question.endsWith(suffix)) continue;
      const path = parse(
        question.slice(prefix.length, question.length - suffix.length),
        aliases,
        separators,
      );
      if (path === undefined) continue;
      if (!path || match || new Set(path).size !== path.length)
        return { kind: 'ask', reason: 'ambiguous' };
      match = path;
    }
    if (!match) return { kind: 'ask', reason: 'unrecognized' };
    const items = Object.freeze(match.map((index) => plan.items[index]));
    return { kind: 'ready', requestedFacts: Object.freeze({ ...plan, items }) };
  } catch {
    return { kind: 'ask', reason: 'invalid' };
  }
}
