/**
 * The `answer-account` op for a recording saved IN PARTS (`recording/run-index`).
 *
 * An enrolled, complete recording can supply a bounded projection. Its
 * digest and source index are checked, each underlying ticket is required
 * even on hits, and the same account builder applies current declarations.
 * The byte ceiling applies to the projection and its expanded facts.
 * An opted-in host may also project from a complete, verified format-2
 * archive with a bounded base and no companion. A resumed leg must have
 * the exact held proposal and reply. Log-dependent omissions still require
 * the full recording. The account's omission witness finds some model calls
 * only inside subflowResults under dynamic-grouped execution.
 * For all other indexes the account is explained from the whole recording.
 *
 * The same order as the whole path (`wire.ts · explainAnswer`):
 *
 *  1. **Open silently** — the index is read and verified ONCE per request,
 *     through a binding with no fact sink.
 *  2. **Every part present** — a silent `head` of the base and of each part,
 *     its kind, bytes, digest and run checked against the index (no byte
 *     read), BEFORE the cache: a recording that is no longer whole in the
 *     store is "not available" even while its account is cached, and its
 *     cache entry is dropped. A hit therefore costs N + 3 calls: the wire's
 *     kind `head`, the index's `head` and `get`, and one `head` per part
 *     (base included), and no other `get`.
 *  3. **The ceiling on the whole** — `maxRecordingBytes` bounds the STORED part
 *     bytes (base and invocation parts, each with its small part wrapper;
 *     proven alias copies are restored by reference and not counted) PLUS the
 *     sub-flow payloads a whole read restores from results (index format 2,
 *     `sizes.restoredBytes`), and a packed part by what it expands to. So within a narrow band a parts
 *     recording is explained where the same run filed whole is over the
 *     ceiling. When the index's stored totals already pass it, the named 413
 *     comes before any part is read; a packed part that would expand past
 *     what is left is refused before it expands (the reader's cumulative
 *     bound).
 *  4. **The cache, then single-flight**, keyed exactly as the whole path.
 *  5. **Door facts** — on a miss, every part's `get` goes through the sinked
 *     binding: one `artifacts.resolved` (`via: 'get'`) per part read, naming
 *     THE PART'S ref, never the index ref the caller asked for. None on a hit,
 *     none for a refusal decided before any read.
 *
 * The reasons, mapped onto the op's own vocabulary (no new refusal): every
 * open or part refusal (`not-found`, `not-a-recording`, `too-large` index,
 * `invalid-index`, `part-missing`, `part-changed`, `not-recorded`) →
 * `ArtifactNotFoundError`, the op's one "cannot be explained", never a partial
 * account; the whole over the ceiling → `RecordingTooLargeForAccountError`.
 * An index past its own cap is not a recording over `maxRecordingBytes`, so
 * it is not answered with that ceiling.
 */

import { bindArtifacts } from '../../../artifacts/capability.js';
import type { ArtifactScope, ArtifactStore } from '../../../artifacts/types.js';
import { AccountEvidenceTooLarge } from '../../../recorders/observability/accountEvidence.js';
import { archiveReader } from '../../../recorders/observability/recordingParts/archive.js';
import { accountReader } from '../../../recorders/observability/recordingParts/accountPart.js';
import { openSavedRecording } from '../../../recorders/observability/recordingParts/open.js';
import type { AnswerAccountWireBody } from '../../artifactWire.js';
import type { AnswerAccounts } from '../../answerAccounts.js';
import { RecordingTooLargeForAccountError } from '../../errors.js';

/** What explaining a parts recording came to: an answer, or which refusal to send. */
export type PartsAccountOutcome =
  | { readonly status: 'answered'; readonly answer: AnswerAccountWireBody }
  | { readonly status: 'not-found' }
  | { readonly status: 'too-large' };

/**
 * Explain the parts recording `ref` names, under `scope`. `bound` is the
 * session's sinked binding; only the parts' `get`s on a miss go through it.
 */
export async function explainPartsRecording(
  service: AnswerAccounts,
  store: ArtifactStore,
  scope: ArtifactScope,
  ref: string,
  bound: ReturnType<typeof bindArtifacts>,
): Promise<PartsAccountOutcome> {
  const silent = bindArtifacts(store, scope);
  let reading: Pick<ReturnType<typeof bindArtifacts>, 'get'> = silent;
  const ceiling = service.maxRecordingBytes;
  const opened = await openSavedRecording(
    { head: (asked) => silent.head(asked), get: (asked) => reading.get(asked) },
    ref,
    { maxRootBytes: ceiling, maxPartBytes: ceiling },
  );
  if (opened.status !== 'ready' || opened.layout !== 'parts') return { status: 'not-found' };

  const reader = accountReader(opened);
  const total = opened.sizes.restoredBytes - (opened.sizes.index ?? 0);
  const archive =
    !reader && service.archivedParts && total > ceiling ? archiveReader(opened) : undefined;
  const baseKey = service.keyFor(scope, ref);
  const digest = reader?.indexDigest ?? archive?.indexDigest;
  const key = digest ? JSON.stringify([baseKey, digest]) : baseKey;
  if (archive ? !(await archive.present()) : (await opened.checkParts()).status !== 'ready') {
    service.drop(key);
    return { status: 'not-found' };
  }
  // Decided from the index alone: the stored parts, with the payloads a whole
  // read restores from results, already pass the ceiling. The restored share is
  // the index's claim, so this only refuses early: a pass is provisional, and
  // `readWhole` measures what it restores against the same ceiling (a figure
  // that does not match is `part-changed`, the op's one not-found).
  if ((reader?.bytes ?? (archive ? opened.sizes.base ?? total : total)) > ceiling)
    return { status: 'too-large' };

  const hit = service.cached(key);
  if (hit) return { status: 'answered', answer: hit };
  const answer = await service.compute(key, async () => {
    reading = bound;
    if (archive) {
      try {
        const data = await archive.read(ceiling);
        if (!data) return null;
        return { data, ...(opened.runId !== undefined && { runId: opened.runId }) };
      } catch (error) {
        if (error instanceof AccountEvidenceTooLarge)
          throw new RecordingTooLargeForAccountError(ceiling);
        throw error;
      }
    }
    const evidence = await reader?.read(ceiling);
    if (evidence && 'refused' in evidence) {
      if (evidence.refused === 'too-large') throw new RecordingTooLargeForAccountError(ceiling);
      if (evidence.refused !== 'outdated') return null;
      // An earlier evidence version: explained from the whole recording below.
    } else if (evidence) {
      // Retention can run during the companion read. A swept child cannot
      // be treated as present just because it was there before that await.
      if ((await opened.checkParts()).status !== 'ready') return null;
      return { data: evidence.data, ...(opened.runId !== undefined && { runId: opened.runId }) };
    }
    const whole = await opened.readWhole({ maxBytes: ceiling });
    if (whole.status === 'ready') {
      return {
        data: whole.recording,
        ...(opened.runId !== undefined && { runId: opened.runId }),
      };
    }
    // Past the ceiling once expanded: the op's named 413, as a packed whole
    // recording gets — thrown, so joined waiters share it.
    if (whole.reason === 'too-large') throw new RecordingTooLargeForAccountError(ceiling);
    return null;
  });
  if (archive && answer !== null && !(await archive.present())) {
    service.drop(key);
    return { status: 'not-found' };
  }
  return answer === null ? { status: 'not-found' } : { status: 'answered', answer };
}
