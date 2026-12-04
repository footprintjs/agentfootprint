import { canStageCodeInputs, listCodeFiles } from '../../src/index.js';
import { localCodeRunner } from '../../src/doors/providers.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

export const meta: ExampleMeta = {
  id: 'features/code-session-file-listing',
  title: 'List files in a code session',
  group: 'features',
  description:
    'Stage a named input, generate a report, and list the two directories within one opted-in local code session.',
  defaultInput: null,
  providerSlots: [],
  tags: ['feature', 'tools', 'code-interpreter', 'files'],
};

export async function run(): Promise<unknown> {
  // #region bounded-listing
  const session = await localCodeRunner({ listFiles: true }).start({ key: 'list-files-example' });
  try {
    if (!canStageCodeInputs(session)) throw new Error('Input staging is unavailable.');
    await session.stageInputs([{ name: 'dataset', data: 'region,total\nus,5\n' }]);
    const output = await session.execute({
      language: 'javascript',
      code:
        "const fs = require('node:fs'); const inputs = JSON.parse(process.env.AF_STAGED_INPUTS); " +
        "fs.writeFileSync('report.csv', fs.readFileSync(inputs.dataset));",
    });
    if (output.ok !== true) throw new Error('The report was not confirmed.');
    return {
      inputs: await listCodeFiles(session, { directory: 'af-inputs', maxEntries: 8 }),
      outputs: await listCodeFiles(session, { maxEntries: 8 }),
    };
  } finally {
    await session.stop();
  }
  // #endregion bounded-listing
}

if (isCliEntry(import.meta.url)) {
  run()
    .then(printResult)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
