/**
 * The shape of runs.json, the data behind /how-it-works. The generator in
 * scripts/how-it-works/record.mts writes it from real runs; the page only reads it.
 */
export type RunId = 'a' | 'b' | 'c' | 'd' | 'e';
export const RUN_IDS: readonly RunId[] = ['a', 'b', 'c', 'd', 'e'];

/**
 * Where an entry's data came from. The stage that wrote it is a separate field.
 * `app` is the app's own declaration or check; `verifier` is one of the library's
 * versioned field algorithms the app's plan selected.
 */
export type EntryFrom =
  | 'person'
  | 'model'
  | 'tool'
  | 'tool-declaration'
  | 'framework'
  | 'app'
  | 'verifier';

export interface RecordEntry {
  /** `history[2]`, `coverageDeclared[0]`, `answerValidation.checks[1]` … */
  readonly id: string;
  readonly key: string;
  /** The framework stage whose commit wrote it. */
  readonly stage: string;
  readonly runtimeStageId: string;
  /** `run` = the agent's own commit log; `final` = the Final step's log, where each field decision is its own stage. */
  readonly log: 'run' | 'final';
  /** The commit's position in that log. */
  readonly commit: number;
  readonly from: EntryFrom;
  /** Whether the answer check (`answerFoldReads`) reads this key. */
  readonly read: boolean;
  /** The entry's own fields, as the record holds them (ids and hashes left out). */
  readonly fields: readonly (readonly [string, string])[];
  /** Another entry this one points at. */
  readonly points?: string;
  /**
   * In the step the tool ran in: whether the framework wrote this line before the tool started or after it, as the
   * run's live write events and the tool's own start ordered them. Absent in every other step.
   */
  readonly order?: 'before-tool' | 'after-tool';
}

export interface ModelCall {
  readonly iteration: number;
  readonly instructionsChars: number;
  readonly messages: readonly { readonly source: string; readonly text: string }[];
  readonly tools: readonly string[];
  /** Rules and skills the injection engine turned on for this call. */
  readonly activated: number;
}

export interface AccountRow {
  readonly id: string;
  readonly heading: string;
  readonly lines: readonly {
    readonly text: string;
    readonly source: string;
    readonly status: string;
    readonly item: boolean;
  }[];
}

/** What the app declared before the model answered. Absent when it declared nothing. */
export interface FieldPlan {
  readonly mode: string;
  /** The app's own check, which enforcement requires beside the routed ones. */
  readonly appCheck: string;
  readonly fields: readonly {
    readonly key: string;
    readonly kind: string;
    /** The one versioned algorithm the router picked, as the record names it. */
    readonly algorithm: string;
    readonly decision: string;
    readonly reason: string;
  }[];
}

export interface HowRun {
  readonly id: RunId;
  /** What the tool did. */
  readonly tool: { readonly kind: 'returned' | 'threw' | 'absent'; readonly text: string };
  readonly calls: readonly ModelCall[];
  readonly entries: readonly RecordEntry[];
  /** Scalar keys the check also reads, with their values in this run. */
  readonly flags: readonly (readonly [string, string])[];
  /**
   * Every other key the run's record writes (its own log and the Final step's), which the page does not show as a line:
   * token counts, timings, what each call was sent and so on. The header's footnote names them in plain words.
   */
  readonly unshown: readonly string[];
  readonly plan?: FieldPlan;
  /** `heldBack`: the stream kept the words back until the answer checks passed. */
  readonly answer: { readonly text: string; readonly stage: string; readonly heldBack: boolean };
  /** What the caller got back: the answer, or the reason it was withheld. */
  readonly delivered: string;
  readonly withheld: boolean;
  /** The library's line after the answer, when the run printed one. */
  readonly standingLine: string;
  readonly standing: string;
  readonly support?: string;
  readonly reasons: readonly { readonly reason: string; readonly entry: string; readonly path: string }[];
  readonly checks: readonly { readonly check: string; readonly ran: number; readonly of: number }[];
  /** The live run's standing, when it gave one (a withheld answer gives none). */
  readonly liveStanding: string | null;
  readonly account: readonly AccountRow[];
}

export interface HowItWorksData {
  readonly recordedWith: string;
  readonly question: string;
  readonly runs: Readonly<Record<RunId, HowRun>>;
}
