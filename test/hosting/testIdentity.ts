// Fresh approval workers need these identities without loading the Vitest harness.
import { IdentityNotVerifiedError } from '../../src/hosting/index.js';
import type { IdentityVerifier, VerifiedIdentity } from '../../src/hosting/index.js';

export const ALICE = { authorization: 'Bearer tok-alice' } as const;
export const BOB = { authorization: 'Bearer tok-bob' } as const;

/** Accepts two tokens; refuses everything else by class. */
export function verifier(): IdentityVerifier {
  const accepted: Record<string, VerifiedIdentity> = {
    'tok-alice': { userId: 'alice' },
    'tok-bob': { userId: 'bob' },
  };
  return {
    verify(token: string): Promise<VerifiedIdentity> {
      const found = accepted[token];
      return found === undefined
        ? Promise.reject(new IdentityNotVerifiedError('unverifiable', false))
        : Promise.resolve(found);
    },
  };
}
