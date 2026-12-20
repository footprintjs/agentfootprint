import { expect, it } from 'vitest';
import {
  Agent,
  defineTool,
  observationVerification,
  explainRequestedFacts,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { recordRun, answerDelivery } from '../../../src/doors/observe.js';
import { primary, temperature, revision } from '../verification/observation/run.js';

it.each([
  ['failed', 'The temperature lookup failed.'],
  ['not-run', 'The temperature check didn’t run.'],
  [
    'omitted',
    'The lookup returned a result. I have no verified value for temperature in this answer.',
  ],
  ['denied', 'I can’t verify whether the temperature check ran.'],
  ['missing', 'I can’t verify whether the temperature check ran.'],
] as const)('settled and reopened lookup with %s observation', async (scenario, text) => {
  const content = JSON.stringify(scenario === 'omitted' ? {} : { tempF: 72 });
  const setup = observationVerification({
    task: 'station',
    revision,
    fields: [temperature],
    allowed: () => scenario !== 'denied',
    read: () => (scenario === 'missing' ? undefined : primary),
  });
  const agent = Agent.create({
    model: 'mock',
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        { toolCalls: [{ name: temperature.tool, id: primary.occurrence, args: {} }] },
        content,
      ],
    }),
    ...(scenario === 'not-run' && {
      permissionChecker: {
        name: 'gate',
        check: async () => ({ result: 'deny' as const, rationale: 'private' }),
      },
    }),
  })
    .tool(
      defineTool({
        name: temperature.tool,
        description: 'Read at noon',
        inputSchema: { type: 'object', properties: {} },
        execute() {
          if (scenario === 'failed') throw new Error('private');
          return primary.values;
        },
      }),
    )
    .outputSchema({ parse: (v) => v })
    .claims({ tempF: { entity: temperature.subject, field: 'tempF' } })
    .answerVerification({
      ...setup,
      base: {
        id: 'weather',
        version: '1',
        mode: 'observe',
        agentChecks: ['claims'],
        requestedFacts: {
          source: 'app',
          requestId: revision,
          items: [
            {
              field: 'tempF',
              origin: 'app',
              checkId: 'tempF:observation@1',
              tool: temperature.tool,
            },
          ],
        },
        validate: (v) => ({
          checks: [
            {
              id: 'shape',
              disposition: v && typeof v === 'object' ? 'checked-pass' : 'checked-fail',
            },
          ],
        }),
      },
    })
    .build();
  const recording = recordRun(agent);
  const authorize = () => ({ label: 'temperature', scoped: true });
  try {
    const result = await answerDelivery(agent, () => agent.run('Read the station'), {
      allowed: () => true,
      authorizeField: authorize,
    }).read();
    const saved = JSON.parse(JSON.stringify(recording.toRecording()));
    const report = saved.snapshot.sharedState.answerValidation;
    const rendered = explainRequestedFacts({ report, content, authorize });
    expect(rendered?.[0]).toMatchObject({ text, valueShown: false });
    expect(result).toEqual({
      kind: 'review',
      text: 'Unable to verify the full answer. Human judgment required.\n' + text,
    });
    expect(
      explainRequestedFacts({
        report,
        content,
        authorize: () => ({ label: 'temperature', scoped: false }),
      })?.[0].lookup,
    ).toBe('unavailable');
  } finally {
    recording.stop();
    await agent.shutdown();
  }
});
