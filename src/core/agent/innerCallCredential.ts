import type { Credential } from '../../identity/types.js';
import type { Tool, ToolExecutionContext } from '../../tools/tools.js';

/**
 * Resolve a declared `needs` for an inner call — the simple, non-interactive
 * path only. Fail-closed: anything short of an issued credential refuses by
 * name, because the consent flow the outer loop would ride (pause, URL,
 * resume) has no seat inside a dispatch call.
 */
export async function resolveInnerCredential(
  name: string,
  tool: Tool,
  ctx: ToolExecutionContext,
): Promise<Credential> {
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const need = tool.needs!;
  const result = await ctx.credentials.getCredential({
    service: need.credential,
    ...(need.scopes && { scopes: need.scopes }),
    ...(need.mode && { mode: need.mode }),
  });
  if (result.status === 'issued') return result.credential;
  throw new Error(
    `ctx.tools.call('${name}'): the tool's declared credential '${need.credential}' did not ` +
      `resolve to an issued credential (status '${result.status}'). An inner dispatch call ` +
      `cannot pause for consent — complete the authorization first, or call the tool at the ` +
      `top level where the consent rail can hold the run.`,
  );
}
