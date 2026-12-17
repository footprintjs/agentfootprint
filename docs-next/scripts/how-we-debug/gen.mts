/**
 * Writes the data behind /how-we-debug from one real run and the read tools' real answers.
 *
 *   npm run gen:how-we-debug            (from docs-next/, after the library is built and installed)
 *
 * `scripts/test/how-we-debug.test.mts` records and reads the run again and fails when
 * the checked-in file differs from what the library gives back now.
 */
import { writeFileSync } from 'node:fs';
import { recordHowWeDebug } from './record.mts';

export const FIXTURE = new URL('../../components/home/how-we-debug/walk.json', import.meta.url);

/** The file as written: stable key order, two-space indent, a final newline. */
export const serialize = (data: unknown) => `${JSON.stringify(data, null, 2)}\n`;

if (process.argv.includes('--write')) {
  writeFileSync(FIXTURE, serialize(await recordHowWeDebug()));
  console.log(`[gen:how-we-debug] wrote ${FIXTURE.pathname}`);
}
