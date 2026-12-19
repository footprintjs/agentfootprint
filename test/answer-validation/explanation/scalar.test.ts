import { describe, expect, it } from 'vitest';
import { Agent, defineTool, observationVerification } from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { answerDelivery } from '../../../src/doors/observe.js';
import { checkedValues } from '../../../src/hosting/answerDelivery/values.js';
import {
  asOfMs,
  now,
  primary,
  revision,
  sample,
  temperature,
} from '../verification/observation/run.js';

const label = { label: 'temperature', unit: '°F', scoped: true };
const content = '{"tempF":72}';
async function paired(subject: string, discloseComparison: boolean) {
  const backup = {
    ...primary,
    tool: 'private-backup',
    occurrence: 'two',
    values: { tempF: { ...sample, subject, value: 77 } },
  };
  const receipts = [primary, backup];
  const builder = Agent.create({
    model: 'mock',
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        { toolCalls: receipts.map((r) => ({ name: r.tool, id: r.occurrence, args: {} })) },
        content,
      ],
    }),
  }).time({ zone: 'UTC' });
  for (const receipt of receipts)
    builder.tool(
      defineTool({
        name: receipt.tool,
        description: 'Read temperature',
        inputSchema: { type: 'object', properties: {} },
        execute: () => receipt.values,
      }),
    );
  const agent = builder
    .outputSchema({ parse: (v) => v })
    .answerVerification({
      ...observationVerification({
        task: 'monitor',
        revision,
        fields: [
          {
            ...temperature,
            compare: { tool: backup.tool, policy: 'primary' },
            freshness: { asOfMs, maxAgeMs: 30_000 },
          },
        ],
        allowed: () => true,
        read: (tool, id) => receipts.find((r) => r.tool === tool && r.occurrence === id),
      }),
      base: {
        mode: 'enforce',
        id: 'readings',
        version: '1',
        validate: (value) => ({
          checks: [
            {
              id: 'scalar',
              path: '/tempF',
              disposition:
                typeof (value as { tempF: unknown }).tempF === 'number'
                  ? 'checked-pass'
                  : 'checked-fail',
            },
          ],
        }),
      },
    })
    .build();
  try {
    const delivered = await answerDelivery(
      agent,
      () => agent.run({ message: 'Read temperature', time: { now } }),
      {
        mode: 'strict',
        allowed: () => true,
        authorizeField: () => ({ ...label, discloseComparison }),
      },
    ).read();
    return { delivered, report: agent.answerValidation()! };
  } finally {
    await agent.shutdown();
  }
}

describe('scalar delivery without a requested list', () => {
  it.each([
    ['S1', ' A second reading disagrees.'],
    ['S2', ' I couldn’t confirm this reading with a second source.'],
  ])(
    'qualifies the primary measurement under scoped permission, peer %s',
    async (subject, notice) => {
      const { delivered, report } = await paired(subject, true);
      expect(report.requestedFacts).toBeUndefined();
      const plain = 'The primary reading for temperature was 72°F.';
      expect(delivered).toEqual({ kind: 'verified', text: plain + notice });
      expect(checkedValues(content, report, () => label)).toBe(plain);
      expect(checkedValues(content, report, () => undefined)).toBeUndefined();
      expect(checkedValues(content, report, () => ({ ...label, scoped: false }))).toBeUndefined();
    },
  );

  it('does not substitute a passing shape or time check for a masked comparison', async () => {
    const { delivered, report } = await paired('S1', false);
    expect(delivered).toEqual({
      kind: 'verified',
      text: 'The primary reading for temperature was 72°F.',
    });
    const check = report.checks.find((row) => row.id === 'tempF:observation@1') as {
      reason?: string;
      supportSource?: string;
      id: string;
    };
    expect(check.reason).toBe('primary-disputed');
    delete check.reason;
    const render = () =>
      checkedValues(content, report, () => ({ ...label, discloseComparison: true }));
    expect(render()).toBeUndefined();
    check.reason = 'private-source';
    expect(render()).toBeUndefined();
    check.reason = 'primary-disputed';
    delete check.supportSource;
    expect(render()).toBeUndefined();
    check.id = 'REDACTED';
    expect(render()).toBeUndefined();
  });
});
