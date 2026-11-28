import type { ToolMiddleware, ToolResultMiddleware } from './agent/middleware/types.js';

/** A host-owned revision for one immutable result middleware registration. */
export interface NestedToolResultRule {
  readonly middleware: ToolResultMiddleware;
  readonly revision: string;
}

export function captureNestedResultPolicy(
  rules: readonly NestedToolResultRule[],
): readonly NestedToolResultRule[] | undefined {
  if (!Array.isArray(rules) || rules.length > 64) return;
  const captured: NestedToolResultRule[] = [];
  for (const rule of rules) {
    if (rule === null || typeof rule !== 'object') return;
    const { middleware, revision } = rule;
    if (
      typeof revision !== 'string' ||
      revision.length > 256 ||
      revision.trim().length === 0 ||
      middleware === null ||
      typeof middleware !== 'object' ||
      !Object.isFrozen(middleware) ||
      typeof Object.getOwnPropertyDescriptor(middleware, 'onToolResult')?.value !== 'function' ||
      typeof Object.getOwnPropertyDescriptor(middleware, 'name')?.value !== 'string'
    )
      return;
    captured.push(Object.freeze({ middleware, revision }));
  }
  return Object.freeze(captured);
}

/** Admit the actual declarations; persist only host revisions and names in execution order. */
export function nestedResultPolicyIdentity(
  chain: readonly ToolMiddleware[],
  trusted: readonly NestedToolResultRule[],
): string | undefined {
  if (chain.length !== trusted.length) return;
  const execution: Array<{ readonly name: string; readonly revision: string }> = [];
  for (let index = chain.length - 1; index >= 0; index--) {
    const rule = trusted[index];
    const middleware = chain[index];
    if (rule === undefined || middleware !== rule.middleware) return;
    execution.push({ name: middleware.name, revision: rule.revision });
  }
  const identity = JSON.stringify(execution);
  return identity.length <= 4096 ? identity : undefined;
}
