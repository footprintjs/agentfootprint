import type { AnswerCheck, ResolvedAnswerValidation } from '../types.js';
import { projectionOf } from '../verification/fields/enrollment.js';
import { verificationBindings } from '../verification/pin.js';
import type { RequestedFacts } from './types.js';

/** One enrolled served projection has one source. Its target path carries the
 * served field itself (possibly rewritten), the actual argument, the original
 * return and the proposed answer. Only its own slots depend on these checks. */
export function targetOf(
  config: ResolvedAnswerValidation,
  plan: RequestedFacts,
  checks: readonly AnswerCheck[],
) {
  const target = projectionOf(config.validate)?.target;
  if (!target) return;
  const slots = verificationBindings(config) ?? [];
  const enrolled = (id: string, path: string) => slots.some((s) => s.id === id && s.path === path);
  if (
    !plan.items.some(
      ({ field, checkId, time }) =>
        enrolled(checkId, '/' + field) || (time && enrolled(time.checkId, '/' + field)),
    )
  )
    return;
  const indices = slots
    .filter((s) => s.path === '/' + target.field)
    .map(({ id, path }) => checks.findIndex((row) => row.id === id && row.path === path));
  const present = indices.length === 4 && indices.every((index) => index >= 0);
  const passed = present && indices.every((index) => checks[index].disposition === 'checked-pass');
  return {
    indices: present ? Object.freeze(indices) : undefined,
    blocks: (id: string, path: string) => !passed && enrolled(id, path),
  };
}
