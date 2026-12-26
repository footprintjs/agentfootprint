import { copyJson, ownData } from '../../../../lib/boundedJson.js';
import { isPlaceholder } from '../../../../redaction/marker.js';

/** @inline */
export type Kind = 'boolean' | 'text' | 'count' | 'measurement';

/** @inline */
type Asked = readonly string[] | Readonly<Record<string, unknown>>;

/** @inline */
export type Field = { readonly key: string } & (
  | { readonly kind: 'text' | 'measurement'; readonly from?: 'reading' }
  | { readonly kind: 'boolean' | 'count'; readonly from: 'reading' }
  | ({ readonly from: 'search'; readonly asked: Asked } & (
      | { readonly kind: 'boolean'; readonly nothingFound?: boolean }
      | { readonly kind: 'count'; readonly nothingFound?: 0 }
      | { readonly kind: 'measurement'; readonly nothingFound?: number }
      | { readonly kind: 'text'; readonly nothingFound?: string }
    ))
);

export type SearchField = Extract<Field, { from: 'search' }>;

export function accepts(kind: Kind, value: unknown) {
  switch (kind) {
    case 'count':
      return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
    case 'measurement':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'text':
      return typeof value === 'string' && value.trim().length > 0;
  }
}

export function displayPlace(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    !!value.trim() &&
    value.length <= 128 &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(value) &&
    !isPlaceholder(value)
  );
}

function validAsked(asked: Asked) {
  if (Array.isArray(asked)) {
    return (
      asked.length > 0 &&
      asked.length <= 32 &&
      new Set(asked).size === asked.length &&
      asked.every(displayPlace)
    );
  }
  return Object.keys(ownData(asked)).every((key) => key.trim() && !isPlaceholder(key));
}

/** Snapshot both the meaning and the scope before selecting any verifier. */
export function fieldRequirements(input: readonly Field[]) {
  const fields = copyJson(input, 16384, true) as readonly Field[];
  if (!Array.isArray(fields) || !fields.length || fields.length > 32)
    throw new Error('Invalid tool field list.');
  const required = new Map<string, Kind>();
  const searches: SearchField[] = [];
  for (const field of fields) {
    const { key, kind, from, nothingFound, asked } = ownData(field, [
      'key',
      'kind',
      'from',
      'asked',
      'nothingFound',
    ]);
    if (
      typeof key !== 'string' ||
      !/^[A-Za-z][A-Za-z0-9_.-]{0,47}$/u.test(key) ||
      required.has(key) ||
      key === 'agent' ||
      key === 'verification' ||
      (kind !== 'boolean' && kind !== 'text' && kind !== 'count' && kind !== 'measurement')
    )
      throw new Error('Invalid or repeated tool field.');
    if (from === 'search') {
      if (
        !asked ||
        !validAsked(asked as Asked) ||
        (nothingFound !== undefined &&
          (!accepts(kind, nothingFound) || (kind === 'count' && nothingFound !== 0)))
      )
        throw new Error('Invalid requested search for field ' + key + '.');
      searches.push(field as SearchField);
    } else if (
      (from !== 'reading' && (from !== undefined || kind === 'boolean' || kind === 'count')) ||
      asked !== undefined ||
      nothingFound !== undefined
    )
      throw new Error('Field ' + key + " needs from: 'reading' or from: 'search' with asked.");
    required.set(key, kind);
  }
  return { required, searches: searches.length ? Object.freeze(searches) : undefined };
}
