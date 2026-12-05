let proxyCheck: ((candidate: unknown) => boolean) | null | undefined;

/** Node's `util.types.isProxy`, looked up once; runs no trap. False where absent. */
export function isProxyValue(value: object): boolean {
  if (proxyCheck === undefined) {
    proxyCheck = null;
    try {
      const host = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } })
        .process;
      const util = host?.getBuiltinModule?.('node:util') as
        | { types?: { isProxy?: (candidate: unknown) => boolean } }
        | undefined;
      const check = util?.types?.isProxy;
      if (typeof check === 'function') proxyCheck = check;
    } catch {
      proxyCheck = null;
    }
  }
  return proxyCheck !== null && proxyCheck(value);
}
