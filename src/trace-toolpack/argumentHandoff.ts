import { isCommitBundle, type CommitBundle, type LogAddress } from 'foottrace';
import { readServedRow } from 'foottrace/cause';
import { copyJson, readOwnList } from '../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../lib/callOccurrence.js';
import { STAGE_IDS, SUBFLOW_IDS } from '../lib/conventions.js';
import { isSaidByPerson, type AuthoredMessage } from '../lib/saidByPerson.js';
import { toWireJson } from '../lib/wireJson.js';
import { keyedFold } from '../time-travel/keyedFold.js';
import { captureOwn as own } from './causeCapture.js';

export interface ArgumentHandoffOptions {
  /** Exact physical inputs mount in the current verified root recording. */
  readonly address: LogAddress;
  /** Zero-based position in this mount's committed argumentRows. */
  readonly row: number;
  /** Grant access to the complete addressed scope for this query. Rechecked before return. */
  readonly permit: (address: LogAddress) => boolean;
}

export type ArgumentHandoffResult =
  | {
      readonly status: 'unknown';
      readonly reason: 'scope-boundary' | 'not-permitted' | 'not-collected' | 'invalid-data';
    }
  | {
      readonly status: 'witnessed';
      readonly source: 'user' | 'result';
      readonly input: {
        readonly address: LogAddress;
        readonly consumer: string;
        readonly key: 'history';
        readonly element: number;
      };
      readonly output: {
        readonly address: LogAddress;
        readonly commitIdx: number;
        readonly key: 'argumentRows';
        readonly element: number;
      };
    };

const gap = { status: 'unknown', reason: 'scope-boundary' } as const;
const denied = { status: 'unknown', reason: 'not-permitted' } as const;
const missing = { status: 'unknown', reason: 'not-collected' } as const;
const invalid = { status: 'unknown', reason: 'invalid-data' } as const;
const inputs = SUBFLOW_IDS.INPUTS;

function list(raw: unknown, maximum = 4096): unknown[] {
  const data = readOwnList(raw, maximum);
  if (!data || data.unread) throw Error('Incomplete argument evidence');
  return [...data.entries];
}

function log(raw: unknown, maximum: number): CommitBundle[] {
  const rows = list(copyJson(raw, 8 * 1024 * 1024, false, 64), maximum);
  if (!rows.every(isCommitBundle) || rows.some((b, i) => b.idx !== i || b.redactedPaths?.length))
    throw Error('Incomplete handoff log');
  return rows;
}

function sameAddress(value: unknown, expected: LogAddress) {
  const path = own(value, 'drillPath');
  return (
    own(value, 'logRunId') === expected.logRunId &&
    Array.isArray(path) &&
    path.length === expected.drillPath.length &&
    expected.drillPath.every((part, i) => own(path, String(i)) === part)
  );
}

function captured(handoff: unknown, child: LogAddress, parent: LogAddress) {
  if (!handoff) return;
  const link = copyJson(handoff, 128 * 1024, false, 12);
  const to = own(link, 'child'),
    from = own(link, 'parent');
  if (
    own(link, 'version') !== 1 ||
    own(link, 'attribution') !== 'observed-read-prefix' ||
    own(link, 'status') !== 'captured' ||
    list(own(link, 'limitations')).length ||
    !sameAddress(own(to, 'address'), child) ||
    !sameAddress(own(from, 'address'), parent) ||
    own(to, 'runtimeStageId') !== child.drillPath[0] ||
    own(to, 'commitIdx') !== 0
  )
    return;
  const writes = list(own(link, 'writes'), 128);
  function crosses(childKey: string, parentKey: string) {
    const matches = writes.filter((w) => own(w, 'path') === childKey);
    return matches.length === 1 && list(own(matches[0], 'reads'), 128).includes(parentKey);
  }
  const idx = own(from, 'beforeCommitIdx');
  if (
    typeof idx === 'number' &&
    Number.isSafeInteger(idx) &&
    idx > 0 &&
    crosses('calls', 'llmLatestToolCalls') &&
    crosses('sourceInputs\x1fhistory', 'history')
  )
    return idx;
  return undefined;
}

function one(rows: unknown[], match: (row: unknown) => boolean) {
  const matching = rows.filter(match);
  return matching.length === 1 ? matching[0] : undefined;
}

function sourceAt(row: unknown, history: unknown[], consumer: unknown) {
  const source = own(row, 'claimed');
  if (
    source === 'user' &&
    own(row, 'source') === 'said' &&
    own(row, 'matched') === 'quote' &&
    !own(row, 'earlier')
  ) {
    const quote = own(row, 'quote');
    if (typeof quote !== 'string' || !quote.trim()) return;
    const people = history.filter(
      (m) => typeof own(m, 'content') === 'string' && isSaidByPerson(m as AuthoredMessage),
    );
    const person = one(people, (m) => (own(m, 'content') as string).includes(quote));
    if (person && person === people.at(-1))
      return { source, element: history.indexOf(person) } as const;
  }
  if (source === 'result' && own(row, 'source') === 'result' && !own(row, 'setAside')) {
    const id = own(row, 'result');
    if (typeof id !== 'string' || !id) return;
    const message = one(history, (m) => own(m, 'role') === 'tool' && own(m, 'toolCallId') === id);
    if (
      !message ||
      own(message, 'toolResultExecution') !== 'returned' ||
      own(message, 'toolResultDisposition') !== undefined ||
      own(message, 'outcome') !== undefined
    )
      return;
    const occurrence = readCallOccurrenceKey(message);
    const element = history.indexOf(message);
    if (
      typeof occurrence === 'string' &&
      own(
        one(
          list(own(consumer, 'historyPositions'), 256),
          (p) => own(p, 'occurrence') === occurrence,
        ),
        'element',
      ) === element
    )
      return { source, element } as const;
  }
  return undefined;
}

function resolve(
  snapshot: unknown,
  child: LogAddress,
  parent: LogAddress,
  row: number,
): ArgumentHandoffResult {
  const mount = child.drillPath[0];
  const entry = own(own(snapshot, 'subflowResults'), mount);
  const tree = own(entry, 'treeContext');
  const before = captured(own(entry, 'inputHandoff'), child, parent);
  if (
    before === undefined ||
    own(entry, 'subflowId') !== inputs ||
    !sameAddress(own(snapshot, 'logAddress'), parent) ||
    !sameAddress(own(tree, 'logAddress'), child)
  )
    return gap;
  const root = log(own(snapshot, 'commitLog'), 4096),
    body = log(own(tree, 'history'), 64);
  if (
    root[before]?.stageId !== inputs ||
    root.findIndex((c) => c.runtimeStageId === mount) !== before ||
    body[0]?.stageId !== inputs ||
    body[0].runtimeStageId !== mount
  )
    return gap;
  const commitIdx = body.findIndex((b) => b.stageId === inputs + '/' + STAGE_IDS.RECORD_ARGUMENTS);
  const check = body.findIndex((b) => b.stageId === inputs + '/' + STAGE_IDS.VERIFY_ARGUMENTS);
  if (check <= 0 || commitIdx <= check) return missing;
  const verdict = list(own(body[commitIdx].overwrite, 'argumentRows'))[row];
  if (!verdict || own(verdict, 'kind') !== 'argument' || own(verdict, 'failed') !== undefined)
    return missing;
  const key = readCallOccurrenceKey(verdict);
  if (typeof key !== 'string') return missing;
  const matches = (call: unknown) =>
    !!call && typeof call === 'object' && readCallOccurrenceKey(call) === key;
  const verified = one(
    list(own(body[check].overwrite, 'argumentChecks')),
    (x) => matches(x) && own(x, 'argument') === own(verdict, 'argument'),
  );
  if (
    !verified ||
    own(verified, 'source') !== own(verdict, 'source') ||
    own(own(verified, 'check'), 'claimed') !== own(verdict, 'claimed') ||
    own(own(verified, 'check'), 'result') !== own(verdict, 'result')
  )
    return missing;

  let index = before - 1;
  while (index >= 0 && !root[index].trace.some((t) => t.path === 'llmLatestToolCalls')) index--;
  const request = root[index];
  if (
    request?.stageId !== STAGE_IDS.CALL_LLM ||
    !request.trace.some((t) => t.path === 'sourceLinkServedRows') ||
    !request.trace.some((t) => t.path === 'sourceLinkConsumer') ||
    root
      .slice(index + 1, before)
      .some((b) => b.trace.some((t) => t.path === 'history' || t.path.startsWith('history\x1f')))
  )
    return gap;
  const consumer = own(request.overwrite, 'sourceLinkConsumer');
  if (
    own(consumer, 'consumer') !== request.runtimeStageId ||
    own(consumer, 'historyProtected') ||
    own(consumer, 'runId') !== own(snapshot, 'runId') ||
    own(consumer, 'bounded')
  )
    return missing;
  const served = readServedRow(
    one(
      list(own(request.overwrite, 'sourceLinkServedRows')),
      (item) => own(item, 'consumer') === request.runtimeStageId,
    ),
  );
  if (!served || served.bounded) return missing;

  const fold = keyedFold({
    commitLog: root,
    initialState: copyJson(own(snapshot, 'initialState'), 2 * 1024 * 1024, false) as Record<
      string,
      unknown
    >,
  });
  const proposal = one(list(fold.valueAt('llmLatestToolCalls', index)), matches);
  const seed = body[0].overwrite;
  const received = one(list(own(seed, 'calls')), matches);
  const argument = own(verdict, 'argument');
  if (
    !proposal ||
    !received ||
    toWireJson(proposal) !== toWireJson(received) ||
    typeof argument !== 'string' ||
    own(proposal, 'name') !== own(verdict, 'toolName') ||
    own(proposal, 'id') !== own(verdict, 'toolCallId') ||
    own(verdict, 'value') === undefined ||
    toWireJson(own(own(proposal, 'args'), argument)) !== toWireJson(own(verdict, 'value'))
  )
    return gap;
  const history = list(fold.valueAt('history', index - 1));
  const raw = own(seed, 'sourceInputs');
  if (own(raw, 'composed') || toWireJson(history) !== toWireJson(own(raw, 'history'))) return gap;
  const found = sourceAt(verdict, history, consumer);
  if (
    !found ||
    !served.served.some(
      (s) =>
        s.key === 'history' &&
        s.elements?.some(([a, b]) => a <= found.element && found.element < b),
    )
  )
    return missing;
  return {
    status: 'witnessed',
    source: found.source,
    input: {
      address: parent,
      consumer: request.runtimeStageId,
      key: 'history',
      element: found.element,
    },
    output: { address: child, commitIdx, key: 'argumentRows', element: row },
  };
}

/** Follow a checked argument through one observed native inputs mount to
 * its model-served history position. Use a trusted saved JSON snapshot.
 * Missing evidence yields a gap. The response includes no argument or result text. */
export function readArgumentHandoff(
  snapshot: unknown,
  options: ArgumentHandoffOptions,
): ArgumentHandoffResult {
  try {
    const {
      address: { logRunId, drillPath },
      row,
      permit,
    } = options;
    if (
      typeof logRunId !== 'string' ||
      !logRunId ||
      logRunId.length > 128 ||
      !Array.isArray(drillPath) ||
      drillPath.length !== 1 ||
      typeof drillPath[0] !== 'string' ||
      !drillPath[0] ||
      drillPath[0].length > 256 ||
      !Number.isSafeInteger(row) ||
      row < 0 ||
      row >= 4096
    )
      return invalid;
    const child = Object.freeze({ logRunId, drillPath: Object.freeze([drillPath[0]]) });
    const parent = Object.freeze({ logRunId, drillPath: Object.freeze([]) });
    const allowed = () => {
      try {
        return permit(child) === true && permit(parent) === true;
      } catch {
        return false;
      }
    };
    if (!allowed()) return denied;
    const result = resolve(snapshot, child, parent, row);
    return allowed() ? result : denied;
  } catch {
    return invalid;
  }
}
