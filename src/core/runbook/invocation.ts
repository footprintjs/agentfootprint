import type { ToolExecutionContext } from '../../tools/tools.js';
import { enrollRunbookDispatch } from '../runbookDispatch.js';
import { recordingDispatch } from './dispatch.js';
import type { RunbookAsToolOptions } from './types.js';

/** Capture the opt-in at definition, before invoking even the chart probe. */
export function forwardsInnerEvents(option: boolean | undefined): boolean {
  if (option !== undefined && typeof option !== 'boolean') {
    throw new TypeError('runbookAsTool: forwardInnerToolEvents must be a boolean.');
  }
  return option === true;
}

/** The probe and direct callers have no native owner. Ordinary factories receive one argument. */
export function invocationOf(
  opts: RunbookAsToolOptions,
  ctx: ToolExecutionContext,
  forward: boolean,
) {
  const owner = forward ? enrollRunbookDispatch(ctx.tools, opts.redact) : undefined;
  const dispatch = recordingDispatch(owner?.tools ?? ctx.tools, opts.name);
  const chart = owner
    ? opts.procedure(dispatch.tools, owner.facts)
    : opts.procedure(dispatch.tools);
  const runId = owner ? owner.facts.runId : ctx.runId;
  const address = {
    toolCallId: owner ? owner.outerToolCallId : ctx.toolCallId,
    ...(runId !== undefined && { runId }),
  };
  return { chart, dispatch, address, callerPolicy: owner ? owner.callerPolicy : ctx.redact };
}
