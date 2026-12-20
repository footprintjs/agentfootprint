import { describe, expect, it } from 'vitest';
import { Agent, defineTool, observationVerification } from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { answerDelivery } from '../../../src/doors/observe.js';
import { recordRun, assessAnswer } from '../../../src/observe.js';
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
async function paired(
  subject: string,
  discloseComparison: boolean,
  mode?: 'review' | 'strict',
  peerValue = 77,
  mask?: string,
) {
  const backup = {
    ...primary,
    tool: 'private-backup',
    occurrence: 'two',
    values: { tempF: { ...sample, subject, value: peerValue } },
  };
  const receipts = [primary, backup];
  const builder = Agent.create({
    model: 'mock',
    ...(mask && { redact: { fields: { answerValidation: [mask] } } }),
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
  const recorder = recordRun(agent);
  try {
    const delivered = await answerDelivery(
      agent,
      () => agent.run({ message: 'Read temperature', time: { now } }),
      {
        mode,
        allowed: () => true,
        authorizeField: () => ({ ...label, discloseComparison }),
      },
    ).read();
    const live = await agent.assessment();
    const replay = assessAnswer(JSON.parse(JSON.stringify(recorder.toRecording())));
    expect(replay.standing).toBe(live?.standing);
    return { delivered, report: agent.answerValidation()!, replay };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

const warning = 'Unable to verify the full answer. Human judgment required.\n';
const plain = 'The primary reading for temperature was 72°F.';
const limited = plain + ' I couldn’t verify it independently.';

describe('scalar delivery without a requested list', () => {
  it.each([
    ['S1', ' A second reading disagrees.'],
    ['S2', ' I couldn’t confirm this reading with a second source.'],
  ])(
    'qualifies the primary measurement under scoped permission, peer %s',
    async (subject, notice) => {
      const { delivered, report, replay } = await paired(subject, true);
      expect(report.requestedFacts).toBeUndefined();
      expect(replay.standing).toBe('not-sure');
      expect(replay.support).toBeUndefined();
      expect(delivered).toEqual({ kind: 'review', text: warning + plain + notice });
      expect(checkedValues(content, report, () => label)).toBe(limited);
      expect(checkedValues(content, report, () => undefined)).toBeUndefined();
      expect(checkedValues(content, report, () => ({ ...label, scoped: false }))).toBeUndefined();
    },
  );

  it.each(['S1', 'S2'])(
    'withholds an unresolved primary in strict mode, peer %s',
    async (subject) => {
      for (const grant of [false, true]) {
        const { delivered } = await paired(subject, grant, 'strict');
        expect(delivered).toEqual({ kind: 'withheld' });
      }
    },
  );

  it('still verifies matching measurements in strict mode', async () => {
    const { delivered, replay } = await paired('S1', false, 'strict', 72);
    expect(replay.standing).toBe('known');
    expect(delivered).toEqual({ kind: 'verified', text: 'temperature 72°F' });
  });

  it.each([72, 77])(
    'cannot infer agreement when the comparison is masked, peer value %i',
    async (peerValue) => {
      const { report } = await paired('S1', true, 'review', peerValue);
      const index = report.checks.findIndex((row) => row.id === 'tempF:observation@1');
      expect(index).toBeGreaterThanOrEqual(0);
      const { delivered, replay } = await paired(
        'S1',
        true,
        'review',
        peerValue,
        'checks.' + index + '.reason',
      );
      expect(replay.standing).toBe('not-sure');
      expect(delivered.kind).not.toBe('verified');
      expect(JSON.stringify(delivered)).not.toMatch(/disagree|second|72|77/);
    },
  );

  it('does not substitute a passing shape or time check for a masked comparison', async () => {
    const { delivered, report } = await paired('S1', false);
    expect(delivered).toEqual({
      kind: 'review',
      text: warning + limited,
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
