/** Run with npm run example examples/features/structured-answer.ts. */
import {
  compareStructuredAnswers,
  decodeStructuredAnswer,
  orderedAnswerTuple,
} from '../../src/index.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/structured-answer',
  title: 'Compare structured answers during replay',
  group: 'features',
  description: 'Keep zero, false and null distinct while replaying an exact set of fields.',
  defaultInput: '{"open":false,"count":0,"next":null}',
  providerSlots: [],
  tags: ['features', 'validation'],
};

// #region replay
export async function run(input: string) {
  const draft = ['```json', '{"count": 0, "next": null, "open": false}', '```'].join('\n');
  const options = { allowJsonFence: true };
  const decoded = decodeStructuredAnswer(input, options);
  if (!decoded.ok) return decoded;

  // The replay consumer expects these three fields in this order.
  const row = orderedAnswerTuple(decoded.value, ['count', 'open', 'next']);
  if (
    !row ||
    typeof row[0] !== 'number' ||
    typeof row[1] !== 'boolean' ||
    (row[2] !== null && typeof row[2] !== 'string')
  )
    return 'Unexpected fields or types.';

  return { change: compareStructuredAnswers(draft, input, options), row };
}
// #endregion replay

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '').then(printResult, (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  });
}
