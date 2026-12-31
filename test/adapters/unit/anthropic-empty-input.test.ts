import { describe, expect, it } from 'vitest';
import { browserAnthropic } from '../../../src/adapters/llm/BrowserAnthropicProvider.js';
import { invokeModelGateway } from '../../../src/adapters/llm/InvokeModelGatewayProvider.js';
import {
  type Fixture,
  request,
  fixture,
  providerFor,
  drain,
  gateway,
  wireResponse,
  startTool,
  fragment,
  stopTool,
} from './anthropicStreamFixture.js';

const closed = { type: 'object', properties: {}, additionalProperties: false };
const tool = { name: 'lookup', description: 'Static lookup.', inputSchema: closed };
describe.each(['sdk', 'browser', 'gateway'] as const)('%s zero-byte tool arguments', (mode) => {
  type Schema = Record<string, unknown>;
  /** One call of `lookup`. With `beside`, one more tool stands before it and one behind it. */
  function call(value: Fixture, schema: Schema = closed, beside?: Schema) {
    const stream = mode === 'gateway' ? gateway(value) : providerFor(mode, value);
    const neighbour = (name: string) => (beside ? [{ ...tool, name, inputSchema: beside }] : []);
    return drain(stream.provider, {
      ...request,
      tools: [...neighbour('first'), { ...tool, inputSchema: schema }, ...neighbour('last')],
    });
  }
  async function refused(value: Fixture, schema: Schema = closed, beside?: Schema) {
    const result = call(value, schema, beside);
    if (mode === 'gateway') {
      await expect(result).rejects.toMatchObject({ reason: 'malformed-tool-args' });
    } else {
      expect((await result).toolCalls[0]).toHaveProperty('argumentsFailure');
    }
  }

  it('accepts zero bytes of a completed call when the declaration requires nothing', async () => {
    const optional = { target: { type: 'string', description: 'Leave it out to read all.' } };
    for (const schema of [
      closed,
      { type: 'object' },
      { ...closed, additionalProperties: true },
      { ...closed, properties: optional },
      { ...closed, properties: optional, required: [] },
      { ...closed, title: 'Lookup', description: 'What to read.', $schema: 'a dialect', $defs: {} },
      { ...closed, $id: 'lookup', id: 'lookup', $comment: 'For us.', definitions: {} },
      { ...closed, default: {}, examples: [{}], deprecated: true, propertyNames: { maxLength: 9 } },
      { type: 'object', properties: undefined, required: undefined, minProperties: undefined },
    ])
      for (const parts of [[''], ['', ''], ['', '{', '}']]) {
        const response = await call(fixture({ parts }), schema);
        expect(response.toolCalls).toStrictEqual([{ id: 'same-id', name: 'lookup', args: {} }]);
        expect(response.replay?.lossy).not.toBe(true);
      }
  });

  it('preserves refusal when input is required, or may be for all this reader knows', async () => {
    for (const schema of [
      { ...closed, required: ['target'] },
      { ...closed, required: 'target' },
      { ...closed, minProperties: 1 },
      { ...closed, anyOf: [{ required: ['target'] }] },
      { ...closed, not: {} },
      { properties: {} },
      { ...closed, type: ['object', 'null'] },
    ]) {
      await refused(fixture({ parts: [''] }), schema);
    }
  });

  it('judges the tool that was called, not one beside it', async () => {
    const needing = { ...closed, required: ['target'] };
    await refused(fixture({ parts: [''] }), needing, closed);
    const { toolCalls } = await call(fixture({ parts: [''] }), closed, needing);
    expect(toolCalls).toStrictEqual([{ id: 'same-id', name: 'lookup', args: {} }]);
  });

  it('judges each call of one answer by its own tool', async () => {
    const needing = { ...closed, required: ['target'] };
    for (const [lookup, other] of [
      [closed, needing],
      [needing, closed],
    ] as const) {
      const value = fixture({ parts: [''] });
      value.events.splice(-2, 0, startTool(1, 'second', 'other'), fragment(1, ''), stopTool(1));
      value.final.content.push({ type: 'tool_use', id: 'second', name: 'other', input: {} });
      const stream = mode === 'gateway' ? gateway(value) : providerFor(mode, value);
      const result = drain(stream.provider, {
        ...request,
        tools: [
          { ...tool, inputSchema: lookup },
          { ...tool, name: 'other', inputSchema: other },
        ],
      });
      if (mode === 'gateway')
        await expect(result).rejects.toMatchObject({ reason: 'malformed-tool-args' });
      else
        expect((await result).toolCalls.map((one) => 'argumentsFailure' in one)).toEqual([
          lookup === needing,
          other === needing,
        ]);
    }
  });

  it('never discards actual bytes, an interrupted response or an initial value', async () => {
    for (const parts of [[' '], ['{'], ['', '{bad'], ['[]']]) await refused(fixture({ parts }));
    await refused(fixture({ parts: [''], closed: false }));
    await refused(fixture({ parts: [''], reason: 'max_tokens' }));
    await refused(fixture({ parts: [''], reason: 'end_turn' }));
    await expect(call(fixture({ parts: [''], stopped: false }))).rejects.toThrow();
    const initial = fixture({ parts: [''] });
    initial.events[1]!.content_block = {
      type: 'tool_use',
      name: 'lookup',
      id: 'same-id',
      input: { target: 'changed' },
    };
    await refused(initial);
  });

  it('requires a complete message with every block present and closed', async () => {
    const missing = fixture({ parts: [''] });
    delete missing.events[0]!.message;
    await refused(missing);
    const shifted = fixture({ parts: [''] });
    for (const event of shifted.events) if (event.index !== undefined) event.index = 2;
    await refused(shifted);
    const unclosed = fixture({ parts: [''] });
    const text = { type: 'text' as const, text: '' };
    unclosed.events.splice(-2, 0, { type: 'content_block_start', index: 1, content_block: text });
    unclosed.final.content.push(text);
    await refused(unclosed);
    const conflict = fixture({ parts: [''] });
    conflict.events.splice(-2, 0, { type: 'message_delta', delta: { stop_reason: 'max_tokens' } });
    await refused(conflict);
  });

  it('keeps each declaration unambiguous even with multiple tools', async () => {
    const value = fixture({ parts: [''] });
    const stream = mode === 'gateway' ? gateway(value) : providerFor(mode, value);
    const result = drain(stream.provider, { ...request, tools: [tool, tool] });
    if (mode === 'gateway')
      await expect(result).rejects.toMatchObject({ reason: 'malformed-tool-args' });
    else expect((await result).toolCalls[0]).toHaveProperty('argumentsFailure');
    await refused(value, { ...closed, properties: new Date(0) });
  });

  it('permits a ping and keeps interleaved calls in their original order', async () => {
    const value = fixture({ parts: [''] });
    value.events.splice(2, 0, startTool(1, 'second'), fragment(1, '{"x":1}'), stopTool(1), {
      type: 'ping',
    });
    value.final.content.push({ type: 'tool_use', id: 'second', name: 'lookup', input: { x: 1 } });
    expect((await call(value)).toolCalls).toStrictEqual([
      { id: 'same-id', name: 'lookup', args: {} },
      { id: 'second', name: 'lookup', args: { x: 1 } },
    ]);
  });
});

it('requires a matching SDK final message, tool identity and final input', async () => {
  for (const change of [
    { stop_reason: 'max_tokens' },
    { id: 'other' },
    { content: [{ type: 'tool_use' as const, id: 'same-id', name: 'lookup', input: { x: 1 } }] },
    { content: [{ type: 'tool_use' as const, id: 'other', name: 'lookup', input: {} }] },
  ]) {
    const value = fixture({ parts: [''] });
    Object.assign(value.final, change);
    const response = await drain(providerFor('sdk', value).provider, { ...request, tools: [tool] });
    expect(response.toolCalls[0]).toHaveProperty('argumentsFailure');
  }
});
it('does not recover after a streamed error', async () => {
  for (const mode of ['sdk', 'browser'] as const) {
    const value = fixture({ parts: [''] });
    value.events.splice(3, 0, { type: 'error' });
    const response = await drain(providerFor(mode, value).provider, { ...request, tools: [tool] });
    expect(response.toolCalls[0]).toHaveProperty('argumentsFailure');
  }
});
describe.each(['browser', 'gateway'] as const)('%s frame integrity', (mode) => {
  it.each(['null', '{', 'mismatch'])('rejects broken SSE data (%s)', async (damage) => {
    const body = await wireResponse(fixture({ parts: [''] })).text();
    const altered =
      damage === 'mismatch'
        ? body.replace(
            'event: content_block_stop',
            'event: ping\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{"}}\n\nevent: content_block_stop',
          )
        : body.replace('data: {"type":"message_stop"}', 'data: ' + damage);
    expect(altered).not.toBe(body);
    const fetch = async () =>
      new Response(altered, { headers: { 'content-type': 'text/event-stream' } });
    const provider =
      mode === 'browser'
        ? browserAnthropic({ apiKey: 'offline-placeholder', _fetch: fetch })
        : invokeModelGateway({
            baseUrl: 'https://gateway.example.test/bedrock',
            apiKeyHeader: 'api-key',
            apiKey: 'offline-placeholder',
            fetch,
          });
    const result = drain(provider, { ...request, tools: [tool] });
    if (mode === 'gateway')
      await expect(result).rejects.toMatchObject({
        reason: damage === '{' ? 'stream' : 'malformed-tool-args',
      });
    else expect((await result).toolCalls[0]).toHaveProperty('argumentsFailure');
  });
});
