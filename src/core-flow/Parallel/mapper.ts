import type { BranchErrorRecord } from './types.js';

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
  inner: (sfOutput: unknown) => Record<string, unknown>,
): (sfOutput: unknown, parent?: unknown, binding?: unknown) => Record<string, unknown> {
  return (sfOutput, _parent, binding) => {
    const branchErrors = errorsFor(binding);
    try {
      return inner(sfOutput);
    } catch (err) {
      if (!branchErrors.has(branchId)) {
        branchErrors.set(branchId, {
          message: err instanceof Error ? err.message : String(err),
          raw: err,
        });
      }
      throw err;
    }
  };
}
