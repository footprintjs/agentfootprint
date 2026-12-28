import type { ArtifactMeta } from '../../../../../artifacts/types.js';
import type { Credential } from '../../../../../identity/types.js';
import type { ToolArgs } from '../../../../../tools/runChain.js';

/** Invocation-local phase cells; never checkpoint state or a run registry. */

export interface CallArtifactInputs {
  wantedMeta: Readonly<Record<string, ArtifactMeta>> | undefined;
  wantsBlocked: boolean;
  /** The arguments before the stored data replaced its references (`access/askedArguments.ts`). */
  referenceArgs?: ToolArgs;
  permissionCurrent?: () => Promise<boolean>;
  ownerCurrent?: () => boolean;
}

export interface CallCredentialInput {
  resolvedCredential: Credential | undefined;
  credentialBlocked: boolean;
}
