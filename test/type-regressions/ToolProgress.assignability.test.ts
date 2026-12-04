import { expectTypeOf, it } from 'vitest';
import type { ToolProgressPayload } from '../../src/events/payloads';
import type { AgentfootprintEventMap } from '../../src/events/registry';

type Progress = AgentfootprintEventMap['agentfootprint.stream.tool_progress']['payload'];

it('accepts ordinary progress and requires the outer call and sequence together for inner progress', () => {
  type OuterCall = { readonly outerToolCallId: string };
  type InnerSequence = { readonly innerSequence: number };
  type KnownRun = { readonly runId: string };

  expectTypeOf<ToolProgressPayload>().toExtend<Progress>();
  expectTypeOf<ToolProgressPayload & OuterCall & InnerSequence>().toExtend<Progress>();
  expectTypeOf<ToolProgressPayload & OuterCall & InnerSequence & KnownRun>().toExtend<Progress>();
  expectTypeOf<ToolProgressPayload & OuterCall>().not.toExtend<Progress>();
  expectTypeOf<ToolProgressPayload & InnerSequence>().not.toExtend<Progress>();
  expectTypeOf<ToolProgressPayload & KnownRun>().not.toExtend<Progress>();
});
