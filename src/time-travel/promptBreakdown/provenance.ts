import {
  receiptHash,
  messageDigestInput,
  type StoredReceipt,
} from '../../core/agent/receipt/receipt.js';
import {
  measureRequest,
  type RequestJsonSize,
} from '../../core/agent/receipt/requestMeasurement.js';
import type { InjectionRecord } from '../../recorders/core/types.js';
import type { ServedView } from '../servedView.js';
import { textSize, type PartSizes, type PromptPart } from './sizes.js';

function partFor(source: string): PromptPart | undefined {
  switch (source) {
    case 'base':
    case 'instructions':
      return 'baseInstructions';
    case 'skill':
      return 'skills';
    case 'memory':
      return 'conversationMemory';
    case 'user':
    case 'assistant':
      return 'chat';
    case 'tool-result':
      return 'toolResults';
    default:
      return undefined;
  }
}

/** Check both the joined text and the ordered source witnesses before crediting any piece. */
export function systemParts(
  view: ServedView,
  receipt: StoredReceipt,
  slot: RequestJsonSize | undefined,
  counts: PartSizes,
): boolean {
  const actual = receipt.system;
  const { runId } = receipt.basis;
  const { text, pieces } = view.system;
  if (!slot) return pieces.length === 0 && text === '';
  const encoded = textSize(text);
  if (slot.jsonBytes !== encoded.jsonBytes + 2 || slot.jsonChars !== encoded.jsonChars + 2)
    return false;
  if (
    !actual ||
    receiptHash(runId, text) !== actual.hash ||
    pieces.length !== actual.pieces?.length ||
    !pieces.every((piece, i) => {
      const witness = actual.pieces[i];
      return (
        witness?.source === piece.source &&
        witness.slot === piece.slot &&
        receiptHash(runId, piece.text) === witness.hash
      );
    })
  )
    return false;
  let complete = true;
  for (const piece of pieces) {
    const part = partFor(piece.source);
    if (part) counts.add(part, textSize(piece.text));
    else complete = false;
  }
  return complete;
}

/** A role alone cannot distinguish a user turn from memory or a skill carried in that role. */
export function messageParts(
  view: ServedView,
  receipt: StoredReceipt,
  slot: RequestJsonSize,
  records: unknown,
  counts: PartSizes,
): boolean {
  const wire = view.messages.asSent;
  const entries = receipt.messages?.entries;
  if (
    !Array.isArray(records) ||
    !Array.isArray(entries) ||
    records.length !== wire.length ||
    entries.length !== wire.length ||
    receipt.messages.requestOnly?.length !== 0
  )
    return false;
  const measured = measureRequest({ messages: wire });
  const rebuilt = measured.status === 'measured' ? measured.slots.messages : undefined;
  if (rebuilt?.jsonBytes !== slot.jsonBytes || rebuilt.jsonChars !== slot.jsonChars) return false;
  let complete = true;
  for (const [i, message] of wire.entries()) {
    const row = records[i] as InjectionRecord | undefined;
    const witness = entries[i];
    if (
      !row ||
      row.slot !== 'messages' ||
      row.position !== i ||
      row.asRole !== message.role ||
      row.rawContent !== message.content ||
      witness?.role !== message.role ||
      witness.hash !== receiptHash(receipt.basis.runId, messageDigestInput(message))
    ) {
      complete = false;
      continue;
    }
    const part = partFor(row.source);
    if (part) counts.add(part, textSize(message.content));
    else complete = false;
  }
  return complete;
}
