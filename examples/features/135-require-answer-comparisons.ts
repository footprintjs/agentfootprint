/** Run with npm run example examples/features/135-require-answer-comparisons.ts. */
import {
  Agent,
  AnswerValidationError,
  type AnswerValidationOptions,
  type OutputSchemaParser,
} from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/135-require-answer-comparisons',
  title: 'Require comparisons for answer fields',
  group: 'features',
  description: 'Withhold an answer when a field required by the app received no comparison.',
  defaultInput: 'Can I see the log for the last hour?',
  providerSlots: [],
  tags: ['features', 'evidence'],
};

interface LogReply {
  readonly logAvailable: boolean;
  readonly answer: string;
}
const schema: OutputSchemaParser<LogReply> = {
  parse(value) {
    const candidate = value as Partial<LogReply> | null;
    if (typeof candidate?.logAvailable !== 'boolean' || typeof candidate.answer !== 'string')
      throw new Error('Expected availability and a reply.');
    return { logAvailable: candidate.logAvailable, answer: candidate.answer };
  },
};

// #region required
const policy: AnswerValidationOptions<LogReply> = {
  id: 'log-reply',
  version: '1',
  requiredPaths: ['/logAvailable', '/answer'],
  validate(candidate) {
    // The fixture has no log. This check covers the flag only.
    return {
      checks: [
        {
          id: 'availability',
          path: '/logAvailable',
          comparedWith: { record: 'incident-log-index', shows: 'support' },
          disposition: candidate.logAvailable ? 'checked-fail' : 'checked-pass',
        },
      ],
    };
  },
};
// #endregion required

export async function run(input: string): Promise<string> {
  const provider = mock({
    reply: '{"logAvailable":false,"answer":"12:07: Storage paths failed."}',
  });
  const agent = Agent.create({ provider, model: 'fixture' })
    .outputSchema(schema)
    .answerValidation(policy)
    .build();
  try {
    await agent.run({ message: input });
  } catch (error) {
    if (!(error instanceof AnswerValidationError)) throw error;
    if (error.report.unverifiedRequiredPaths?.join() !== '/answer') throw error;
    return 'Withheld because /answer received no comparison.';
  }
  throw new Error('Expected the unchecked answer to be withheld.');
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '').then(printResult, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
