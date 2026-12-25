import type { BranchErrorRecord } from './types.js';

/** Keep a branch's first failure, for the merge or a fail-fast rejection. */
export function rememberBranchFailure(
  branchErrors: Map<string, BranchErrorRecord>,
  branchId: string,
  error: unknown,
  refused = false,
): void {
  if (branchErrors.has(branchId)) return;
  branchErrors.set(branchId, {
    message: error instanceof Error ? error.message : String(error),
    raw: error,
    ...(refused && { refused }),
  });
}

/**
 * Record an output mapper failure against its branch before rethrowing.
 * Older engines omit the mapper error event. Newer ones can report it
 * at the mount. In either case the first error belongs to this branch,
 * both for a tolerant merge and for a fail-fast rejection.
 *
 * @internal Exported for direct unit testing — not part of the public API
 * (not re-exported from the package barrel).
 */
export function wrapBranchOutputMapper(
  branchId: string,
  errorsFor: (binding: unknown) => Map<string, BranchErrorRecord>,
  inner: (
    sfOutput: unknown,
    branchErrors: Map<string, BranchErrorRecord>,
  ) => Record<string, unknown>,
): (sfOutput: unknown, parent?: unknown, binding?: unknown) => Record<string, unknown> {
  return (sfOutput, _parent, binding) => {
    const branchErrors = errorsFor(binding);
    try {
      return inner(sfOutput, branchErrors);
    } catch (err) {
      rememberBranchFailure(branchErrors, branchId, err);
      throw err;
    }
  };
}
