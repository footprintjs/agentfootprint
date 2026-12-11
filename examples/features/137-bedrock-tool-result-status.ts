/** A bounded tool result, runnable without AWS credentials or model calls. */
import { coverage, defineTool } from '../../src/index.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/137-bedrock-tool-result-status',
  title: 'Tool result coverage with Bedrock Converse',
  group: 'features',
  description: 'A completed subscription check returns its result and the limits of its coverage.',
  defaultInput: null,
  providerSlots: [],
  tags: ['features', 'tools', 'providers'],
};

// #region coverage
function subscriptionCoverage() {
  return coverage(
    { active: true },
    {
      checked: ['active subscriptions'],
      notChecked: [{ what: 'archived subscriptions', why: 'the archive was not queried' }],
    },
  );
}

export const checkSubscription = defineTool({
  name: 'check_subscription',
  description: 'Check the active subscription records.',
  inputSchema: { type: 'object', properties: {} },
  execute: subscriptionCoverage,
});
// #endregion coverage

export async function run() {
  return subscriptionCoverage();
}

if (isCliEntry(import.meta.url)) {
  run()
    .then(printResult)
    .catch((error: unknown) => {
      console.error(error);
      process.exitCode = 1;
    });
}
