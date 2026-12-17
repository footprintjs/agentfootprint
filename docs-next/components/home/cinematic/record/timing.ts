/** When a record's lines move, on the film's cursor. A leaf: pages read it without pulling in three.js. */

/** How long a line flies to the glass, on the film's cursor. */
export const FLIGHT = 0.12;

/** When a staged line rises over its writer, when its step commits, and when it lands on the glass. */
export interface Moment {
  readonly up: number;
  readonly commit: number;
  readonly land: number;
  /** Its step: lines of one step stand together in the air. */
  readonly step: string;
}
