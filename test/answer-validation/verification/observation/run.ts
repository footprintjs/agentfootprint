import { expect, vi } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  defineTool,
  type AgentRunCheckpoint,
  observationVerification,
  type ObservationField,
  type ObservationReceipt,
} from '../../../../src/index.js';
import { mock } from '../../../../src/providers.js';
import { assessAnswer, recordRun } from '../../../../src/observe.js';

export const now = '2026-12-19T12:00:00Z';
export const asOfMs = Date.parse(now);
export const revision = 'turn-2';
export const temperature = {
  key: 'tempF',
  tool: 'primary',
  subject: 'S1',
  unit: 'F',
  scope: 'noon',
};
export const sample = { subject: 'S1', unit: 'F', scope: 'noon', value: 72, measuredAtMs: asOfMs };
export const primary = { tool: 'primary', occurrence: 'one', revision, values: { tempF: sample } };

interface Example {
  fields: readonly ObservationField[];
  receipts: readonly ObservationReceipt[];
  calls?: readonly { name: string; id: string }[];
  answer: Record<string, unknown>;
  mode?: 'enforce' | 'observe';
  continueFrom?: AgentRunCheckpoint;
  typed?: (receipt: ObservationReceipt) => unknown;
  allowed?: (tool: string, occurrence?: string) => boolean;
  advisory?: boolean;
}

/** One run, one immutable host grant. The same fixtures drive the offline tool and
 * independently authorized reader. Only the latter supplies scoped observations. */
export async function run(example: Example) {
  const { fields, receipts, answer, mode = 'enforce', continueFrom } = example;
  const calls =
    example.calls ?? receipts.map(({ tool, occurrence }) => ({ name: tool, id: occurrence }));
  const read = vi.fn((tool: string, occurrence: string) =>
    receipts.find((receipt) => receipt.tool === tool && receipt.occurrence === occurrence),
  );
  const setup = observationVerification({
    task: 'monitor',
    revision,
    fields,
    allowed:
      example.allowed ??
      ((tool, id) =>
        id === undefined || receipts.some((r) => r.tool === tool && r.occurrence === id)),
    read,
  });
  const response = JSON.stringify(answer);
  const builder = Agent.create({
    model: 'mock',
    provider: mock({
      chunkDelayMs: 0,
      replies: [
        ...(calls.length ? [{ toolCalls: calls.map((c) => ({ ...c, args: {} })) }] : []),
        response,
      ],
    }),
  }).time({ zone: 'UTC' });
  for (const name of new Set(calls.map((call) => call.name))) {
    builder.tool(
      defineTool({
        name,
        description: 'Read one source.',
        inputSchema: { type: 'object', properties: {} },
        execute() {
          const receipt = receipts.find((r) => r.tool === name)!;
          return example.typed ? example.typed(receipt) : receipt.values;
        },
      }),
    );
  }
  if (example.advisory) builder.namesAndNumbersFromEvidence({ posture: 'assist', minDigits: 4 });
  const agent = builder
    .outputSchema({ parse: (value) => value })
    .claims(Object.fromEntries(fields.map((f) => [f.key, { entity: f.subject, field: f.key }])))
    .answerVerification({
      ...setup,
      base: {
        id: 'observations',
        version: '1',
        mode,
        agentChecks: ['claims'],
        requestedFacts: {
          source: 'app',
          requestId: revision,
          items: fields.map((f) => ({
            field: f.key,
            origin: 'app',
            checkId: f.key + ':observation@1',
            ...(!f.historicalOccurrence && { tool: f.tool }),
            ...(f.freshness && {
              time: { scope: f.scope, checkId: 'age.' + f.key + ':freshness@1' },
            }),
          })),
        },
        validate(value) {
          return {
            checks: [
              {
                id: 'scalar-fields',
                disposition: Object.values(value as object).every(
                  (v) => typeof v === 'number' || typeof v === 'boolean',
                )
                  ? 'checked-pass'
                  : 'checked-fail',
              },
            ],
          };
        },
      },
    })
    .build();
  const recorder = recordRun(agent);
  try {
    let content: string | undefined;
    try {
      const output = await agent.run({
        message: 'Report the requested observations.',
        time: { now },
        continueFrom,
      });
      if (typeof output === 'string') content = output;
    } catch (error) {
      expect(error).toBeInstanceOf(AnswerValidationError);
    }
    const delivered = content !== undefined;
    const report = agent.answerValidation()!;
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    expect(saved.snapshot.sharedState.answerValidation).toEqual(report);
    const reads = read.mock.calls.length;
    const reopened = assessAnswer(saved);
    if (delivered) expect(reopened.standing).toBe((await agent.assessment())?.standing);
    expect(read).toHaveBeenCalledTimes(reads);
    return { report, read, reopened, delivered, saved, content };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}
