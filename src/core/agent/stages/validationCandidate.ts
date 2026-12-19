/** One application parse shared by the validators for this exact attempt. */
import type { TypedScope } from 'footprintjs';
import {
  applyWithJsonReader,
  type OutputSchemaParser,
} from '../../../answer-validation/outputSchema.js';
import { copyJson } from '../../../lib/boundedJson.js';
import { originalJson } from '../../../answer-validation/structured/original.js';
import type { AgentState } from '../types.js';

type Parser = OutputSchemaParser<unknown>;
type Scope = TypedScope<AgentState>;

function parse(raw: string, parser: Parser, limit: number, read: (json: string) => unknown) {
  let before: unknown;
  let started = Date.now();
  const parsed = applyWithJsonReader(raw, parser, (json) => {
    const input = read(json);
    // The parser may edit its input in place.
    // Exclude diagnostic bookkeeping from the app parser's timeout.
    const snapshotAt = Date.now();
    before = originalJson(json, input, limit);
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
