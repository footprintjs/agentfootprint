import {
  explainRequestedFacts,
  type RequestedFactDisplay,
} from '../../answer-validation/explanation/index.js';
import { observationSupport } from '../../answer-validation/verification/observation/support.js';
import { knownScope } from '../../answer-validation/scope/read.js';
import type { AnswerValidationReport, AnswerCheck } from '../../answer-validation/types.js';
import { isPlaceholder } from '../../redaction/marker.js';
import type { AnswerDeliveryOptions } from './decision.js';
import type { DeliverySurface } from './guarded.js';

/** @inline */
export interface CheckNotesOptions {
  /** Recheck the recipient's access to these extra details on every read. */
  readonly allow: (surface: DeliverySurface) => boolean;
  /** Approved public display name for this field in this turn. Never return a raw identifier. */
  readonly sourceLabel?: (field: string, surface: DeliverySurface) => string | undefined;
}

interface Evidence {
  readonly content: string;
  readonly report: AnswerValidationReport;
  readonly grant: Grant;
  readonly current: () => boolean;
}

type Author = 'model' | 'framework';
type Grant = NonNullable<AnswerDeliveryOptions['authorizeField']>;

// Matching strings alone cannot distinguish two equal readings for
// different fields. Pin the exact grants used to produce each projection.
export function fieldGrants(authorize: Grant | undefined) {
  if (!authorize) return;
  const shown = new Map<string, RequestedFactDisplay>();
  return {
    shown,
    read(field: string) {
      const display = authorize(field);
      if (!display) return;
      const { label, unit, scoped, discloseComparison } = display;
      const snapshot = { label, unit, scoped, discloseComparison };
      shown.set(field, snapshot);
      return snapshot;
    },
    signature: () => JSON.stringify([...shown]),
  };
}

function safe(label: string | undefined): label is string {
  return (
    typeof label === 'string' &&
    !!label.trim() &&
    label.length <= 100 &&
    !/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(label) &&
    !isPlaceholder(label.trim())
  );
}

function describe(
  { report, content }: Evidence,
  grant: Grant,
  source: (field: string) => string | undefined,
) {
  const matched = (
    field: string,
    display: RequestedFactDisplay,
    checks: readonly AnswerCheck[],
    period = false,
  ) => {
    const name = source(field);
    const where = safe(name) ? ' (' + name.trim() + ')' : '';
    const limit = checks.some((x) => observationSupport(x) === 'attributed');
    const scope = period ? ' for the requested period' : '';
    const status = limit ? 'matched only the primary reading' : 'passed the recorded check';
    return 'The ' + display.label + ' value ' + status + scope + where + '.';
  };
  const lines: string[] = [];
  if (report.requestedFacts) {
    // Pair grants with the reader's authorized rows only. Unavailable rows
    // cannot supply a source name, even when another field was verified.
    const shown: { field: string; display: RequestedFactDisplay }[] = [];
    const parts = explainRequestedFacts({
      report,
      content,
      authorize(field) {
        const display = grant(field);
        if (display?.scoped !== true || !safe(display.label)) return;
        shown.push({ field, display });
        return display;
      },
    });
    if (!parts || parts.length !== shown.length) return;
    for (const [i, part] of parts.entries()) {
      const { field, display } = shown[i];
      if (!part.valueShown) {
        lines.push(part.text);
        continue;
      }
      if (part.checkIndex === undefined) return;
      lines.push(
        matched(field, display, [report.checks[part.checkIndex]], part.time === 'supported'),
      );
    }
  } else {
    const { scope } = knownScope(report, report.candidateDigest ?? '');
    if (!scope?.fields.length) return;
    for (const { field, checkIndexes } of scope.fields) {
      const display = grant(field);
      if (display?.scoped !== true || !safe(display.label)) return;
      lines.push(
        matched(
          field,
          display,
          checkIndexes.map((i) => report.checks[i]),
        ),
      );
    }
  }
  return lines;
}

/** A private view of the same settlement. Never starts a turn or consumes an answer. */
export function checkNotes(
  options: CheckNotesOptions | undefined,
  grant: Grant | undefined,
  allowed: (surface: DeliverySurface) => boolean,
) {
  const delivered = new Map<DeliverySurface, Author | undefined>();
  let settled: Evidence | undefined;
  return {
    capture:
      options && grant
        ? (source: Evidence) => {
            settled = source;
          }
        : undefined,
    delivered(surface: DeliverySurface, author?: Author) {
      if (settled) delivered.set(surface, author);
    },
    read(surface: DeliverySurface): readonly string[] | undefined {
      const source = settled;
      if (!options || !grant || !source || !delivered.has(surface)) return;
      try {
        const permitted = () =>
          allowed(surface) && options.allow(surface) === true && source.current();
        if (!permitted()) return;
        const lines = describe(source, source.grant, (key) => options.sourceLabel?.(key, surface));
        if (!lines?.length) return;
        const author = delivered.get(surface);
        if (author) lines.push('The ' + author + ' supplied the earlier action clarification.');
        if (permitted()) return Object.freeze(lines);
      } catch {
        // A missing grant or broken label cannot affect the underlying answer.
      }
      return;
    },
  };
}
