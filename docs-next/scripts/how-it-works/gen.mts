/**
 * Writes the data behind /how-it-works from three real runs.
 *
 *   npm run gen:how-it-works            (from docs-next/, after the library is built and installed)
 *
 * `scripts/test/how-it-works.test.mts` runs the same agents again and fails when
 * the checked-in file differs from what they record now.
 */
import { writeFileSync } from 'node:fs';
import { recordHowItWorks } from './record.mts';

export const FIXTURE = new URL('../../components/home/how-it-works/runs.json', import.meta.url);

/** The file as written: stable key order, two-space indent, a final newline. */
export const serialize = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;

if (process.argv.includes('--write')) {
  writeFileSync(FIXTURE, serialize(await recordHowItWorks()));
  console.log(`[gen:how-it-works] wrote ${FIXTURE.pathname}`);
}
