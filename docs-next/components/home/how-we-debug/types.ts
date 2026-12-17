/**
 * The shape of walk.json, the data behind /how-we-debug. The generator in scripts/how-we-debug/record.mts writes it:
 * it records one run of a weather agent with a planted bug, reads the saved recording back through the library's own
 * read tools, and keeps their real outputs. The page only reads it.
 */
import type { LineFrom } from '../clay/floor';

/** One line of the saved recording, as the board shows it, in write order. */
export interface BoardLine {
  /** `history[2]`, `llmLatestContent` … */
  readonly id: string;
  readonly key: string;
  /** The stage whose commit wrote it, and that commit's position in the run's log. */
  readonly stage: string;
  readonly runtimeStageId: string;
  readonly commit: number;
  readonly from: LineFrom;
  /** The written value, as the page shows it: a message's words, a tool request as `name(args)`. */
  readonly value: string;
}

/** One read of the saved recording: the exact call, and what it gave back. */
export interface Read {
  /** The read tool's own name: `who_wrote`, `servedAt` … */
  readonly tool: string;
  /** The call as code. */
  readonly call: string;
  /** What it gave back: a read tool's text as it is, a structured return as JSON. */
  readonly output: string;
  /** Present when `output` is not the whole return: what was kept and what was left out, said plainly. */
  readonly trimmed?: string;
}

export interface DebugWalk {
  readonly recordedWith: string;
  readonly question: string;
  /** What the agent said. The model is scripted (the mock provider): the bug is in the tool. */
  readonly answer: string;
  /** The planted bug: the tool's station lookup sends this city to this station. */
  readonly bug: { readonly city: string; readonly station: string };
  /** Every tool the agent registered, the weather station first. */
  readonly tools: readonly string[];
  readonly board: readonly BoardLine[];
  /** 2. Who wrote this answer? */
  readonly who: Read & {
    readonly key: string;
    readonly runtimeStageId: string;
    readonly stage: string;
    /** Which of the model's calls that stage was: 2 for the second. */
    readonly callNumber: number;
    /** How many calls the model got in this run. */
    readonly calls: number;
  };
  /** 3. What did the model see? */
  readonly saw: Read & {
    readonly epoch: number;
    readonly callRuntimeStageId: string;
    readonly messages: readonly { readonly role: string; readonly text: string }[];
    readonly toolsOffered: readonly string[];
    readonly gaps: readonly { readonly gap: string; readonly why: string }[];
  };
  /** 4. Where did that line come from? */
  readonly born: Read & {
    readonly line: string;
    readonly runtimeStageId: string;
    readonly verb: string;
    readonly attribution: string;
    /** The tool's own words for how sure the attribution is: `engine-recorded, exact`. */
    readonly how: string;
  };
  /** Beside 4: every place the words "88F" were written. */
  readonly find: Read & {
    readonly query: string;
    readonly matches: readonly { readonly runtimeStageId: string; readonly key: string; readonly verb: string }[];
  };
  /** 5. What did the tool do? */
  readonly tool: Read & {
    readonly toolCallId: string;
    readonly toolName: string;
    readonly runtimeStageId: string;
    readonly proposed: string;
    readonly ranWith: string;
    readonly result: string;
    readonly outcome: string;
    readonly boundary: string;
  };
  /** 6. Explain this answer. */
  readonly account: Read & {
    readonly rows: readonly {
      readonly id: string;
      readonly heading: string;
      readonly lines: readonly { readonly text: string; readonly source: string; readonly status: string }[];
    }[];
  };
}
