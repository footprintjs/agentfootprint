/**
 * Writes the data behind /how-it-stands from nine real runs.
 *
 *   npm run gen:how-it-stands            (from docs-next/, after the library is built and installed)
 *
 * `scripts/test/how-it-stands.test.mts` runs the same agents again and fails when
 * the checked-in file differs from what they record now.
 */
import { writeFileSync } from 'node:fs';
import { recordHowItStands } from './record.mts';

export const FIXTURE = new URL('../../components/home/how-it-stands/stands.json', import.meta.url);

/** The file as written: stable key order, two-space indent, a final newline. */
export const serialize = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;

if (process.argv.includes('--write')) {
  writeFileSync(FIXTURE, serialize(await recordHowItStands()));
  console.log(`[gen:how-it-stands] wrote ${FIXTURE.pathname}`);
}
