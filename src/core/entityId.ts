import { encodeIdentityField } from '../memory/identity/encode.js';

/** One spelling for a native occurrence and the AG-UI entity it opens.
 * The caller supplies the run namespace and a fixed kind without slashes. */
export function entityId(runId: string, kind: string, n: number, address: string): string {
  return `${encodeIdentityField(runId)}/${kind}/${n}/${address}`;
}
