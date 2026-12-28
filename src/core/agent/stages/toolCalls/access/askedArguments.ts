import type { ToolArgs } from '../../../../../tools/runChain.js';
import type { Tool } from '../../../../../tools/tools.js';
import type { CallArguments } from '../contracts/callCells.js';
import type { CallArtifactInputs } from '../contracts/invocationInputs.js';

/**
 * The arguments that a permission question, a before-tool rule or a `checkIn` rule is asked about. For an argument in
 * `wants` that is the REFERENCE, at the first question and at every later one, and never the stored data behind it:
 * a rule about a reference must find it again, and the app's data does not go to a policy service.
 *
 * @param args What the tool gets, with the stored data in place.
 * @param references The same arguments before the data replaced its references.
 */
export function askedArguments(
  args: ToolArgs,
  wants: Tool['wants'],
  references: ToolArgs | undefined,
): ToolArgs {
  if (wants === undefined || references === undefined) return args;
  const kept = Object.keys(wants).filter((name) => Object.hasOwn(references, name));
  return { ...args, ...Object.fromEntries(kept.map((name) => [name, references[name]])) };
}

interface EntryQuestion {
  readonly callArguments: CallArguments;
  readonly wanted: CallArtifactInputs;
  readonly permissionCurrent: (args: ToolArgs) => Promise<boolean>;
}

/**
 * The permission question right before the tool starts. A refused call keeps its references, because its arguments go
 * into the report of the refusal and into the state of a run that the checker stops.
 */
export async function allowedAtEntry(
  { wants }: Pick<Tool, 'wants'>,
  { callArguments, wanted, permissionCurrent }: EntryQuestion,
): Promise<boolean> {
  const asked = askedArguments(callArguments.callArgs, wants, wanted.referenceArgs);
  const allowed = await permissionCurrent(asked);
  if (!allowed) callArguments.callArgs = asked;
  return allowed;
}
