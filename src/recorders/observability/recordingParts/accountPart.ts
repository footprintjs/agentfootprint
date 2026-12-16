/**
 * Version 3 wraps an ordinary index and binds a compact evidence part to its
 * exact bytes. It contains facts only. The reader still supplies the policy
 * and describes the evidence afresh. Older readers refuse the new version.
 */
import { isArtifactRef } from '../../../artifacts/naming.js';
import { computeArtifactDigest } from '../../../artifacts/payload.js';
import { toWireJson } from '../../../lib/wireJson.js';
import { utf8Length } from '../../../lib/utf8.js';
import {
  AccountEvidenceTooLarge,
  readAccountEvidence,
  type AccountEvidence,
} from '../accountEvidence.js';
import { ACCOUNT_INDEX, isPlainObject, ownValue, type StoredPartEntry } from './format.js';
import type { SavedRecording } from './open.js';
import type { PartSource } from './source.js';
import type { PartText } from './split.js';

const MAX_PART = 2 * 1024 * 1024 + 256;
const digestPlaceholder = 'sha-256:' + '0'.repeat(64);

function partText(evidence: AccountEvidence, source: string): string {
  return toWireJson({ source, evidence });
}

export function envelope(index: string, account: StoredPartEntry): string {
  return `{"format":"${ACCOUNT_INDEX}","index":${index},"account":${toWireJson(account)}}`;
}

export function accountCost(index: string, ref: string, evidence: AccountEvidence) {
  const bytes = utf8Length(partText(evidence, digestPlaceholder));
  const text = envelope(index, { ref, bytes, digest: digestPlaceholder });
  return { bytes, indexBytes: utf8Length(text) };
}

export async function accountPart(index: string, evidence: AccountEvidence): Promise<PartText> {
  const text = partText(evidence, await computeArtifactDigest(index));
  return { text, bytes: utf8Length(text), digest: await computeArtifactDigest(text) };
}

export function accountEntry(value: unknown): StoredPartEntry | undefined {
  if (!isPlainObject(value) || Object.keys(value).length !== 3) return;
  const ref = ownValue(value, 'ref');
  const digest = ownValue(value, 'digest');
  const bytes = ownValue(value, 'bytes');
  if (!isArtifactRef(ref) || typeof digest !== 'string' || !/^sha-256:[a-f0-9]{64}$/.test(digest))
    return;
  if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes < 1 || bytes > MAX_PART)
    return;
  return { ref, bytes, digest };
}

export interface EvidenceBinding {
  readonly entry: StoredPartEntry;
  recheckIndex(): Promise<'part-missing' | 'part-changed' | undefined>;
  readonly sourceDigest: string;
  readonly indexDigest: string;
  readonly snapshotRunId: string;
}

/** `outdated`: an earlier evidence version. The whole recording still answers. */
type FactLoad = { data: object } | { refused: 'too-large' | 'not-found' | 'outdated' };
interface AccountReader {
  readonly indexDigest: string;
  readonly bytes: number;
  read(limit: number): Promise<FactLoad>;
}

// Keep the internal projection off the public recording and tool surface.
const readers = new WeakMap<SavedRecording, AccountReader>();
export function accountReader(recording: SavedRecording): AccountReader | undefined {
  return readers.get(recording);
}

export function bindEvidence(
  recording: SavedRecording,
  binding: EvidenceBinding,
  source: PartSource,
  signal?: AbortSignal,
): SavedRecording {
  const { entry, indexDigest, snapshotRunId, sourceDigest } = binding;
  const opened = Object.freeze<SavedRecording>({
    ...recording,
    async checkParts(options) {
      const status = await recording.checkParts(options);
      if (status.status !== 'ready') return status;
      const checked = await source.check(entry, options?.signal ?? signal);
      if ('refused' in checked)
        return {
          status: 'unavailable',
          reason: checked.refused === 'missing' ? 'part-missing' : 'part-changed',
        };
      // Check the original root last. It can expire while its parts survive.
      const reason = await binding.recheckIndex();
      (options?.signal ?? signal)?.throwIfAborted();
      return reason ? { status: 'unavailable', reason } : status;
    },
  });
  readers.set(opened, {
    indexDigest,
    bytes: entry.bytes,
    async read(limit) {
      if (entry.bytes > limit) return { refused: 'too-large' };
      const fetched = await source.fetch(entry, signal);
      if ('refused' in fetched) return { refused: 'not-found' };
      try {
        const row: unknown = JSON.parse(fetched.text);
        if (
          isPlainObject(row) &&
          Object.keys(row).length === 2 &&
          ownValue(row, 'source') === sourceDigest
        ) {
          const data = readAccountEvidence(
            ownValue(row, 'evidence'),
            snapshotRunId,
            recording.runId,
            limit,
          );
          if (data === 'outdated') return { refused: 'outdated' };
          if (data !== undefined) return { data };
        }
      } catch (error) {
        if (error instanceof AccountEvidenceTooLarge) return { refused: 'too-large' };
        // Invalid evidence cannot be repaired by guessing from the root.
      }
      return { refused: 'not-found' };
    },
  });
  return opened;
}
