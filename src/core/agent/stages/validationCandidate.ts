/** One application parse shared by the validators for this exact attempt. */
import type { TypedScope } from 'footprintjs';
import {
  applyWithJsonReader,
  type OutputSchemaParser,
} from '../../../answer-validation/outputSchema.js';
import { copyJson } from '../../../lib/boundedJson.js';
import { utf8Length } from '../../../lib/utf8.js';
import { sameDecimalValue } from '../evidence/numberPrecision.js';
import type { AgentState } from '../types.js';

type Parser = OutputSchemaParser<unknown>;
type Scope = TypedScope<AgentState>;

// Inspect only valid JSON. Count object members outside strings before and
// after decoding. Any duplicate (including escaped spellings) loses a member.
// A lossy number or an ambiguous input can never establish "unchanged".
function original(json: string, value: unknown, limit: number): unknown {
  if (json.length > limit || utf8Length(json) > limit) return;
  try {
    const copy = copyJson(value, limit, true);
    let members = 0;
    for (let i = 0; i < json.length; i++) {
      if (json[i] === '"') {
        while (++i < json.length && json[i] !== '"') if (json[i] === '\\') i++;
      } else if (json[i] === ':') members++;
      else if (json[i] === '-' || (json[i] >= '0' && json[i] <= '9')) {
        const start = i;
        while (i + 1 < json.length && /[0-9eE.+-]/u.test(json[i + 1])) i++;
        const token = json.slice(start, i + 1);
        const number = Number(token);
        if (
          (Number.isInteger(number) && !Number.isSafeInteger(number)) ||
          !sameDecimalValue(token, String(number))
        )
          return;
      }
    }
    const count = (item: unknown): void => {
      if (!item || typeof item !== 'object') return;
      if (!Array.isArray(item)) members -= Object.keys(item).length;
      for (const child of Object.values(item)) count(child);
    };
    count(copy);
    return members === 0 ? copy : undefined;
  } catch {
    return;
  }
}

function parse(raw: string, parser: Parser, limit: number, read: (json: string) => unknown) {
  let before: unknown;
  let started = Date.now();
  const parsed = applyWithJsonReader(raw, parser, (json) => {
    const input = read(json);
    // The parser may edit its input in place.
    // Exclude diagnostic bookkeeping from the app parser's timeout.
    const snapshotAt = Date.now();
    before = original(json, input, limit);
    started += Date.now() - snapshotAt;
    return input;
  });
  const elapsed = Math.max(0, Date.now() - started);
  let value: unknown;
  try {
    value = copyJson(parsed, limit, true);
  } catch {
    // Preserve the distinction between schema rejection and a schema that
    // returned a non-JSON candidate. The latter fails JSON admission below.
    value = undefined;
  }
  return { before, value, elapsed };
}

type Parsed = ReturnType<typeof parse>;

/** One native component's optional reliability handoff. Reset before every
 * provider invocation. Failed and replaced responses cannot supply a parse. */
export class ValidationPrecheck {
  private accepted?: { raw: string; parser: Parser; iteration: number; result: Parsed };

  constructor(private readonly limit: number) {}

  reset() {
    this.accepted = undefined;
  }

  check(raw: string, parser: Parser, iteration: number) {
    const result = parse(raw, parser, this.limit, JSON.parse);
    this.accepted = { raw, parser, iteration, result };
  }

  take() {
    const accepted = this.accepted;
    this.reset();
    return accepted;
  }
}

interface RouteCapture {
  readonly parser: Parser;
  readonly limit: number;
  readonly precheck: ReturnType<ValidationPrecheck['take']>;
  accepted?: { attempt: number; text: string; result: Parsed };
}

const captures = new WeakMap<object, RouteCapture>();

export function prechecked(scope: Scope, raw: string, parser: Parser) {
  const prior = captures.get(scope)?.precheck;
  return prior &&
    prior.iteration === scope.iteration &&
    prior.parser === parser &&
    prior.raw === raw
    ? prior.result
    : undefined;
}

/** Both checks run inside this one Route invocation. Nothing from a re-ask,
 * a different parser or a different candidate is eligible for reuse. */
export async function validationRoute<T>(
  scope: Scope,
  parser: Parser,
  limit: number,
  precheck: ValidationPrecheck | undefined,
  decide: (scope: Scope) => T | Promise<T>,
) {
  const capture: RouteCapture = { parser, limit, precheck: precheck?.take() };
  captures.set(scope, capture);
  try {
    const branch = await decide(scope);
    const accepted = capture.accepted;
    const draft =
      branch === 'final' &&
      accepted &&
      accepted.text === scope.llmLatestContent &&
      accepted.attempt === scope.outputAttempts?.length
        ? accepted
        : undefined;
    return { branch, draft };
  } finally {
    captures.delete(scope);
  }
}

/** Leave the normal draft in place for the evidence gate. Typed time checks
 * already require canonical output before judging, and keep their own stricter
 * numeric reader and admission rules. */
export function captureValidationCandidate(
  scope: Scope,
  parser: Parser,
  attempt: number,
  time?: { read(json: string): unknown; admit(value: unknown): string },
): boolean {
  const capture = captures.get(scope);
  if (!capture) return false;
  if (capture.parser !== parser) throw new Error('Validation parser changed during Route.');
  const raw = scope.llmLatestContent;
  const prior = time ? undefined : prechecked(scope, raw, parser);
  const result = prior ?? parse(raw, parser, capture.limit, time?.read ?? JSON.parse);
  const text = time ? time.admit(result.value) : raw;
  if (text !== raw) scope.llmLatestContent = text;
  capture.accepted = { attempt, text, result };
  return true;
}
