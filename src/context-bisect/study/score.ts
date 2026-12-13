import { majority } from '../ablation.js';
import type { OutcomeComparator } from '../types.js';
import type { StudyComparison, StudyScore } from './types.js';

export function comparisons(
  input: StudyComparison['answerChanged'],
): [string, OutcomeComparator][] {
  if (input === 'exact') return [['exact', (a, b) => a !== b]];
  const entries = Object.entries(input);
  if (!entries.length || entries.some(([name, fn]) => !name.trim() || typeof fn !== 'function'))
    throw new TypeError('Name at least one comparator or select exact equality.');
  return entries;
}

/** Domain comparisons have no embedding axis. A mixed minority is still evidence of variance. */
export async function score(
  decisions: readonly [string, OutcomeComparator][],
  reference: string,
  control: readonly string[],
  intervention: readonly string[],
  check: () => void,
): Promise<StudyScore[]> {
  const results: StudyScore[] = [];
  for (const [name, changed] of decisions) {
    const count = async (values: readonly string[]) => {
      let flips = 0;
      for (const value of values) {
        check();
        const decision = await changed(reference, value);
        if (typeof decision !== 'boolean') throw new TypeError('Expected a boolean decision.');
        if (decision) flips++;
      }
      return { samples: values.length, flips };
    };
    const baseline = await count(control);
    const removal = await count(intervention);
    const baselineStable = baseline.flips === 0;
    const verdict = !baselineStable
      ? 'inconclusive'
      : majority(removal)
      ? 'confirmed'
      : removal.flips === 0
      ? 'not-confirmed'
      : 'inconclusive';
    results.push({ name, baseline, baselineStable, removal, verdict });
  }
  return results;
}
