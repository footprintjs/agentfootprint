import type { ToolOf } from '../arguments/resolve.js';

/** What an armed agent hands the results layer's mount — closures, never scope. */
export interface ResultsMountDeps {
  /** The implementation that answered a name — the shared dispatch resolver's. */
  readonly toolOfFor: (scope: object) => ToolOf;
}
