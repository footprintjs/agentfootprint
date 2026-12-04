import type { PointerLiveness } from '../../../artifacts/pointers.js';
import type { ArtifactScope } from '../../../artifacts/types.js';
import { resolveToolWants } from '../../../artifacts/wants.js';
import type { InnerOccurrenceAddress } from '../../../lib/callOccurrence.js';
import { innerOrdinal, innerOwnerKey } from '../../../lib/innerOccurrence.js';
import type { ToolArgs } from '../../../tools/runChain.js';
import type { Tool } from '../../../tools/tools.js';
import type { TrialParent } from './authority.js';

export interface ArtifactTrial {
  readonly scope: ArtifactScope;
  readonly pointerLiveness?: PointerLiveness;
  readonly parent: TrialParent;
  readonly isCurrentRun: () => boolean;
}

/** Capture a lease over the selected executable and native parent before the first gate. */
export function prepareTrialAdmission(
  trial: ArtifactTrial | undefined,
  tool: Tool | undefined,
  address: InnerOccurrenceAddress | undefined,
  assertOpen: () => void,
) {
  if (trial === undefined || tool === undefined || tool.wants === undefined) return unavailable();
  const { parent, isCurrentRun, pointerLiveness } = trial;
  const scope = Object.freeze({ ...trial.scope });
  const { host } = parent;
  if (tool !== host.inner || address === undefined || innerOrdinal(address) === undefined)
    return unavailable();
  const owner = innerOwnerKey(parent);
  if (owner === undefined || innerOwnerKey(address) !== owner) return unavailable();
  const wants = Object.freeze({ ...tool.wants });
  if (Object.keys(wants).length > 2) return unavailable();
  const schema = tool.schema.inputSchema;
  const receiver = tool;
  const execute = receiver.execute;
  let issued = 0;
  let returned = 0;
  let redeemed = 0;
  const boundAddress = address;
  const generation = currentGeneration();
  if (generation === undefined) return unavailable();

  function currentGeneration() {
    try {
      return host.generation(boundAddress, scope, receiver);
    } catch {
      return unavailable();
    }
  }

  function assertCurrent() {
    // The executable lookup can run a getter. Check the grant and lifetime after it.
    if (receiver.execute !== execute || currentGeneration() !== generation || !isCurrentRun())
      return unavailable();
    assertOpen();
  }

  return {
    assertCurrent,
    readCounts: () => ({ issued, returned, redeemed }),
    async redeem(args: ToolArgs, checkPermission: () => Promise<void>) {
      const result = await resolveToolWants(
        {
          get: async (requestedScope, ref) => {
            assertCurrent();
            let record;
            let pending = true;
            let admitted = false;
            try {
              record = await host.read(requestedScope, ref, address, () => {
                assertCurrent();
                if (!pending || admitted || issued >= 2) return unavailable();
                admitted = true;
                issued++;
              });
              if (!admitted) return unavailable();
              returned++;
            } catch {
              assertCurrent();
              throw new Error('Declared artifacts were unavailable for this inner call.');
            } finally {
              pending = false;
            }
            assertCurrent();
            return record;
          },
        },
        scope,
        tool.schema.name,
        wants,
        args,
        schema,
        () => {
          assertCurrent();
          redeemed++;
        },
        pointerLiveness && {
          canObserve: async () => {
            await checkPermission();
            return true;
          },
          probe(request) {
            // Reconfirm the original occurrence and generation at the host callback itself.
            assertCurrent();
            return pointerLiveness(request);
          },
        },
      );
      assertCurrent();
      if (!result.ok) throw new Error('Declared artifacts were unavailable for this inner call.');
      return result;
    },
    execute,
  };
}

function unavailable(): never {
  throw new Error('Current authority for this inner artifact call could not be established.');
}
