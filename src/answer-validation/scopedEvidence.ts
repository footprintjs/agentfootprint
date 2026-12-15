import type { AnswerEvidenceResolver } from './types.js';

// Derive a narrower view without adding a public method or a second cache.
// A route cannot acquire a resolver for another turn or broaden an active grant.
export interface EvidenceGrant {
  readonly id: string;
  active(): boolean;
  retain(): boolean;
}
type Restrict = (grant: EvidenceGrant) => AnswerEvidenceResolver;
const scopes = new WeakMap<AnswerEvidenceResolver, Restrict>();

export function registerScope(resolver: AnswerEvidenceResolver, restrict: Restrict): void {
  scopes.set(resolver, restrict);
}

const closed: AnswerEvidenceResolver = Object.freeze({
  async resolve() {
    return { ok: false, reason: 'closed' } as const;
  },
});

export function scopedEvidence(
  resolver: AnswerEvidenceResolver,
  grant: EvidenceGrant,
): AnswerEvidenceResolver {
  return scopes.get(resolver)?.(grant) ?? closed;
}
