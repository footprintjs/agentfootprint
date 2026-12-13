import { describe, expect, it } from 'vitest';
import { Agent } from '../../src/index.js';
import { questionUsage, recordRun } from '../../src/observe.js';
import type { LLMCallHooks, LLMChunk, LLMProvider, LLMResponse } from '../../src/providers.js';
import {
  observeUsageAttempts,
  requestAttempt,
  type UsageAttemptObservation,
} from '../../src/provider-contract/requestObserver.js';
import { readAttestedResponseUsage } from '../../src/provider-contract/responseUsage.js';
import { withFallback, withRetry } from '../../src/resilience/index.js';

const model = 'fixture-model';
const witnessed: LLMResponse['usage'] = {
  input: 5,
  output: 3,
  cacheRead: 2,
  cacheWrite: 0,
  inputBasis: 'fresh',
  final: true,
};
const response = (usage = witnessed): LLMResponse => ({
  content: 'done',
  toolCalls: [],
  stopReason: 'end_turn',
  usage,
});
const terminal = (reply = response()): LLMChunk => ({
  tokenIndex: 0,
  content: '',
  done: true,
  response: reply,
});
const provider = (
  streaming: boolean,
  doCall: NonNullable<LLMProvider['complete']>,
): LLMProvider => ({
  name: 'fixture-leaf',
  complete: doCall,
  ...(streaming && {
    async *stream(req, hooks) {
      yield terminal(await doCall(req, hooks));
    },
  }),
});

function recording(llm: LLMProvider) {
  const agent = Agent.create({ provider: llm, model, recordUsageReceipts: true }).build();
  const recorder = recordRun(agent);
  return {
    agent,
    read() {
      const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
      return questionUsage([saved]);
    },
    async stop() {
      recorder.stop();
      await agent.shutdown();
    },
  };
}
async function run(llm: LLMProvider) {
  const fixture = recording(llm);
  try {
    expect(await fixture.agent.run({ message: 'fixture' })).toBe('done');
    return fixture.read();
  } finally {
    await fixture.stop();
  }
}

describe.each([false, true])('explicit response usage (streaming: %s)', (streaming) => {
  it('reopens the exact attested attempt with an omitted bucket still unknown', async () => {
    const { cacheWrite: _, ...missingWrite } = witnessed;
    const result = await run(provider(streaming, async () => response(missingWrite)));
    expect(result.calls[0]!.attempts).toEqual([
      expect.objectContaining({
        ordinal: 1,
        provider: 'fixture-leaf',
        model,
        settlement: 'response',
        reported: missingWrite,
      }),
    ]);
    expect(result.tokens.freshInput).toEqual({ known: 5, incomplete: 0 });
    expect(result.tokens.cacheWrite).toEqual({ known: null, incomplete: 1 });
    expect(result.tokens.inputTotal).toEqual({ known: null, incomplete: 1 });
  });

  it('counts the thinking breakdown once in total output', async () => {
    const result = await run(
      provider(streaming, async () => response({ ...witnessed, thinking: 2 })),
    );
    expect(result.tokens.output).toEqual({ known: 3, incomplete: 0 });
    expect(result.tokens.thinking).toEqual({ known: 2, incomplete: 0 });
  });

  it('uses the actual basis and keeps explicit zero', async () => {
    const result = await run(
      provider(streaming, async () => response({ ...witnessed, inputBasis: 'total' })),
    );
    expect(result.tokens.inputTotal).toEqual({ known: 5, incomplete: 0 });
    expect(result.tokens.freshInput).toEqual({ known: 3, incomplete: 0 });
    expect(result.tokens.cacheWrite).toEqual({ known: 0, incomplete: 0 });
  });

  it.each([true, false])(
    'a callback is authoritative even without counts (%s)',
    async (measured) => {
      const result = await run(
        provider(streaming, async (_req, hooks) => {
          hooks?.onUsageReported?.({
            inputBasis: 'fresh',
            ...(measured && { input: 17 }),
            final: false,
          });
          return response();
        }),
      );
      expect(result.calls[0]!.attempts).toHaveLength(1);
      expect(result.tokens.freshInput).toEqual({ known: measured ? 17 : null, incomplete: 1 });
      expect(result.tokens.output).toEqual({ known: null, incomplete: 1 });
    },
  );

  it.each([true, false])(
    'keeps the failed retry separate from the winning response (%s)',
    async (measured) => {
      let sent = 0;
      const leaf = provider(streaming, async (_req, hooks) => {
        if (++sent === 1) {
          if (measured) hooks?.onUsageReported?.({ inputBasis: 'fresh', input: 19, final: true });
          throw new Error('retry fixture');
        }
        return response();
      });
      const result = await run(withRetry(leaf, { maxAttempts: 2, initialDelayMs: 0 }));
      expect(sent).toBe(2);
      expect(
        result.calls[0]!.attempts.map(({ settlement, reported }) => [settlement, reported?.input]),
      ).toEqual([
        ['failed', measured ? 19 : undefined],
        ['response', 5],
      ]);
      expect(result.tokens.freshInput).toEqual({
        known: measured ? 24 : 5,
        incomplete: measured ? 0 : 1,
      });
    },
  );

  it('does not use an answer that is released after cancel', async () => {
    const entered = Promise.withResolvers<void>();
    const held = Promise.withResolvers<LLMResponse>();
    const fixture = recording(
      withRetry(
        provider(streaming, async () => {
          entered.resolve();
          return held.promise;
        }),
      ),
    );
    const controller = new AbortController();
    const reason = new Error('caller left');
    const rejected = expect(
      fixture.agent.run('fixture', { signal: controller.signal }),
    ).rejects.toBe(reason);
    try {
      await entered.promise;
      controller.abort(reason);
      await rejected;
      held.resolve(response());
      await new Promise<void>((resolve) => setImmediate(resolve));
      expect(fixture.read().tokens.freshInput.known).toBeNull();
      expect(
        fixture
          .read()
          .calls.flatMap((call) => call.attempts)
          .every((row) => !row.reported),
      ).toBe(true);
    } finally {
      held.resolve(response());
      await fixture.stop();
    }
  });
});

it.each([
  { input: 5, output: 3 },
  { input: 5, output: 3, inputBasis: 'fresh' },
  { input: 5, output: 3, final: true },
  { ...witnessed, input: '5' },
  { ...witnessed, input: undefined },
  { ...witnessed, output: -1 },
  { ...witnessed, thinking: 4 },
])('withholds usage without both attestations and numeric input/output: %j', async (usage) => {
  const result = await run(provider(false, async () => response(usage as LLMResponse['usage'])));
  expect(result.calls[0]!.attempts[0]!.reported).toBeUndefined();
  expect(result.tokens.freshInput).toEqual({ known: null, incomplete: 1 });
});

it('refuses a getter for the basis and keeps the normal delivery', async () => {
  let reads = 0;
  const usage = Object.defineProperty({ ...witnessed }, 'inputBasis', {
    get() {
      reads++;
      return 'fresh';
    },
  });
  const reply = response(usage);
  expect(readAttestedResponseUsage(reply)).toBeUndefined();
  expect(reads).toBe(0);
  const result = await run(provider(false, async () => reply));
  expect(result.calls[0]!.attempts[0]!.reported).toBeUndefined();
});

it('counts an attested fallback leaf once across two layers', async () => {
  const primary = provider(false, async () => {
    throw new Error('use second leaf');
  });
  const secondary = { ...provider(false, async () => response()), name: 'secondary' };
  const result = await run(withRetry(withFallback(primary, secondary), { maxAttempts: 1 }));
  expect(
    result.calls[0]!.attempts.map(({ provider, settlement, reported }) => [
      provider,
      settlement,
      reported?.input,
    ]),
  ).toEqual([
    ['fixture-leaf', 'failed', undefined],
    ['secondary', 'response', 5],
  ]);
  expect(result.tokens.freshInput).toEqual({ known: 5, incomplete: 1 });
});

it('never charges a nonterminal response or borrows the later complete payload', async () => {
  const result = await run({
    ...provider(false, async () => response()),
    async *stream() {
      yield { ...terminal(), done: false, content: 'partial' };
      yield { tokenIndex: 1, content: '', done: true };
    },
  });
  expect(
    result.calls[0]!.attempts.map(({ settlement, reported }) => [settlement, reported?.input]),
  ).toEqual([
    ['no-response', undefined],
    ['response', 5],
  ]);
  expect(result.tokens.freshInput).toEqual({ known: 5, incomplete: 1 });
});

it('ignores a terminal-looking frame returned only during iterator cleanup', async () => {
  const observed: UsageAttemptObservation[] = [];
  const hooks: LLMCallHooks = observeUsageAttempts({}, (event) => {
    observed.push(event);
    return () => {};
  });
  const leaf: LLMProvider = {
    ...provider(false, async () => response()),
    stream: () => ({
      [Symbol.asyncIterator]: () => ({
        next: async () => ({
          done: false,
          value: { tokenIndex: 0, content: 'partial', done: false },
        }),
        return: async () => ({ done: false, value: terminal() }),
      }),
    }),
  };
  const stream = withRetry(leaf, { maxAttempts: 1 }).stream!({ model, messages: [] }, hooks);
  const iterator = stream[Symbol.asyncIterator]();
  expect((await iterator.next()).value?.done).toBe(false);
  await iterator.return?.();
  expect(observed.filter((row) => row.kind === 'settle')).toEqual([
    expect.not.objectContaining({ responseUsage: expect.anything() }),
  ]);
});

it('prefers the real callback sent while closing after a terminal frame', async () => {
  const result = await run({
    ...provider(false, async () => response()),
    async *stream(_request, hooks) {
      try {
        yield terminal();
      } finally {
        hooks?.onUsageReported?.({ inputBasis: 'fresh', input: 21, final: true });
      }
    },
  });
  expect(result.calls[0]!.attempts).toHaveLength(1);
  expect(result.tokens.freshInput).toEqual({ known: 21, incomplete: 0 });
  expect(result.tokens.output).toEqual({ known: null, incomplete: 1 });
});

it('does not credit a parent response while an observed child is still outstanding', async () => {
  const entered = Promise.withResolvers<void>();
  const pending = Promise.withResolvers<LLMResponse>();
  let childRun: Promise<LLMResponse> | undefined;
  const child = withRetry(
    provider(false, async () => {
      entered.resolve();
      return pending.promise;
    }),
  );
  try {
    const result = await run(
      provider(false, async (request, hooks) => {
        childRun = child.complete(request, hooks);
        await entered.promise;
        return response();
      }),
    );
    expect(result.calls[0]!.attempts.map(({ settlement }) => settlement)).toEqual([
      'response',
      'unsettled',
    ]);
    expect(result.tokens.freshInput).toEqual({ known: null, incomplete: 2 });
  } finally {
    pending.resolve(response());
    await childRun;
  }
});

it('leaves terminal intervention accounting on the hook', () => {
  expect(
    readAttestedResponseUsage({
      ...response(),
      intervention: { outcome: 'blocked', code: 'fixture', filters: [] },
    }),
  ).toBeUndefined();
});

it.each([false, true])(
  'checks cancellation at settlement after seeing a terminal frame (%s)',
  (cancel) => {
    const observed: UsageAttemptObservation[] = [];
    const hooks = observeUsageAttempts({}, (event) => {
      observed.push(event);
      return () => {};
    });
    const controller = new AbortController();
    const attempt = requestAttempt(hooks, { model, messages: [], signal: controller.signal });
    attempt.observeChunk?.(terminal());
    if (cancel) controller.abort();
    attempt.close('no-response');
    const settled = observed.find((event) => event.kind === 'settle');
    expect(settled?.responseUsage).toEqual(cancel ? undefined : witnessed);
  },
);

describe.each(['primary', 'fallback'])('undecorated %s usage', (side) => {
  it.each([true, false])('retains only plain stream observations (getter: %s)', async (getter) => {
    const other = provider(false, async () => response());
    const leaf = {
      ...other,
      async *stream() {
        const chunk = terminal();
        yield getter
          ? Object.defineProperty(chunk, 'response', { enumerable: true, get: () => response() })
          : chunk;
      },
    };
    const pair = side === 'primary' ? withFallback(leaf, other) : withFallback(other, leaf);
    const result = await run(pair);
    expect(result.calls[0]!.attempts[0]!.reported).toEqual(getter ? undefined : witnessed);
  });

  it.each([true, false])(
    'tags thinking without admitting a computed count (getter: %s)',
    async (getter) => {
      const leaf = {
        ...provider(false, async () => {
          const raw = { ...response(), rawThinking: [{ type: 'thinking', thinking: 'fixture' }] };
          return getter
            ? Object.defineProperty(raw, 'usage', { enumerable: true, get: () => witnessed })
            : raw;
        }),
        thinkingHandler: { id: 'first', normalize: () => [] },
      };
      const other = provider(false, async () => {
        throw new Error('use other leaf');
      });
      const pair = side === 'primary' ? withFallback(leaf, other) : withFallback(other, leaf);
      const result = await run(pair);
      expect(result.calls[0]!.attempts.at(-1)!.reported).toEqual(getter ? undefined : witnessed);
    },
  );
});

it.each([true, false])(
  'bills the same yielded value it delivers on retry (first attested: %s)',
  async (attested) => {
    let reads = 0;
    const leaf: LLMProvider = {
      ...provider(false, async () => response()),
      stream: () => ({
        [Symbol.asyncIterator]: () => ({
          next: async () => ({
            done: false as const,
            get value() {
              const first = ++reads === 1;
              const input = first ? 91 : 5;
              const usage = first === attested ? { ...witnessed, input } : { input, output: 3 };
              return terminal({ ...response(usage), content: 'reply-' + input });
            },
          }),
          return: async () => ({ done: true, value: undefined }),
        }),
      }),
    };
    const fixture = recording(withRetry(leaf, { maxAttempts: 1 }));
    try {
      expect(await fixture.agent.run({ message: 'fixture' })).toBe('reply-91');
      expect(reads).toBe(1);
      expect(fixture.read().tokens.freshInput).toEqual(
        attested ? { known: 91, incomplete: 0 } : { known: null, incomplete: 1 },
      );
    } finally {
      await fixture.stop();
    }
  },
);
