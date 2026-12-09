/**
 * findings/declaration — the ONE reader of a `_findings` value: every field
 * checked against its vocabulary, a field that fails dropped and COUNTED,
 * nothing defaulted, and each drop named (`DeclarationFault`, bounded) so a
 * refusal can tell the model which field to correct.
 *
 * Shared by both peels (`reserved.ts · splitFindings` for a tool call,
 * `peel.ts · peelAnswerFindings` for an answer) and by the declared-sources
 * corpus (`honesty/sourceCorpus.ts`). Pure: no scope, no I/O.
 */

import { readSources } from '../arguments/sources.js';
import { hasOwn, isOneOf, isPlainObject, type PlainObject } from './plainJson.js';
import {
  BASIS_VALUES,
  EXPECT_VALUES,
  RESERVED_ARGUMENT,
  STANDING_VALUES,
  type Basis,
  type DeclaredAssertion,
  type Expect,
  type FindingsDeclaration,
  type PreviousStanding,
  type Standing,
} from './types.js';

/**
 * One dropped part of `_findings`: WHERE (a path of the library's own field
 * names and array indices — never a value or key the model wrote) and WHAT it
 * must be (fixed text). Safe to hand back to the model in a refusal.
 */
export interface DeclarationFault {
  readonly field: string;
  readonly problem: string;
}

/** At most this many faults are kept per read; `malformed` still counts all. */
export const MAX_DECLARATION_FAULTS = 8;

/** Counts every drop and keeps the first {@link MAX_DECLARATION_FAULTS}. */
class Faults {
  count = 0;
  readonly kept: DeclarationFault[] = [];
  add(field: string, problem: string): void {
    this.count += 1;
    if (this.kept.length < MAX_DECLARATION_FAULTS) this.kept.push({ field, problem });
  }
}

const oneOf = (values: readonly string[]) => `must be one of: ${values.join(', ')}`;

/** @internal — shared with `peel.ts`. */
export interface ReadDeclaration {
  readonly declaration?: FindingsDeclaration;
  /** Entries and fields dropped as malformed. */
  readonly malformed: number;
  /** Which, and why — the first {@link MAX_DECLARATION_FAULTS}; present only when `malformed > 0`. */
  readonly faults?: readonly DeclarationFault[];
  /**
   * Of `malformed`, the `from` entries dropped — set only when `from` was read
   * (the declared-sources arm), so the inputs layer can carry the count on an
   * argument row when the call files no basis row.
   */
  readonly sourcesMalformed?: number;
}

/** Which optional parts of `_findings` a reader reads. Absent → none (the declaration as it always was). */
export interface DeclarationArms {
  /** `_findings.from` — the declared-sources arm (honesty layer 2): `.findings({ argumentSources:
   *  true })` or `.inputsLayer({ argumentSources: true })`. */
  readonly argumentSources?: boolean;
}

function isDeclaredAssertion(value: unknown): value is DeclaredAssertion {
  if (!isPlainObject(value) || !hasOwn(value, 'value')) return false;
  const subject = value.subject;
  return (
    isPlainObject(subject) &&
    typeof subject.kind === 'string' &&
    typeof subject.id === 'string' &&
    typeof value.predicate === 'string'
  );
}

/** One `previous[]` entry: the identity and the standing are required; the rest is checked per field. */
function readPrevious(raw: unknown, at: string, faults: Faults): PreviousStanding | undefined {
  if (!isPlainObject(raw) || typeof raw.toolCallId !== 'string') {
    faults.add(at, 'must be an object with toolCallId (a string)');
    return undefined;
  }
  if (!isOneOf<Standing>(raw.standing, STANDING_VALUES)) {
    faults.add(`${at}.standing`, oneOf(STANDING_VALUES));
    return undefined;
  }
  const entry: {
    toolCallId: string;
    standing: Standing;
    sought?: boolean;
    assertions?: DeclaredAssertion[];
    settles?: string;
    line?: string;
  } = { toolCallId: raw.toolCallId, standing: raw.standing };
  if (raw.sought !== undefined) {
    if (typeof raw.sought === 'boolean') entry.sought = raw.sought;
    else faults.add(`${at}.sought`, 'must be a boolean');
  }
  if (raw.settles !== undefined) {
    if (typeof raw.settles === 'string') entry.settles = raw.settles;
    else faults.add(`${at}.settles`, 'must be a string');
  }
  if (raw.line !== undefined) {
    if (typeof raw.line === 'string') entry.line = raw.line;
    else faults.add(`${at}.line`, 'must be a string');
  }
  if (raw.assertions !== undefined) {
    if (!Array.isArray(raw.assertions)) faults.add(`${at}.assertions`, 'must be an array');
    else {
      const assertions: DeclaredAssertion[] = [];
      for (const [j, a] of raw.assertions.entries()) {
        if (isDeclaredAssertion(a)) {
          assertions.push({
            subject: { kind: a.subject.kind, id: a.subject.id },
            predicate: a.predicate,
            value: a.value,
          });
        } else
          faults.add(
            `${at}.assertions[${j}]`,
            'must be { subject: { kind, id } (strings), predicate (a string), value }',
          );
      }
      entry.assertions = assertions;
    }
  }
  return entry;
}

/**
 * The one validator both peels share. Enum-checks every field; a field that
 * fails is dropped and counted; nothing is defaulted. No `declaration` comes
 * back when nothing readable survived.
 *
 * `arms.argumentSources` (honesty layer 2) also reads `from` — judged against
 * the call's own arguments (`args`, `_findings` taken off) by
 * `arguments/sources.ts` · `readSources` — and counts a `from`-only
 * declaration as readable. Unarmed, `from` is ignored exactly as any unknown
 * key is, so a `.findings()`-only agent reads the bytes it always read.
 */
/** @internal — shared with `peel.ts`. */
export function readDeclaration(
  raw: unknown,
  arms?: DeclarationArms,
  args?: PlainObject,
): ReadDeclaration {
  const faults = new Faults();
  if (!isPlainObject(raw)) {
    faults.add(RESERVED_ARGUMENT, 'must be an object');
    return { malformed: faults.count, faults: faults.kept };
  }
  const out: {
    basis?: Basis;
    expect?: Expect;
    proposition?: string;
    predicts?: string;
    previous?: PreviousStanding[];
    from?: FindingsDeclaration['from'];
  } = {};
  if (raw.basis !== undefined) {
    if (isOneOf<Basis>(raw.basis, BASIS_VALUES)) out.basis = raw.basis;
    else faults.add('basis', oneOf(BASIS_VALUES));
  }
  if (raw.expect !== undefined) {
    if (isOneOf<Expect>(raw.expect, EXPECT_VALUES)) out.expect = raw.expect;
    else faults.add('expect', oneOf(EXPECT_VALUES));
  }
  // The two one-line texts: a string is kept as written (the ROW clips, not
  // the peel — `ledger.ts · basisRowFrom`); anything else is dropped and counted.
  if (raw.proposition !== undefined) {
    if (typeof raw.proposition === 'string') out.proposition = raw.proposition;
    else faults.add('proposition', 'must be a string');
  }
  if (raw.predicts !== undefined) {
    if (typeof raw.predicts === 'string') out.predicts = raw.predicts;
    else faults.add('predicts', 'must be a string');
  }
  if (raw.previous !== undefined) {
    if (!Array.isArray(raw.previous)) faults.add('previous', 'must be an array');
    else {
      const previous: PreviousStanding[] = [];
      for (const [i, item] of raw.previous.entries()) {
        const entry = readPrevious(item, `previous[${i}]`, faults);
        if (entry !== undefined) previous.push(entry);
      }
      out.previous = previous;
    }
  }
  let sourcesMalformed: number | undefined;
  if (arms?.argumentSources === true && raw.from !== undefined) {
    const read = readSources(raw.from, args ?? {}, (index, problem) =>
      faults.add(index === undefined ? 'from' : `from[${index}]`, problem),
    );
    sourcesMalformed = read.malformed;
    if (Array.isArray(raw.from)) out.from = read.from;
  }
  const readable =
    out.basis !== undefined ||
    out.expect !== undefined ||
    out.proposition !== undefined ||
    out.predicts !== undefined ||
    out.previous !== undefined ||
    out.from !== undefined;
  return {
    ...(readable && { declaration: out }),
    malformed: faults.count,
    ...(faults.count > 0 && { faults: faults.kept }),
    ...(sourcesMalformed !== undefined && { sourcesMalformed }),
  };
}
