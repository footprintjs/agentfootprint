import type { ArtifactMeta } from '../../../artifacts/types.js';
import { archivedAccount } from '../accountEvidence/archive.js';
import { AccountEvidenceTooLarge } from '../accountEvidence/read.js';
import { RECORDING_INDEX_FORMAT, type RecordingIndex } from './format.js';
import type { SavedRecording, SavedRecordingArtifacts } from './open.js';
import { storeSource } from './source.js';

interface ArchiveReader {
  readonly indexDigest: string;
  present(): Promise<boolean>;
  read(limit: number): Promise<object | undefined>;
}

const archives = new WeakMap<SavedRecording, ArchiveReader>();
export function archiveReader(recording: SavedRecording): ArchiveReader | undefined {
  return archives.get(recording);
}

/** A digest-checked base can supply the account only if no invocation is
 * needed for the fold. Keep the entire recording subject to retention. */
export function bindArchive(
  recording: SavedRecording,
  index: RecordingIndex,
  meta: ArtifactMeta,
  artifacts: SavedRecordingArtifacts,
): void {
  const { runId, snapshotRunId } = index;
  const { ref, kind, mediaType, bytes, digest } = meta;
  if (
    index.format !== RECORDING_INDEX_FORMAT ||
    !recording.complete ||
    !runId ||
    !snapshotRunId ||
    !digest ||
    index.base.ref === ref ||
    index.parts.some((part) => part.ref === ref)
  )
    return;
  const source = storeSource(artifacts, runId, true);
  archives.set(recording, {
    indexDigest: digest,
    async present() {
      for (const part of [index.base, ...index.parts]) {
        if ('refused' in (await source.check(part, undefined))) return false;
      }
      const current = await artifacts.head(ref);
      return (
        current !== null &&
        current.ref === ref &&
        current.kind === kind &&
        current.mediaType === mediaType &&
        current.bytes === bytes &&
        current.digest === digest &&
        current.origin?.runId === runId
      );
    },
    async read(limit) {
      const base = await recording.readRoot();
      if (base.status !== 'ready') {
        if (base.reason === 'too-large') throw new AccountEvidenceTooLarge();
        return;
      }
      const account = archivedAccount(base.recording, snapshotRunId, runId, limit);
      // Unsupported roots still require the oversized whole recording.
      if (!account) throw new AccountEvidenceTooLarge();
      return account;
    },
  });
}
