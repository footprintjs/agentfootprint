import type { AssessmentReason } from '../types.js';

/**
 * The same clauses with their calls NAMED — one per reason that rests on
 * calls, `{who}` being the calls in the app's own words (`lib/displayName.ts`
 * · `namedCalls`: the declared names, the rest counted — "loading the attached
 * data and 1 other call"). Used only when at least one of the reason's calls
 * declares a `displayName`; otherwise the clause above is said, word for word.
 * Each says what the record holds about those calls — never which part of the
 * answer leans on them, and never that the rest of it is unaffected. Written
 * with no pronoun that must agree with `{who}`, which may name one call or
 * several.
 */
export const NAMED_REASON_WORDS: Readonly<
  Partial<Record<Exclude<AssessmentReason, 'argument-assumed'>, (who: string) => string>>
> = {
  'argument-unverified': (who) =>
    `${who} ran with a value from the model, with no source on the record`,
  'argument-read': (who) =>
    `${who} ran with a value read into your words: the quoted words are on the record, the value is not in them`,
  'value-contingent': (who) =>
    `a value came from ${who}, whose results the model itself had set aside`,
  'coverage-gap': (who) => `${who} declared ground that was not checked or cannot be covered`,
  'declared-absent': (who) => `${who} reported no matching results`,
  'empty-undeclared': (who) => `${who} came back empty without saying what was searched`,
  'period-not-held': (who) =>
    `${who} read data that does not reach the time the question asked about`,
  'period-partly-held': (who) =>
    `${who} read data that covers only part of the time the question asked about`,
  'period-unknown': (who) => `${who} could not say what time the data covers`,
  'period-undeclared': (who) => `${who} did not say what time was covered`,
  'period-differs-from-asked': (who) =>
    `${who} read a different stretch of time than the one asked about`,
  'period-beyond-retention': (who) =>
    `${who} asked about time older than the source is declared to keep`,
  'sources-conflict': (who) => `results from ${who} disagree`,
  'declaration-overclaimed': (who) => `${who} declared more than was checked`,
  'unsupported-argument': (who) => `${who} ran with a value the run never served the model`,
  'column-type-mismatch': (who) => `${who} returned rows with a different type than declared`,
  'missing-column': (who) => `${who} returned rows without a declared column`,
};
