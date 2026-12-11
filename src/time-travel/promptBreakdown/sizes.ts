import { estimatedJsonTokens } from '../../lib/estimatedJsonTokens.js';
import type { RequestJsonSize } from '../../core/agent/receipt/requestMeasurement.js';

export type PromptPart =
  | 'baseInstructions'
  | 'skills'
  | 'conversationMemory'
  | 'chat'
  | 'toolDefinitions'
  | 'toolResults';
export interface PromptPartSize extends RequestJsonSize {
  readonly estimatedTokens: number;
}

/** Count only the escaped text inside the enclosing JSON quotes. */
export function textSize(text: string): RequestJsonSize {
  const json = JSON.stringify(text);
  return { jsonChars: json.length - 2, jsonBytes: new TextEncoder().encode(json).byteLength - 2 };
}

export function validSize(size: RequestJsonSize | undefined): size is RequestJsonSize {
  return (
    typeof size === 'object' &&
    size !== null &&
    Number.isSafeInteger(size.jsonChars) &&
    size.jsonChars >= 0 &&
    Number.isSafeInteger(size.jsonBytes) &&
    size.jsonBytes >= size.jsonChars
  );
}

function withEstimate(size: RequestJsonSize): PromptPartSize {
  return {
    jsonChars: size.jsonChars,
    jsonBytes: size.jsonBytes,
    estimatedTokens: estimatedJsonTokens(size.jsonChars),
  };
}

export class PartSizes {
  private readonly parts: Partial<Record<PromptPart, PromptPartSize>> = {};
  private chars = 0;
  private bytes = 0;

  add(part: PromptPart, size: RequestJsonSize): void {
    const old = this.parts[part];
    this.parts[part] = withEstimate({
      jsonChars: (old?.jsonChars ?? 0) + size.jsonChars,
      jsonBytes: (old?.jsonBytes ?? 0) + size.jsonBytes,
    });
    this.chars += size.jsonChars;
    this.bytes += size.jsonBytes;
  }

  finish(total: RequestJsonSize) {
    const remainder = {
      jsonChars: total.jsonChars - this.chars,
      jsonBytes: total.jsonBytes - this.bytes,
    };
    if (!validSize(remainder)) return undefined;
    return {
      total: withEstimate(total),
      components: this.parts,
      unassigned: withEstimate(remainder),
    };
  }
}
