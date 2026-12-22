import { copyJson, readOwnList } from '../../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../../lib/callOccurrence.js';
import { sha256Hex } from '../../../../lib/sha256.js';
import { stableJson } from '../../../../lib/stableJson.js';
import { COVERAGE_MARKER } from '../../../../semantics/coverage/recognize.js';
import { SEMANTICS_MARKER } from '../../../../semantics/types.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
import type { SearchCall } from '../../../../semantics/coverage/search/compose.js';
import type { Declaration } from './relation.js';

type SearchStatus = 'partial' | 'pending' | 'absent';
export interface SearchEvidence {
  readonly status?: SearchStatus;
  readonly row: DeclaredCoverage;
  readonly index: number;
  readonly declaration?: Declaration;
}

function argumentsAtEntry(args: unknown) {
  try {
    return stableJson(copyJson(args, 128 * 1024, true));
  } catch {
    return;
  }
}

/** The call crossed the same fresh native entry, coverage and permission
 * boundaries as the field reading. Keep no arguments in a public report. */
export class SearchRun {
  private readonly args: string | undefined;
  private declaration?: Declaration;
  private invalid = false;
  private reportedPeriod = false;
  private status?: SearchStatus;
  private basis?: SearchEvidence;
  constructor(
    private readonly name: string,
    private readonly id: string,
    private readonly key: string,
    args: unknown,
  ) {
    this.args = argumentsAtEntry(args);
  }

  /** Capture the effect envelope before absence and success are folded
   * into the same completed-call outcome. This also covers named lists. */
  observeStatus(name: string, id: string, status: SearchCall['status'], result?: unknown) {
    if (name !== this.name || id !== this.id) return;
    // A foreign envelope can contain an unreadable period that the general
    // reader omits. A search may not treat that as an unstated period.
    if (result && typeof result === 'object') {
      try {
        const marker = Object.getOwnPropertyDescriptor(result, COVERAGE_MARKER);
        const holder =
          marker?.value ?? (Object.hasOwn(result, SEMANTICS_MARKER) ? result : undefined);
        if (marker && !('value' in marker)) this.invalid = true;
        if (holder && typeof holder === 'object' && Object.hasOwn(holder, 'period'))
          this.reportedPeriod = true;
      } catch {
        this.invalid = true;
      }
    }
    if (status === 'partial' || status === 'pending' || status === 'absent') this.status = status;
  }

  compose(call: SearchCall, accepted: boolean, ambiguous = false) {
    if (call.toolName !== this.name || call.toolCallId !== this.id) return;
    if (!accepted || !this.args || this.args !== argumentsAtEntry(call.args) || this.declaration) {
      this.invalid = true;
      return;
    }
    // Keep the committed row so this gets a scope refusal, not a missing
    // search. No declaration or reusable checkpoint can support a tie.
    if (ambiguous) return;
    const { resultId, search, hostFilled, period, dispatchedAt } = call;
    this.declaration = { resultId, search, hostFilled, period, dispatchedAt };
  }

  /** The committed row supplies actual checked items and limits. Never
   * re-read a tool's value, or match another result by provider ID alone. */
  record(rows: unknown) {
    this.basis = undefined;
    if (this.invalid) return;
    try {
      const list = readOwnList(rows, 10000);
      if (!list || list.unread) return;
      const indexes = list.entries.flatMap((row, index) =>
        row && typeof row === 'object' && readCallOccurrenceKey(row) === this.key ? [index] : [],
      );
      if (indexes.length !== 1) return;
      const index = indexes[0];
      const row = copyJson(list.entries[index], 128 * 1024, true) as DeclaredCoverage;
      if (
        (!this.reportedPeriod || row.period !== undefined) &&
        row.toolName === this.name &&
        row.toolCallId === this.id &&
        (row.kind === 'ledger' || row.kind === 'absence')
      )
        this.basis = { row, index, declaration: this.declaration, status: this.status };
    } catch {
      // Missing, opaque and over-limit coverage cannot establish a scope.
    }
  }

  /** Bind the admitted native observation for an interrupted host read.
   * The application authenticates its checkpoints. This consistency check
   * cannot make an arbitrary supplied checkpoint trustworthy.
   *
   * History retains the model's proposal. The row records the scope of
   * the effective arguments checked by compose(), including defaults. */
  pin(rows: unknown, body: string | undefined, plan: string | undefined, proposed: unknown) {
    const sent = argumentsAtEntry(proposed);
    if (!this.args || !sent || !body || !plan) return;
    this.record(rows);
    if (!this.basis) return;
    const { index, row, declaration } = this.basis;
    if (!declaration && 'composed' in row) return;
    const dispatched = declaration?.dispatchedAt ?? '';
    const status = this.status ?? '';
    // Previous trial pins could not distinguish an omitted period from a
    // malformed one. A restored run has no original envelope to check again.
    const material = stableJson([
      'search-pin-v5',
      plan,
      sent,
      body,
      index,
      row,
      declaration ?? null,
      status,
    ]);
    if (material && dispatched.length <= 48)
      return [index, dispatched, status, sha256Hex(material)].join('/');
    return;
  }

  evidence() {
    return this.basis;
  }
}
