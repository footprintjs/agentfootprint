import { ownData } from '../../../lib/boundedJson.js';
import { isTimeClaimId, type TimeClaimOptions } from '../../../time/claim.js';

const identities = ['tool', 'subject', 'metric', 'unit', 'aggregation', 'revision'] as const;

/** One declaration for the run. Detach its fields before the first draft arrives. */
export function validateTimeClaim(options: TimeClaimOptions): TimeClaimOptions {
  const config = ownData(options, ['id', ...identities, 'read', 'allowed', 'samples']);
  if (!isTimeClaimId(config.id)) {
    throw new TypeError('timeClaim.id must be a short stable identifier.');
  }
  for (const key of identities) {
    const value = config[key];
    if (typeof value !== 'string' || value.length > 256 || !value.trim() || /\p{Cc}/u.test(value)) {
      throw new TypeError(`timeClaim.${key} must be nonblank text of up to 256 characters.`);
    }
  }
  if (
    typeof config.read !== 'function' ||
    typeof config.allowed !== 'function' ||
    (config.samples !== undefined && typeof config.samples !== 'function')
  ) {
    throw new TypeError(
      'timeClaim requires read and allowed functions. Supply samples as a function.',
    );
  }
  const { read, allowed, samples, ...fields } = config as unknown as TimeClaimOptions;
  const binding = Object.freeze(fields);
  return Object.freeze<TimeClaimOptions>({
    ...binding,
    read: (draft) => read(draft, binding),
    allowed: (call) => allowed(call, binding),
    ...(samples && { samples: (call) => samples(call, binding) }),
  });
}
