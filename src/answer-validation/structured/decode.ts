import { copyJson, ownData } from '../../lib/boundedJson.js';
import { canonicalJson } from '../../lib/canonicalJson.js';
import { utf8Length } from '../../lib/utf8.js';
import { jsonAnswerText } from '../outputSchema.js';
import { originalJson } from './original.js';

const MAX_BYTES = 1024 * 1024;

type Json = null | boolean | number | string | readonly Json[] | { readonly [key: string]: Json };

/**
 * Read a single JSON answer into a detached, frozen value. The returned
 * `json` is compact with sorted object keys. Opt in to a single whole-answer
 * Markdown fence labelled json. A refusal carries no answer text.
 * Both raw input and compact JSON are bounded to 1 MiB, with depth at most 100.
 * Apply the host's field schema separately before relying on any values.
 */
export function decodeStructuredAnswer(
  raw: string,
  options?: { readonly allowJsonFence?: boolean },
):
  | { readonly ok: true; readonly value: Json; readonly json: string; readonly fenced: boolean }
  | { readonly ok: false; readonly reason: 'invalid-json' | 'unsafe-json' } {
  if (typeof raw !== 'string') return { ok: false, reason: 'invalid-json' };
  if (raw.length > MAX_BYTES || utf8Length(raw) > MAX_BYTES)
    return { ok: false, reason: 'unsafe-json' };
  try {
    const allow =
      options && Object.getOwnPropertyDescriptor(options, 'allowJsonFence')?.value === true;
    const body = allow ? jsonAnswerText(raw, true) : raw;
    const value = originalJson(body, JSON.parse(body), MAX_BYTES);
    if (value === undefined) return { ok: false, reason: 'unsafe-json' };
    return { ok: true, value: value as Json, json: canonicalJson(value), fenced: body !== raw };
  } catch {
    return { ok: false, reason: 'invalid-json' };
  }
}

/**
 * Compare two raw answers under the same admission rules. Object member order
 * and formatting are text-only differences. Changed types, values, array order
 * or field presence count as changes. Even identical refused texts are unknown.
 */
export function compareStructuredAnswers(
  before: string,
  after: string,
  options?: { readonly allowJsonFence?: boolean },
): 'identical' | 'text-only' | 'changed' | 'unknown' {
  const first = decodeStructuredAnswer(before, options);
  if (!first.ok) return 'unknown';
  if (before === after) return 'identical';
  const second = decodeStructuredAnswer(after, options);
  if (!second.ok) return 'unknown';
  return first.json === second.json ? 'text-only' : 'changed';
}

function unsafeInteger(item: unknown): boolean {
  if (typeof item === 'number') return Number.isInteger(item) && !Number.isSafeInteger(item);
  return item !== null && typeof item === 'object' && Object.values(item).some(unsafeInteger);
}

/**
 * Project a plain JSON object onto a host-declared, nonempty ordered list of
 * distinct keys for replay. Return a detached, frozen tuple or undefined on
 * missing, extra or unsafe data. Decode source text first to catch duplicate
 * keys and decimal precision already lost by ordinary JSON parsing.
 */
export function orderedAnswerTuple(
  value: unknown,
  keys: readonly string[],
): readonly Json[] | undefined {
  try {
    const order = copyJson(keys, MAX_BYTES, false);
    if (!Array.isArray(order) || !order.length || new Set(order).size !== order.length) return;
    const row = ownData(copyJson(value, MAX_BYTES, true));
    if (
      Object.keys(row).length !== order.length ||
      order.some((key) => typeof key !== 'string' || !Object.hasOwn(row, key)) ||
      unsafeInteger(row)
    )
      return;
    return Object.freeze(order.map((key) => row[key] as Json));
  } catch {
    return;
  }
}
