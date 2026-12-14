/** One admission path for original indexes and the optional evidence envelope. */
import { computeArtifactDigest } from '../../../artifacts/payload.js';
import type { ArtifactMeta } from '../../../artifacts/types.js';
import { toWireJson } from '../../../lib/wireJson.js';
import { utf8Length } from '../../../lib/utf8.js';
import { accountEntry, type EvidenceBinding } from './accountPart.js';
import {
  ACCOUNT_INDEX,
  isPlainObject,
  ownValue,
  isUnsupportedIndexFormat,
  readRecordingIndex,
  RECORDING_INDEX_FORMAT,
  type RecordingIndex,
} from './format.js';
import type { SavedRecordingUnavailable } from './open.js';
import { fetchPayload, type SavedRecordingArtifacts } from './source.js';

type Load = { index: RecordingIndex; binding?: EvidenceBinding } | SavedRecordingUnavailable;
const invalid = Object.freeze({ status: 'unavailable', reason: 'invalid-index' } as const);

export async function readIndex(
  artifacts: SavedRecordingArtifacts,
  meta: ArtifactMeta,
  signal: AbortSignal | undefined,
): Promise<Load> {
  const { ref, kind, mediaType, bytes, digest } = meta;
  const runId = meta.origin?.runId;
  const got = await fetchPayload(artifacts, meta, signal);
  if ('refused' in got)
    return got.refused === 'missing' ? { status: 'unavailable', reason: 'not-found' } : invalid;
  if (!('text' in got) || utf8Length(got.text) !== bytes) return invalid;
  if (digest !== undefined && (await computeArtifactDigest(got.text)) !== digest) return invalid;
  signal?.throwIfAborted();
  let parsed: unknown;
  try {
    parsed = JSON.parse(got.text);
  } catch {
    return invalid;
  }
  if (isPlainObject(parsed) && ownValue(parsed, 'format') === ACCOUNT_INDEX) {
    const raw = ownValue(parsed, 'index');
    const index = readRecordingIndex(raw);
    const entry = accountEntry(ownValue(parsed, 'account'));
    if (
      !index ||
      !entry ||
      Object.keys(parsed).length !== 3 ||
      index.format !== RECORDING_INDEX_FORMAT ||
      !index.complete ||
      index.runId !== runId ||
      index.snapshotRunId === undefined ||
      digest === undefined ||
      entry.ref === ref ||
      [index.base, ...index.parts].some((part) => part.ref === entry.ref || part.ref === ref)
    )
      return invalid;
    const sourceDigest = await computeArtifactDigest(toWireJson(raw));
    signal?.throwIfAborted();
    return {
      index,
      binding: {
        entry,
        sourceDigest,
        indexDigest: digest,
        async recheckIndex() {
          const current = await artifacts.head(ref);
          if (current === null) return 'part-missing';
          return current.ref === ref &&
            current.kind === kind &&
            current.mediaType === mediaType &&
            current.bytes === bytes &&
            current.digest === digest &&
            current.origin?.runId === runId
            ? undefined
            : 'part-changed';
        },
        snapshotRunId: index.snapshotRunId,
      },
    };
  }
  if (isUnsupportedIndexFormat(parsed))
    return { status: 'unavailable', reason: 'unsupported-format' };
  const index = readRecordingIndex(parsed);
  return index && meta.origin?.runId === index.runId ? { index } : invalid;
}
