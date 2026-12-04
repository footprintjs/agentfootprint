export interface HostTurnOptions {
  /** Enable host-ended turns and record reply authorship. Defaults to false. */
  readonly hostEndedTurns?: boolean;
  /** Supply an authorized, turn-start directory to qualified model calls. */
  readonly turnResourceCatalog?: import('../turnResourceCatalog/types.js').TurnResourceCatalog;
}
