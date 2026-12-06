/**
 * Show the model the record's facts before its answer is delivered.
 * Mock-only: no network, credentials or paid model.
 * Run: npm run example -- examples/features/136-answer-review.ts
 */
import { Agent, defineTool } from '../../src/index.js';
import { mock } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/136-answer-review',
  title: 'Answer review — show the recorded facts before the answer',
  group: 'features',
  description:
    'A lookup comes back empty and the draft overclaims. The review shows the model the recorded fact once; the model revises its own answer.',
  defaultInput: 'Where does Alice live?',
  providerSlots: [],
  tags: ['features', 'evidence', 'honesty'],
};

const lookup = defineTool({
  name: 'directory_lookup',
  description: 'Look a person up in the staff directory.',
  inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] },
  // The directory has no entry, and the tool does not say what it searched.
  execute: () => [],
});

export async function run(input: string): Promise<string> {
  const draft = 'Alice lives in Paris.';
  const revised = 'The directory lookup came back empty, so I could not find where Alice lives.';
  const provider = mock({
    replies: [
      { content: '', toolCalls: [{ id: 'c1', name: 'directory_lookup', args: { name: 'Alice' } }] },
      { content: draft },
      { content: revised },
    ],
  });
  // #region review
  const agent = Agent.create({ provider, model: 'mock' })
    .tool(lookup)
    .answerReview({ show: 'facts' })
    .build();

  agent.on('agentfootprint.answer.assessed', ({ payload }) => {
    // Names and counts only: { mode: 'facts', fired: true, shownFacts: 1, shownClaims: 0 }
    console.log('[answer review]', JSON.stringify(payload.review));
  });

  // The draft is never edited: the model saw the recorded fact once, in a
  // request-only system instruction, and wrote its own answer.
  const answer = await agent.run({ message: input });
  console.log(answer);
  // #endregion review
  // The answer layer still assesses the delivered answer: its standing line
  // stays the deterministic floor.
  const expected = `${revised}\n\n---\n\nNot sure — a lookup came back empty without saying what it searched.`;
  if (answer !== expected)
    throw new Error('Expected the model’s revised answer followed by the standing line.');
  return answer;
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
