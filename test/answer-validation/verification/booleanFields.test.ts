import { describe, it, expect } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  defineTool,
  toolFieldVerification,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { recordRun } from '../../../src/observe.js';

async function inspect(observed: unknown, claim: unknown, served: boolean, grant = true) {
  const plan = toolFieldVerification({
    task: 'status',
    revision: 'r1',
    source: { mode: 'tool', name: 'status' },
    ...(served && { projection: 'served' as const }),
    fields: [{ key: 'active', kind: 'boolean', from: 'reading' }],
    allowed: (id) => grant && (id === undefined || id === 'sample'),
    read: (occurrence) => ({
      occurrence,
      revision: 'r1',
      values: { active: served ? !observed : observed },
    }),
  });
  const agent = Agent.create({
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        { toolCalls: [{ id: 'sample', name: 'status', args: {} }] },
        { content: JSON.stringify({ active: claim }) },
      ],
    }),
    model: 'mock',
  })
    .tool(
      defineTool({
        name: 'status',
        description: 'Read a single status.',
        inputSchema: { type: 'object', properties: {} },
        execute: () => ({ active: observed }),
      }),
    )
    .outputSchema({ parse: (v) => v })
    .answerVerification({
      ...plan,
      base: {
        id: 'policy',
        version: '1',
        mode: 'enforce',
        validate: (value) => ({
          checks: [
            {
              id: 'shape',
              path: '/active',
              disposition:
                typeof (value as { active?: unknown }).active === 'boolean'
                  ? 'checked-pass'
                  : 'checked-fail',
            },
          ],
        }),
      },
    })
    .answerLayer()
    .build();
  const recorder = recordRun(agent);
  try {
    let delivered = false;
    try {
      await agent.run('Is it active?');
      delivered = true;
    } catch (e) {
      expect(e).toBeInstanceOf(AnswerValidationError);
    }
    const report = agent.answerValidation()!;
    expect(
      JSON.parse(JSON.stringify(recorder.toRecording())).snapshot.sharedState.answerValidation,
    ).toEqual(report);
    return { delivered, status: report.status };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

describe.each([true, false])('strict boolean fields with served projection %s', (served) => {
  it.each([true, false])('keeps %s distinct from missing or inverted status', async (value) => {
    expect(await inspect(value, value, served)).toEqual({ delivered: true, status: 'passed' });
    expect(await inspect(value, !value, served)).toEqual({ delivered: false, status: 'failed' });
    expect((await inspect(value, String(value), served)).delivered).toBe(false);
    expect((await inspect(value, undefined, served)).delivered).toBe(false);
    expect((await inspect(value, value, served, false)).delivered).toBe(false);
  });
  it.each([null, undefined, 0, 1, 'true', 'false'])(
    'never coerces %j into a boolean',
    async (observed) => {
      expect((await inspect(observed, false, served)).delivered).toBe(false);
    },
  );
});
