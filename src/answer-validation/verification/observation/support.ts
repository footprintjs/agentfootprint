import { isPlaceholder } from '../../../redaction/marker.js';

/** A successful comparison to a designated primary establishes attribution.
 * Only an unqualified match can support the observation itself. Read the same
 * retained classification for STAND, replay, and presentation. */
export function observationSupport(row: object) {
  const own = (key: string): unknown => Object.getOwnPropertyDescriptor(row, key)?.value;
  const id = own('id');
  if (isPlaceholder(id) || id === undefined) {
    const reason = own('reason');
    if (
      reason === 'primary-disputed' ||
      reason === 'primary-uncorroborated' ||
      isPlaceholder(reason)
    )
      return 'unknown';
  }
  if (typeof id !== 'string' || !id.endsWith(':observation@1')) return;
  const path = own('path');
  if (
    typeof path !== 'string' ||
    !path.startsWith('/') ||
    id !== path.slice(1) + ':observation@1' ||
    own('disposition') !== 'checked-pass'
  )
    return 'unknown';
  switch (own('reason')) {
    case 'matches-current':
    case 'matches-history':
    case 'sources-agree':
      return 'matched';
    case 'primary-disputed':
    case 'primary-uncorroborated':
      return 'attributed';
    default:
      // A lost comparison code might have qualified a primary match.
      return 'unknown';
  }
}
