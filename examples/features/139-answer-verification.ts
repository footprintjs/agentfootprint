/** Run with npm run example examples/features/139-answer-verification.ts. */
import { Agent, type AnswerVerificationSetup } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/139-answer-verification',
  title: 'Verify a reported count',
  group: 'features',
  description: 'Route a count to its verifier and compare it with the selected rows.',
  defaultInput: 'How many rows are selected?',
  providerSlots: [],
  tags: ['features', 'evidence'],
};

// #region verification
const rows = ['north', 'east', 'south'];
const source = { occurrence: 'selection7', revision: 'view7', data: rows.length };
const selector = { kind: 'count', scope: 'selection', contract: 'rows' };
const policy: AnswerVerificationSetup = {
  task: 'report',
  revision: source.revision,
  obligations: [{ ...selector, id: 'count', path: '/count' }],
  routes: [{ ...selector, task: 'report', verifier: 'integer@1', timeoutMs: 500 }],
  verifiers: [
    {
      key: 'integer@1',
      reasons: ['equal', 'different'],
      shows: 'support',
      compare({ value, evidence }) {
        return value === evidence.data
          ? { disposition: 'checked-pass', reason: 'equal' }
          : { disposition: 'checked-fail', reason: 'different' };
      },
    },
  ],
  allowed: (field, occurrence) =>
    field.scope === 'selection' && (occurrence === undefined || occurrence === source.occurrence),
  read: () => source,
  admit: ({ evidence, value }, decision) =>
    evidence.occurrence === source.occurrence &&
    evidence.data === rows.length &&
    decision.disposition !== 'unreachable' &&
    (value === rows.length) === (decision.disposition === 'checked-pass'),
};

export async function run(input: string): Promise<string> {
  const provider = mock({ respond: () => '{"count":3}' });
  const agent = Agent.create({ provider, model: 'fixture' })
    .outputSchema({
      parse(value) {
        const count = (value as { count?: unknown } | null)?.count;
        if (!Number.isSafeInteger(count)) throw new Error('Expected an integer count.');
        return { count };
      },
    })
    .answerVerification(policy)
    .build();
  try {
    await agent.run({ message: input });
    return JSON.stringify(await agent.assessment());
  } finally {
    await agent.shutdown();
  }
}
// #endregion verification

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '').then(printResult, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
