import type { StageSnapshot } from 'footprintjs/advanced';
import { copyJson, jsonBytes, readOwnList } from '../../lib/boundedJson.js';
import { recordedStageReads, type RecordedStageReads } from '../recordedStageReads.js';

/** The same stage ceiling as the restricted trace projection. Branch slots share the budget. */
const MAX_STAGE_LIST_ENTRIES = 8192;
/** Aggregate diagnostic budget for one admitted list, before the existing display caps. */
const MAX_STAGE_LIST_ERROR_BYTES = 64 * 1024;

function readField(row: object, key: string): unknown {
  const property = Object.getOwnPropertyDescriptor(row, key);
  if (property === undefined) return undefined;
  if (!('value' in property)) throw new TypeError('Stage field is not recorded data.');
  return property.value;
}

function isStageRecord(value: unknown): value is object {
  if (value === null || typeof value !== 'object') return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function textField(row: object, key: string): string | undefined {
  const field = readField(row, key);
  if (field !== undefined && typeof field !== 'string') throw new TypeError('Invalid stage label.');
  return field;
}

interface StageListRow {
  readonly stage: StageSnapshot;
  readonly reads: RecordedStageReads | undefined;
}

function admittedRow(
  value: unknown,
  admitErrors: (value: unknown) => Record<string, unknown>,
): StageListRow & { branches: unknown } {
  if (!isStageRecord(value) || 'next' in value || 'children' in value) {
    throw new TypeError('Invalid stage list row.');
  }
  const isDecider = readField(value, 'isDecider');
  if (isDecider !== undefined && typeof isDecider !== 'boolean') {
    throw new TypeError('Invalid decision marker.');
  }
  const reads = readField(value, 'stageReads');
  if (reads !== undefined && !isStageRecord(reads)) throw new TypeError('Invalid stage reads.');
  // Keep values and their accessors out of the index.
  return {
    reads: recordedStageReads(value),
    stage: {
      id: textField(value, 'id') ?? '',
      runtimeStageId: textField(value, 'runtimeStageId'),
      name: textField(value, 'name'),
      description: textField(value, 'description'),
      subflowId: textField(value, 'subflowId'),
      isDecider,
      errors: admitErrors(readField(value, 'errors')),
      logs: {},
      metrics: {},
      evals: {},
    },
    branches: readField(value, 'branches'),
  };
}

function errorDataReader(): (value: unknown) => Record<string, unknown> {
  let remaining = MAX_STAGE_LIST_ERROR_BYTES;
  return (value) => {
    if (value === undefined) return {};
    if (!isStageRecord(value)) throw new TypeError('Invalid stage errors.');
    const admitted = copyJson(value, remaining, true) as Record<string, unknown>;
    remaining -= jsonBytes(admitted);
    return admitted;
  };
}

/**
 * Validate the entire list before indexing any reads. Each sequence and branch
 * group spends from one budget, so a wide or cyclic input cannot stall a pack.
 * The resulting order matches the linked owner: stage, each branch, next stage.
 */
export function stageListRows(root: readonly unknown[]): readonly StageListRow[] | undefined {
  const rows: StageListRow[] = [];
  const seen = new WeakSet<object>();
  let remaining = MAX_STAGE_LIST_ENTRIES;
  const admitErrors = errorDataReader();

  const read = (candidate: unknown): readonly unknown[] => {
    if (!Array.isArray(candidate) || seen.has(candidate))
      throw new TypeError('Invalid stage list.');
    seen.add(candidate);
    const list = readOwnList(candidate, remaining);
    if (list === undefined || list.unread > 0) throw new TypeError('Unusable stage list.');
    remaining -= list.entries.length;
    return list.entries;
  };

  try {
    const pending: { rows: readonly unknown[]; next: number }[] = [{ rows: read(root), next: 0 }];
    while (pending.length > 0) {
      const frame = pending[pending.length - 1];
      if (frame.next === frame.rows.length) {
        pending.pop();
        continue;
      }
      const { branches, ...row } = admittedRow(frame.rows[frame.next++], admitErrors);
      rows.push(row);
      if (branches === undefined) continue;
      const lists = read(branches).map(read);
      for (let at = lists.length - 1; at >= 0; at--) pending.push({ rows: lists[at], next: 0 });
    }
    return rows;
  } catch {
    return undefined;
  }
}
