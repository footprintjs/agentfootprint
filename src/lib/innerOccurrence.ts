import {
  readCallOccurrenceKey,
  type InnerOccurrenceAddress,
  type InnerOccurrenceOwner,
} from './callOccurrence.js';

export function innerAddressOf(
  owner: InnerOccurrenceOwner,
  ordinal: number,
): InnerOccurrenceAddress {
  return Object.freeze({
    runId: owner.runId,
    callOccurrenceKey: Object.freeze([...owner.callOccurrenceKey] as const),
    ordinal,
  });
}

export function innerOwnerKey(owner: unknown): string | undefined {
  if (typeof owner !== 'object' || owner === null) return undefined;
  const run = Object.getOwnPropertyDescriptor(owner, 'runId')?.value;
  const key = readCallOccurrenceKey(owner);
  return typeof run === 'string' && run.length > 0 && typeof key === 'string'
    ? JSON.stringify([run, key])
    : undefined;
}

export function innerOrdinal(address: unknown): number | undefined {
  if (typeof address !== 'object' || address === null) return undefined;
  const ordinal = Object.getOwnPropertyDescriptor(address, 'ordinal')?.value;
  return typeof ordinal === 'number' && Number.isSafeInteger(ordinal) && ordinal > 0
    ? ordinal
    : undefined;
}
