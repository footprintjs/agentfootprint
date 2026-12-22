import { copyJson, readOwnList } from '../../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../../lib/callOccurrence.js';
import { toolBytesOf } from '../../../../lib/toolBytes.js';
import type { LLMMessage } from '../../../../provider-contract/types.js';
import { isComposedCoverage } from '../../../../semantics/coverage/composedCoverage.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
import type { Declaration } from './relation.js';
import { bodyDigest } from '../projection.js';
import { SearchRun } from './run.js';

export type SearchCatalog = (
  name: string,
) => Partial<Pick<Declaration, 'search' | 'hostFilled' | 'period'>> | undefined;

/** The checkpoint supplies data only. Require the current local registration,
 * the same native call, and an unchanged statement and body. The host reader
 * still has to authorize the occurrence and supply its current revision. */
export function restoreSearch(
  catalog: SearchCatalog,
  name: string,
  pin: unknown,
  plan: string | undefined,
  rows: unknown,
  history: unknown,
) {
  if (typeof pin !== 'string' || pin.length > 120 || !plan) return;
  try {
    const [position, dispatchedAt, status] = pin.split('/');
    const index = Number(position);
    const list = readOwnList(rows, 10000);
    if (
      !list ||
      list.unread ||
      !Number.isSafeInteger(index) ||
      index < 0 ||
      index >= list.entries.length
    )
      return;
    const row = copyJson(list.entries[index], 128 * 1024, true) as DeclaredCoverage;
    const nativeKey = readCallOccurrenceKey(row);
    const id = row.toolCallId;
    if (!nativeKey || row.toolName !== name || !id) return;
    if (
      list.entries.some(
        (item, i) =>
          i !== index &&
          item &&
          typeof item === 'object' &&
          Object.getOwnPropertyDescriptor(item, 'toolCallId')?.value === id,
      )
    )
      return;
    const tool = catalog(name);
    if (!tool) return;
    const { search, hostFilled, period } = tool;
    if (!!search !== isComposedCoverage(row)) return;
    const messages = copyJson(history, 1024 * 1024, true) as readonly LLMMessage[];
    if (!Array.isArray(messages) || messages.length > 512) return;
    const calls = messages
      .flatMap((m) => (m.role === 'assistant' ? m.toolCalls ?? [] : []))
      .filter((c) => c.id === id || readCallOccurrenceKey(c) === nativeKey);
    const results = messages.filter(
      (m) => m.role === 'tool' && (m.toolCallId === id || readCallOccurrenceKey(m) === nativeKey),
    );
    if (calls.length !== 1 || results.length !== 1) return;
    const [call] = calls;
    const [result] = results;
    if (
      readCallOccurrenceKey(call) !== nativeKey ||
      readCallOccurrenceKey(result) !== nativeKey ||
      messages.findIndex((m) => m.role === 'assistant' && m.toolCalls?.includes(call)) >=
        messages.indexOf(result) ||
      call.name !== name ||
      call.id !== id ||
      result.toolName !== name ||
      result.toolCallId !== id ||
      result.toolResultExecution !== 'returned' ||
      result.outcome ||
      result.notDispatched ||
      result.toolResultDisposition ||
      result.toolResultOrigin
    )
      return;
    const body = bodyDigest(toolBytesOf(result));
    const run = new SearchRun(name, id, nativeKey, call.args);
    if (status === 'partial' || status === 'pending' || status === 'absent') {
      run.observeStatus(name, id, status);
    }
    if ((result.reportedStatus ?? '') !== (status === 'absent' ? '' : status)) return;
    if (search && isComposedCoverage(row)) {
      if (row.composed !== 'local') return;
      run.compose(
        {
          toolName: name,
          toolCallId: id,
          args: call.args,
          iteration: row.iteration,
          origin: 'local',
          resultId: row.resultId,
          handle: row.handle,
          search,
          hostFilled,
          period,
          dispatchedAt: dispatchedAt || undefined,
        },
        true,
      );
    }
    if (run.pin(rows, body, plan, call.args) !== pin) return;
    return { run, entry: { id, nativeKey, body } };
  } catch {
    // Missing, filtered, malformed or over-limit evidence never supports a resume.
    return;
  }
}
