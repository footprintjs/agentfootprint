import { isTerminalIntervention } from './intervention.js';
import type { LLMChunk, LLMResponse, ReportedUsage } from './types.js';

const count = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined;

/** Detach only explicit final usage from this response. Accessors supply no evidence. */
export function readAttestedResponseUsage(response: object): ReportedUsage | undefined {
  try {
    const usage: unknown = Object.getOwnPropertyDescriptor(response, 'usage')?.value;
    if (usage === null || typeof usage !== 'object') return undefined;
    const read = (key: string): unknown => Object.getOwnPropertyDescriptor(usage, key)?.value;
    if (read('final') !== true) return undefined;
    const inputBasis = read('inputBasis');
    if (inputBasis !== 'fresh' && inputBasis !== 'total') return undefined;
    const input = count(read('input'));
    const output = count(read('output'));
    if (input === undefined || output === undefined || isTerminalIntervention(response))
      return undefined;
    const cacheRead = count(read('cacheRead'));
    const cacheWrite = count(read('cacheWrite'));
    const thinking = count(read('thinking'));
    if (thinking !== undefined && thinking > output) return undefined;
    return {
      inputBasis,
      final: true,
      input,
      output,
      ...(cacheRead !== undefined && { cacheRead }),
      ...(cacheWrite !== undefined && { cacheWrite }),
      ...(thinking !== undefined && { thinking }),
    };
  } catch {
    return undefined;
  }
}

/** A yielded terminal data field may be used even after its iterator closes. */
export function readAttestedChunkUsage(
  chunk: LLMChunk,
  response: LLMResponse,
): ReportedUsage | undefined {
  try {
    if (
      Object.getOwnPropertyDescriptor(chunk, 'done')?.value === true &&
      Object.getOwnPropertyDescriptor(chunk, 'response')?.value === response
    )
      return readAttestedResponseUsage(response);
  } catch {
    // Optional accounting cannot change the response path.
  }
  return undefined;
}
