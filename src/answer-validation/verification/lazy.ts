import { throwIfAborted, untilAborted } from '../../lib/abort.js';
import { copyJson, ownData } from '../../lib/boundedJson.js';
import { checkAfterLoad } from './run.js';
import type { Verifier } from './types.js';

type Declaration = Pick<Verifier, 'key' | 'reasons'> & {
  readonly load: () => Promise<Verifier>;
};

/** Pin the manifest at enrollment. Only a routed comparison needs the algorithm. */
export function lazyVerifier(source: Declaration): Verifier {
  const { key, reasons, load } = ownData(source, ['key', 'reasons', 'load']);
  const labels = copyJson(reasons, 4096, true);
  if (typeof key !== 'string' || !Array.isArray(labels) || typeof load !== 'function')
    throw new Error('Invalid lazy verifier declaration.');
  const manifest = { key, reasons: labels };

  const resolve = async (): Promise<Verifier> => {
    const loaded = ownData(await load(), ['key', 'reasons', 'compare']);
    const codes = copyJson(loaded.reasons, 4096, true);
    if (
      loaded.key !== key ||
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
