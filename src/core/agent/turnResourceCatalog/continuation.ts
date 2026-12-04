import type { CatalogCapture, TurnResourceCatalog } from './types.js';

/** The checkpoint identifies its latest native leg. Only the host can attest a later leg's owner. */
export function ownsCatalogLeg(
  port: TurnResourceCatalog,
  address: NonNullable<CatalogCapture['address']>,
  legId: string | undefined,
): legId is string {
  return !!legId && (address.runId === legId || port.continuations?.owns(address, legId) === true);
}

/** Bind the admitted native origin before it can become a subsequent checkpoint. */
export function bindCatalogLeg(
  port: TurnResourceCatalog,
  address: NonNullable<CatalogCapture['address']>,
  previousId: string,
  nextId: string,
): void {
  if (port.canRecover(address, address.identity) !== true)
    throw new Error('Catalog recovery withheld');
  if (port.continuations && port.continuations.bind(address, previousId, nextId) !== true)
    throw new Error('Cannot bind the continued catalog to this native run');
}

export function coveredCatalog(capture: CatalogCapture): CatalogCapture {
  const { retained: _retained, ...covered } = capture;
  return covered;
}
