import { copyJson, readOwnList } from '../../../../lib/boundedJson.js';
import { readCallOccurrenceKey } from '../../../../lib/callOccurrence.js';
import { stableJson } from '../../../../lib/stableJson.js';
import type { DeclaredCoverage } from '../../../../semantics/coverage/types.js';
import type { SearchCall } from '../../../../semantics/coverage/search/compose.js';
import type { Declaration } from './relation.js';

export interface SearchEvidence {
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
  private basis?: SearchEvidence;
  constructor(
    private readonly name: string,
    private readonly id: string,
    private readonly key: string,
    args: unknown,
  ) {
    this.args = argumentsAtEntry(args);
  }

  compose(call: SearchCall, accepted: boolean) {
    if (call.toolName !== this.name || call.toolCallId !== this.id) return;
    if (!accepted || !this.args || this.args !== argumentsAtEntry(call.args) || this.declaration) {
      this.invalid = true;
      return;
    }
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
      if (row.toolName === this.name && row.toolCallId === this.id && row.kind === 'ledger')
        this.basis = { row, index, declaration: this.declaration };
    } catch {
      // Missing, opaque and over-limit coverage cannot establish a scope.
    }
  }

  evidence() {
    return this.basis;
  }
}
