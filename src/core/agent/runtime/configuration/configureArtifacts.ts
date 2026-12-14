import { assertArtifactPlacement } from '../../../../artifacts/placement.js';
import type { AgentOptions } from '../../types.js';
import type { AgentConfigurationValues } from './values.js';

export function configureArtifacts(
  config: AgentConfigurationValues,
  artifacts: AgentOptions['artifacts'],
): void {
  // The claim-check seam (9.21.0). One store per agent, attached at
  // construction — idempotent by shape: there is no second door to attach a
  // competing one through, so "one per agent" is a fact of the type rather
  // than a runtime check. Since 9.22.0 the option also takes the object
  // form `{ store, placement? }` — normalized HERE so every downstream
  // reader keeps seeing exactly one store and one optional dial.
  if (artifacts) {
    if ('store' in artifacts) {
      // The object form. A shape with `placement` but no store cannot be
      // SPELLED in TypeScript, but plain JavaScript can hand us one — and a
      // threshold with nowhere to put what it catches is configuration
      // that lies, so it is refused by name rather than half-read.
      if (artifacts.store === undefined || artifacts.store === null) {
        throw new Error(
          'Agent: artifacts was passed in its object form without a `store`. The placement ' +
            'threshold refs results INTO the store, so it cannot exist without one — pass ' +
            '`artifacts: { store: inMemoryArtifacts(), placement: { maxInlineChars } }` (or ' +
            'fileArtifacts / sqliteArtifacts / any ArtifactStore), or drop `artifacts`.',
        );
      }
      assertArtifactPlacement('Agent', artifacts.placement);
      config.artifactStore = artifacts.store;
      if (artifacts.pointerLiveness !== undefined) {
        if (typeof artifacts.pointerLiveness !== 'function')
          throw new TypeError('artifacts.pointerLiveness must be a function.');
        config.pointerLiveness = artifacts.pointerLiveness;
      }
      if (artifacts.autoPresent !== undefined && typeof artifacts.autoPresent !== 'boolean') {
        throw new TypeError('Agent artifacts.autoPresent must be a boolean.');
      }
      if (artifacts.autoPresent === false) config.artifactAutoPresent = false;
      if (artifacts.placement !== undefined) {
        config.artifactPlacement = artifacts.placement;
      }
      // The recordings dial (9.26.0). `true` and `{ … }` normalize to ONE
      // shape here, so every downstream reader asks a single question
      // ("is there a recordings option?") rather than re-deriving the union.
      if (artifacts.recordings === true) {
        config.artifactRecordings = {};
      } else if (typeof artifacts.recordings === 'object' && artifacts.recordings !== null) {
        const recordings = artifacts.recordings;
        const trust = recordings.trustBoundaries;
        if (trust !== undefined && typeof trust !== 'function')
          throw new TypeError(
            'Agent artifacts.recordings.trustBoundaries needs a recorder factory.',
          );
        if (![undefined, 'whole', 'parts'].includes(recordings.layout))
          throw new TypeError("Agent artifacts.recordings.layout is 'whole' or 'parts'.");
        if (
          recordings.accountEvidence !== undefined &&
          (typeof recordings.accountEvidence !== 'boolean' ||
            (recordings.accountEvidence && recordings.layout !== 'parts'))
        )
          throw new TypeError(
            "Agent artifacts.recordings.accountEvidence is a boolean and requires layout 'parts' when enabled.",
          );
        if (
          recordings.onCauseReady !== undefined &&
          (typeof recordings.onCauseReady !== 'function' || recordings.layout !== 'parts')
        )
          throw new TypeError(
            "Agent artifacts.recordings.onCauseReady needs a callback and layout 'parts'.",
          );
        config.artifactRecordings = { ...recordings, trustBoundaries: trust };
      }
    } else {
      if ('autoPresent' in artifacts && typeof artifacts.put !== 'function') {
        throw new TypeError('Agent artifacts.autoPresent requires an artifact store.');
      }
      config.artifactStore = artifacts;
    }
  }
}
