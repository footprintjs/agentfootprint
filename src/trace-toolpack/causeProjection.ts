import { createRecordGraph, type RecordScope, type SourceLinkPolicy } from 'foottrace/cause';
import type { StageSnapshot } from 'footprintjs/advanced';
import type { ControlDepLookup } from 'foottrace';
import { mayReadPrefixes } from '../recorders/observability/indexedCause/eligibility.js';
import type { TraceCauseArtifacts } from './causeTypes.js';
import {
  assessCapture,
  assessSourceCapture,
  captureAddress,
  captureAssessment,
  captureOwn as own,
  type SnapshotCapture,
  type SourceCaptureStatus,
} from './causeCapture.js';
import { capturedControl } from './causeControl.js';
import { sourceLinksOf } from './sourceLinks.js';
import { recordedStageReads } from './recordedStageReads.js';

export interface SnapshotCauseArtifacts extends TraceCauseArtifacts {
  readonly capture: SnapshotCapture;
}

/** A snapshot projection, not another dependence walker. The public reader owns all graph reasoning. */
export function projectCauseBasis(
  snapshot: unknown,
  nodes: ReadonlyMap<string, StageSnapshot>,
  controlDeps?: () => ControlDepLookup | undefined,
  extras?: {
    readonly readKeys?: ReadonlyMap<string, readonly string[]>;
    readonly initialState?: Record<string, unknown>;
    readonly sourceLinkPolicy?: SourceLinkPolicy;
    readonly sources?: {
      readonly status: SourceCaptureStatus;
      readonly scope: NonNullable<RecordScope['readSources']>;
    };
  },
): SnapshotCauseArtifacts | 'truncated' | undefined {
  // A snapshot-local namespace is not a storage address or a service-correlation claim.
  const recordedAddress = own(snapshot, 'logAddress') as RecordScope['address'] | undefined;
  const runId = own(snapshot, 'runId');
  const address =
    recordedAddress ??
    (typeof runId === 'string' ? { logRunId: `snapshot:${runId}`, drillPath: [] } : undefined);
  if (address === undefined) return undefined;
  const log = own(snapshot, 'commitLog') as RecordScope['commitLog'];
  if (!Array.isArray(log)) return undefined;
  if (log.length > 4096) return 'truncated';
  let capture = extras?.sources
    ? assessSourceCapture(snapshot, log.length, extras.sources.status)
    : assessCapture(snapshot, log.length);
  const nativeControl = capture.status === 'admitted' ? capturedControl(snapshot) : undefined;
  if (capture.status === 'admitted' && nativeControl === undefined)
    capture = captureAssessment('control-not-retained', capture.readSources);
  const reads: Record<string, readonly string[]> = Object.create(null);
  const marks: Record<string, unknown> = Object.create(null);
  const control: Record<string, { deciderId: string }> = Object.create(null);
  let visited = 0;
  let readKeysIncomplete = false;
  for (const [id, stage] of nodes) {
    if (visited++ >= 4096) return 'truncated';
    const capturedReads = recordedStageReads(stage);
    if (capturedReads?.incomplete) readKeysIncomplete = true;
    if (capturedReads !== undefined) reads[id] = capturedReads.keys;
    else if (capture.status === 'admitted') reads[id] = [];
    const omitted = extras?.readKeys?.get(id);
    if (omitted) reads[id] = [...new Set([...(reads[id] ?? []), ...omitted])];
    const attention = own(stage, 'attention');
    if (attention !== undefined) marks[id] = attention;
    const parent = nativeControl === undefined ? controlDeps?.()?.(id) : nativeControl[id];
    if (parent !== undefined) control[id] = { deciderId: parent.deciderId };
  }
  if (
    capture.status === 'admitted' &&
    log.some((bundle) => !nodes.has(own(bundle, 'runtimeStageId') as string))
  )
    capture = captureAssessment('projection-incomplete', capture.readSources);
  if (readKeysIncomplete) {
    if (capture.status === 'admitted')
      capture = captureAssessment('read-keys-incomplete', capture.readSources);
    capture = { ...capture, readKeysIncomplete: true };
  }
  const complete = capture.status === 'admitted';
  const scopeAddress = (complete && captureAddress(own(snapshot, 'logAddress'))) || address;
  const scope: RecordScope = {
    address: scopeAddress,
    commitLog: log,
    reads,
    ...(complete || Object.keys(marks).length
      ? { attention: marks as RecordScope['attention'] }
      : {}),
    ...(nativeControl === undefined && controlDeps?.() === undefined
      ? {}
      : { controlDeps: control }),
    complete,
    ...(extras?.initialState === undefined ? {} : { initialState: extras.initialState }),
    ...(extras?.sources === undefined ? {} : { readSources: extras.sources.scope }),
  };
  // The native live base is needed for source-link binding. Preserve the
  // existing graph input when this scope never collected any source links.
  const liveBase = Object.getOwnPropertyDescriptor(snapshot as object, 'initialState')?.value;
  const initialState =
    scope.initialState ??
    (liveBase !== null && typeof liveBase === 'object' && !Array.isArray(liveBase)
      ? (liveBase as Record<string, unknown>)
      : undefined);
  const basedScope = { ...scope, ...(initialState === undefined ? {} : { initialState }) };
  const sourceLinks = sourceLinksOf(basedScope);
  // Current peers can recover partial backward edges on a field budget
  // refusal. Older peers ignore the option. No second grant or stored basis.
  const recover =
    capture.reason === 'missing-attestation' &&
    mayReadPrefixes(snapshot) &&
    !readKeysIncomplete &&
    sourceLinks === undefined &&
    extras?.sourceLinkPolicy === undefined &&
    extras?.sources === undefined &&
    extras?.readKeys === undefined &&
    extras?.initialState === undefined;
  const graph = createRecordGraph(
    [sourceLinks === undefined ? scope : { ...basedScope, sourceLinks }],
    {
      maxCommits: 4096,
      ...(recover && { partialCommitReads: true }),
      ...(sourceLinks !== undefined &&
        extras?.sourceLinkPolicy !== undefined && { sourceLinkPolicy: extras.sourceLinkPolicy }),
    },
  );
  // The public scope reader admits untrusted commits and creates its own official IDs.
  return {
    graph: { ...graph, roots: (context) => graph.openScope(scopeAddress, context) },
    capture,
  };
}
