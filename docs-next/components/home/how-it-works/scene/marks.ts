/**
 * Which lines of the record hold an outcome, and what it was: a call that finished or failed, a gap a tool declared,
 * a check that passed or failed. Read from the entry's own values only; a line that holds no outcome has no mark.
 */
import type { HowRun, RecordEntry } from '../types';
import type { Mark } from './palette';

const valueOf = (entry: RecordEntry | undefined, key: string) => entry?.fields.find(([k]) => k === key)?.[1];
const disposition = (value: string | undefined): Mark | null => (value === 'checked-pass' ? 'pass' : value === 'checked-fail' ? 'fail' : null);

export function markOf(entry: RecordEntry, run: HowRun): Mark | null {
  switch (entry.key) {
    case 'settledToolCalls':
      if (valueOf(entry, 'execution') === 'threw') return 'fail';
      if (valueOf(entry, 'empty') === 'declared-absent') return 'gap';
      return valueOf(entry, 'execution') === 'returned' ? 'pass' : null;
    case 'coverageDeclared':
      return 'gap';
    case 'answerValidation':
      if (entry.from === 'framework') return valueOf(entry, 'status') === 'passed' ? 'pass' : valueOf(entry, 'status') === 'failed' ? 'fail' : null;
      return disposition(valueOf(entry, 'disposition'));
    case 'standVerifierDecision':
      return disposition(valueOf(run.entries.find((e) => e.id === entry.points), 'disposition'));
    case 'history':
      return valueOf(entry, 'toolResultExecution') === 'threw' ? 'fail' : null;
    default:
      return null;
  }
}

export const GLYPH: Record<Mark, string> = { pass: '✓', fail: '✕', gap: '!' };
