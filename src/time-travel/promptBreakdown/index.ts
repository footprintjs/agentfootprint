import { servedUnderPolicy } from '../../redaction/marker.js';
import { epochLocations, readAfterCall, recordingOf } from '../epochs.js';
import { viewOf } from '../servedView/assembly.js';
import { readAtCall, readReceipt } from '../servedView/recordReads.js';
import { messageParts, systemParts } from './provenance.js';
import { PartSizes, validSize, type PromptPart, type PromptPartSize } from './sizes.js';

type Gap = 'prepared-transform' | 'system-provenance' | 'message-provenance';
type Unavailable =
  | 'no-call'
  | 'ambiguous-call'
  | 'withheld'
  | 'no-receipt'
  | 'no-measurement'
  | 'unsupported-value'
  | 'cyclic-value'
  | 'measurement-limit'
  | 'invalid-evidence';

/** Counts at the initial provider port, keyed within the selected native recording. */
export type PromptBreakdown =
  | { readonly status: 'unavailable'; readonly reason: Unavailable }
  | {
      readonly status: 'measured';
      readonly call: { readonly runId: string; readonly epoch: number };
      readonly boundary: 'initial-prepared-request';
      readonly format: 'json-utf8-v1';
      readonly tokenEstimateMethod: 'ceil-json-utf16-units-div-4';
      readonly total: PromptPartSize;
      readonly components: Readonly<Partial<Record<PromptPart, PromptPartSize>>>;
      readonly unassigned: PromptPartSize;
      readonly gaps: readonly Gap[];
    };

const unavailable = (reason: Unavailable): PromptBreakdown => ({ status: 'unavailable', reason });

/**
 * Read measured JSON bytes, UTF-16 lengths and rough token estimates for one recorded model call.
 * Message and instruction groups cover proven escaped content. The tool group covers the complete
 * prepared tools slot. All other bytes, including JSON framing, remain in `unassigned`.
 * Restricted recordings are withheld. An omitted component has no positively attributed bytes.
 * @example
 * ```ts
 * const size = promptBreakdownAt(agent.getSnapshot(), 1);
 * if (size.status === 'measured') console.log(size.components.skills?.jsonBytes);
 * ```
 */
export function promptBreakdownAt(source: unknown, epoch: number): PromptBreakdown {
  try {
    const recording = recordingOf(source);
    if (servedUnderPolicy(recording)) return unavailable('withheld');
    const calls = epochLocations(recording).filter((call) => call.epoch === epoch);
    const location = calls[0];
    if (!location) return unavailable('no-call');
    if (calls.length !== 1) return unavailable('ambiguous-call');
    const read = readReceipt(location);
    const receipt = read.receipt;
    if (!receipt)
      return unavailable(
        read.cause === 'receipt-shape-rejected' ? 'invalid-evidence' : 'no-receipt',
      );
    const { runId, epoch: mintedEpoch } = receipt.basis;
    // The locator can fall back to an ordinal when the recording lost its fold base.
    // Only a recorded iteration and the owning snapshot bind a measurement to this call.
    const ownerRunId = recording && Object.getOwnPropertyDescriptor(recording, 'runId')?.value;
    if (
      ownerRunId !== runId ||
      readAfterCall(location, 'iteration') !== epoch ||
      mintedEpoch !== epoch ||
      !runId ||
      typeof runId !== 'string' ||
      !Number.isSafeInteger(mintedEpoch) ||
      mintedEpoch < 1
    )
      return unavailable('invalid-evidence');
    const measurement = receipt.requestMeasurement;
    if (!measurement) return unavailable('no-measurement');
    if (
      measurement.boundary !== 'initial-prepared-request' ||
      measurement.format !== 'json-utf8-v1'
    )
      return unavailable('invalid-evidence');
    if (measurement.status === 'unavailable') {
      switch (measurement.reason) {
        case 'unsupported-value':
        case 'cyclic-value':
        case 'measurement-limit':
          return unavailable(measurement.reason);
        default:
          return unavailable('invalid-evidence');
      }
    }
    if (measurement.status !== 'measured' || !validSize(measurement.total))
      return unavailable('invalid-evidence');
    const counts = new PartSizes();
    const { systemPrompt, messages, tools } = measurement.slots;
    const slots = [systemPrompt, messages, tools].filter((slot) => slot !== undefined);
    if (
      !slots.every(validSize) ||
      (['jsonChars', 'jsonBytes'] as const).some(
        (key) => slots.reduce((sum, slot) => sum + slot[key], 0) > measurement.total[key],
      )
    )
      return unavailable('invalid-evidence');
    if (tools !== undefined) {
      counts.add('toolDefinitions', tools);
    }
    const gaps: Gap[] = [];
    if (receipt.cache?.transform === 'unchanged') {
      const view = viewOf(location, false);
      if (!systemParts(view, receipt, systemPrompt, counts)) gaps.push('system-provenance');
      if (
        !messages ||
        !messageParts(
          view,
          receipt,
          messages,
          readAtCall(location, 'messagesInjections', false),
          counts,
        )
      )
        gaps.push('message-provenance');
    } else gaps.push('prepared-transform');
    const sizes = counts.finish(measurement.total);
    if (!sizes) return unavailable('invalid-evidence');
    return {
      status: 'measured',
      call: { runId, epoch: mintedEpoch },
      boundary: measurement.boundary,
      format: measurement.format,
      tokenEstimateMethod: 'ceil-json-utf16-units-div-4',
      ...sizes,
      gaps,
    };
  } catch {
    return unavailable('invalid-evidence');
  }
}
