/** When a record's lines move, on the film's cursor. A leaf: pages read it without pulling in three.js. */

/** How long a committed line's light takes to reach the record's header, on the film's cursor. */
export const FLIGHT = 0.12;

/**
 * When a line is written (staged over its writer, `pending` on the header), when its step commits, and when its light
 * reaches the header and it reads `written` there.
 */
export interface Moment {
  readonly up: number;
  readonly commit: number;
  readonly land: number;
  /** Its step: lines of one step commit together. */
  readonly step: string;
}
