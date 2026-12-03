import type { TypedScope } from 'footprintjs';
import type { LLMCallState } from '../types.js';

// extract-final stage — symmetric with Agent's sf-final branch.
// For LLMCall (no tools) it's a thin "final answer is ready" marker
// that gives lens a discrete commit boundary and matching chart
// node. scope.answer is already set by callLLM; this stage just
// surfaces a real "final" moment.
export function extractFinal(scope: TypedScope<LLMCallState>) {
  // No-op data-wise — scope.answer was set in callLLM. This stage
  // exists purely for chart shape (lens "Final" node + commit).
  void scope;
}
