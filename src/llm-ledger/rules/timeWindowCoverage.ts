/**
 * The opt-in time rule limits what a sure note can say about incomplete cited reads.
 *
 * Version 2 also opens a sure note on a cited receipt's `cut`. That counts what the LEDGER did not keep (its own
 * `maxTokens` / `maxTextBytes` caps, `tokens.ts`), never what the agent was not shown, so v2 flags large honest
 * reads. Saved sessions pin v2, so it stays byte-identical. Version 3's sure-note rows read only limits on the
agent's read; the inherited window table (qualified and unstamped notes) still reads `isIncomplete`.
 */
import { isCut, isLimited } from '../entries.js';
import type { LedgerReceipt } from '../types.js';
import { timeWindow } from './timeWindow.js';
import type { LedgerTableRule } from './port.js';

function coverageFacts(receipts: readonly LedgerReceipt[], version: 2 | 3) {
  return {
    ...(version === 2 ? { cut: receipts.filter(isCut).length } : {}),
    limited: receipts.filter(isLimited).length,
    nothingFound: receipts.filter((receipt) => receipt.nothingFound).length,
  };
}

const CUT_ROW = {
  when: { sure: { eq: true }, cut: { gt: 0 } },
  then: 'unreachable',
  label: 'coverage: a cited receipt was cut',
} as const;

export function createTimeWindowCoverage(version: 2 | 3 = 2): LedgerTableRule {
  return {
    ...timeWindow,
    version,
    facts: (input) => {
      const window = timeWindow.facts(input);
      const note = input.subject.kind === 'draft' ? undefined : input.subject.note;
      if (note?.claimStanding !== 'sure' || input.receipts.length === 0)
        return {
          ...window,
          facts: { ...window.facts, sure: false, gap: false, ...coverageFacts([], version) },
        };

      // The pinned v1 projection already computes the half-open overlap and interval union.
      const overlapping = new Set(window.restsOn);
      const relevant =
        note.window === undefined
          ? input.receipts
          : input.receipts.filter(
              (receipt) => receipt.window === undefined || overlapping.has(receipt.seq),
            );
      const gap = note.window !== undefined && window.facts.uncoveredMs > 0;
      return {
        facts: { ...window.facts, sure: true, gap, ...coverageFacts(relevant, version) },
        restsOn: relevant.map((receipt) => receipt.seq),
      };
    },
    table: [
      ...(version === 2 ? [CUT_ROW] : []),
      {
        when: { sure: { eq: true }, limited: { gt: 0 } },
        then: 'unreachable',
        label: 'coverage: a cited receipt hit its row limit',
      },
      {
        when: { sure: { eq: true }, nothingFound: { gt: 0 } },
        then: 'unreachable',
        label: 'coverage: a cited search reported no result',
      },
      {
        when: { sure: { eq: true }, gap: { eq: true } },
        then: 'unreachable',
        label: 'coverage: cited windows do not establish the claimed extent',
      },
      {
        when: { sure: { eq: true } },
        then: 'not-applicable',
        label: 'coverage: no gap shown in the relevant citations',
      },
      ...timeWindow.table,
    ],
  };
}
