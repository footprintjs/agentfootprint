import { describe, it, expect, vi } from 'vitest';
import type { LLMMessage } from '../../../provider-contract/types.js';
import { routeVerification } from '../index.js';
import { resolveAnswerValidation } from '../../validate.js';
import { toolFieldVerification } from './index.js';
import { openServedRun, servedSnapshot } from './live.js';
import { readCallOccurrenceKey } from '../../../lib/callOccurrence.js';

const original: LLMMessage = {
  role: 'tool',
  toolName: 'sample',
  toolCallId: 'x',
  content: '{"count":0}',
  callOccurrenceKey: [1, 2, 3, 4, 0],
};
const sent: LLMMessage = {
  role: 'tool',
  toolName: 'sample',
  toolCallId: 'x',
  content: original.content,
};
const key = readCallOccurrenceKey(original) ?? undefined;
const calls = { calls: [{ name: 'sample', callId: 'x', outcome: 'ok' as const }], complete: true };

function liveGrant() {
  const allow = vi.fn(() => true);
  const setup = toolFieldVerification({
    task: 'samples',
    revision: 'r1',
    projection: 'served',
    source: { mode: 'tool', name: 'sample' },
    fields: [{ key: 'count', kind: 'count', from: 'reading' }],
    target: { field: 'count', argument: 'limit', value: 0 },
    allowed: allow,
    read: (occurrence) => ({ occurrence, revision: 'r1', values: {} }),
  });
  const config = resolveAnswerValidation(routeVerification(setup));
  const live = openServedRun(config);
  if (!live) throw new Error('Missing projection');
  live.bind({}, () => true);
  const get = () => servedSnapshot(calls, setup.read, 'x');
  return { live, allow, get, config };
}

describe('native tool result capture', () => {
  it('detaches zero values at each boundary and drops them on final withdrawal', () => {
    const { live, allow, get, config } = liveGrant();
    const args = { limit: 0 };
    const value = { count: 0 };
    live.enter('sample', 'x', key, args);
    args.limit = 9;
    live.returned('sample', 'x', key, value);
    live.beforeResultHooks('sample', 'x', key, value);
    value.count = 9;
    live.settle('sample', 'x', key, original.content, false);
    live.acceptRequest([original], [sent]);
    expect(get()).toBeUndefined();
    live.attach(calls, config);
    expect(get()).toEqual({ fields: { count: 0 }, argument: 0, returned: 0, rewritten: false });
    expect(Object.isFrozen(get()?.fields)).toBe(true);
    expect(allow).not.toHaveBeenCalled();
    allow.mockReturnValue(false);
    expect(live.finish(calls)).toBe(false);
    expect(get()).toBeUndefined();
    expect(live.read('x')).toBeUndefined();
  });

  it('requires a unique occurrence, tool, address, body and final request', () => {
    const { live, get, config } = liveGrant();
    live.enter('sample', 'x', key, { limit: 0 });
    live.settle('sample', 'x', key, original.content, false);
    live.attach(calls, config);
    for (const bad of [
      { ...original, callOccurrenceKey: [1, 2, 3, 4, 1] as const },
      { ...original, toolName: 'foreign' },
      { ...original, toolResultDisposition: 'withheld' as const },
      { ...original, content: '{"count":9}' },
      { ...original, toolResultExecution: 'returned-unserved' as const },
    ]) {
      live.acceptRequest([bad], [{ ...sent, content: bad.content }]);
      expect(get()).toBeUndefined();
    }
    live.acceptRequest([original, original], [sent, sent]);
    expect(get()).toBeUndefined();
    live.acceptRequest([original], [sent]);
    expect(get()?.fields.count).toBe(0);
    live.resetRequest();
    expect(get()).toBeUndefined();
    live.finish(calls);
  });

  it('requires the tool at its own position between request-only notes', () => {
    const { live, get, config } = liveGrant();
    live.enter('sample', 'x', key, { limit: 0 });
    live.settle('sample', 'x', key, original.content, false);
    live.attach(calls, config);
    const note = { role: 'user', content: 'Library note' } as const;
    const wire = [note, sent, note];
    live.acceptRequest([original], wire, [undefined, 0, undefined]);
    expect(get()?.fields.count).toBe(0);
    live.acceptRequest([original], wire, [undefined, 0]);
    expect(get()).toBeUndefined();
    live.acceptRequest([original], wire, [0, undefined, undefined]);
    expect(get()).toBeUndefined();
    live.acceptRequest(
      [original],
      [note, { ...sent, content: '{}' }, note],
      [undefined, 0, undefined],
    );
    expect(get()).toBeUndefined();
    live.finish(calls);
  });

  it('never calls argument or return accessors and refuses oversized and ambiguous results', () => {
    const getter = vi.fn(() => 0);
    for (const text of [
      original.content,
      '{"count":4,"count":0}',
      JSON.stringify({ count: 0, padding: 'x'.repeat(128 * 1024) }),
    ]) {
      const { live, get, config } = liveGrant();
      live.enter('sample', 'x', key, {
        get limit() {
          return getter();
        },
      });
      live.returned('sample', 'x', key, {
        get count() {
          return getter();
        },
      });
      live.beforeResultHooks('sample', 'x', key, {
        get count() {
          return getter();
        },
      });
      live.settle('sample', 'x', key, text, false);
      live.acceptRequest([{ ...original, content: text }], [{ ...sent, content: text }]);
      live.attach(calls, config);
      expect(get()?.rewritten).not.toBe(true);
      expect(get()?.argument).toBeUndefined();
      expect(get()?.returned).toBeUndefined();
      expect(get()?.fields.count).toBe(text === original.content ? 0 : undefined);
      live.finish(calls);
    }
    expect(getter).not.toHaveBeenCalled();
  });
});
