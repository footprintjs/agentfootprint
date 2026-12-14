/**
 * Private handoff from recordRun to parts filing. Neither an extra enumerable
 * recording field nor a host-supplied copy can enroll a different recording.
 */
import { toWireJson } from '../../lib/wireJson.js';
import { copyJson, ownData } from '../../lib/boundedJson.js';
import { EvidenceBook, type AccountEvidence } from './accountEvidence/book.js';
import { eventFields, snapshotFields, MAX_BYTES } from './accountEvidence/fields.js';
import { checkEvents } from './accountEvidence/read.js';
import type { Recording } from './recordRun.js';

export { AccountEvidenceTooLarge, readAccountEvidence } from './accountEvidence/read.js';
export type { AccountEvidence } from './accountEvidence/book.js';

const issued = new WeakMap<object, AccountEvidence>();

/** An opt-in auxiliary projection may fail without changing the recorded run. */
export function createAccountCapture() {
  let book: EvidenceBook | undefined = new EvidenceBook();
  return {
    push(event: unknown): void {
      try {
        book?.accept(event);
      } catch {
        book = undefined;
      }
    },
    bind(recording: Recording, dropped: number): Recording {
      if (book && dropped === 0) {
        try {
          issued.set(recording, book.finish(recording.snapshot));
        } catch {
          // Before completion or with an unsupported snapshot, keep only the recording.
        }
      }
      return recording;
    },
  };
}

/** Validate the delivered event facts and the current exported state again
 * at filing. Consumers can edit recordings and the tail may share references.
 * Never re-create evidence from an edited export or trust an attached field. */
export function accountEvidenceOf(
  recording: unknown,
  exported: unknown = recording,
): AccountEvidence | undefined {
  if (!recording || typeof recording !== 'object') return undefined;
  const evidence = issued.get(recording);
  if (!evidence) return undefined;
  try {
    const { events, snapshot } = ownData(exported);
    if (!Array.isArray(events) || events.length !== evidence.count) return undefined;
    const current = snapshotFields(snapshot);
    if (
      current.runId !== evidence.runId ||
      toWireJson(current.sharedState) !== toWireJson(evidence.sharedState)
    )
      return undefined;
    let i = 0;
    checkEvents(evidence, (stage, fact) => {
      const event = Object.getOwnPropertyDescriptor(events, i++)?.value;
      const fields = eventFields(event);
      if (toWireJson(copyJson(fields, MAX_BYTES, false, 60)) !== toWireJson({ stage, fact }))
        throw new Error('Captured event changed.');
    });
    return evidence;
  } catch {
    return undefined;
  }
}
