import { throwIfAborted, untilAborted } from '../../lib/abort.js';
import { copyJson, ownData } from '../../lib/boundedJson.js';
import { checkAfterLoad } from './run.js';
import type { Verifier } from './types.js';

type Declaration = Pick<Verifier, 'key' | 'reasons' | 'whole' | 'shows'> & {
  readonly load: () => Promise<Verifier>;
};

/** Pin the manifest at enrollment. Only a routed comparison needs the algorithm. */
export function lazyVerifier(source: Declaration): Verifier {
  const { key, reasons, load, shows, whole } = ownData(source, [
    'key',
    'reasons',
    'load',
    'shows',
    'whole',
  ]);
  if (
    (shows !== undefined && shows !== 'support' && shows !== 'no-disagreement') ||
    (whole !== undefined && (whole !== true || !shows))
  )
    throw new Error('Invalid lazy verifier declaration.');
  const labels = copyJson(reasons, 4096, true);
  if (typeof key !== 'string' || !Array.isArray(labels) || typeof load !== 'function')
    throw new Error('Invalid lazy verifier declaration.');
  const manifest: Pick<Verifier, 'key' | 'reasons' | 'shows' | 'whole'> = {
    key,
    reasons: labels,
    ...(shows && { shows }),
    ...(whole && { whole: true as const }),
  };

  const resolve = async (): Promise<Verifier> => {
    const loaded = ownData(await load(), ['key', 'reasons', 'compare', 'shows', 'whole']);
    const codes = copyJson(loaded.reasons, 4096, true);
    if (
      loaded.key !== key ||
      loaded.shows !== shows ||
      loaded.whole !== whole ||
      typeof loaded.compare !== 'function' ||
      !Array.isArray(codes) ||
      codes.length !== labels.length ||
      !codes.every((code, i) => code === labels[i])
    )
      throw new Error('Loaded verifier does not match its declaration.');
    return Object.freeze({ ...manifest, compare: loaded.compare as Verifier['compare'] });
  };

  // Only a live waiter can retain the implementation. A failed or abandoned
  // import leaves the next comparison free to retry, even if it never settles.
  let ready: Verifier | undefined;
  let pending: Promise<Verifier> | undefined;
  let waiters = 0;
  return Object.freeze({
    ...manifest,
    async compare(input, signal) {
      throwIfAborted(signal);
      if (!ready) {
        waiters++;
        try {
          const verifier = await untilAborted((pending ??= resolve()), signal);
          throwIfAborted(signal);
          checkAfterLoad(signal);
          ready = verifier;
        } finally {
          if (--waiters === 0) pending = undefined;
        }
      }
      return ready.compare(input, signal);
    },
  } satisfies Verifier);
}
