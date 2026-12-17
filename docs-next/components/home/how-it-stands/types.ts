/**
 * The shape of stands.json, the data behind /how-it-stands. The generator in scripts/how-it-stands/record.mts writes
 * it: it runs nine small weather agents with a scripted model against the library, each set up to show one check at
 * work, saves each run with `recordRun`, reads the saving back as plain JSON, and keeps what the record holds: the
 * lines, what the gate did, the standing and its reasons, the checks that ran. The page only reads it.
 */
import type { LineFrom } from '../clay/floor';

/** One run per thing the page shows. The order is the film's. */
export const STAND_RUN_IDS = ['shape', 'rule', 'person', 'gap', 'empty', 'flag', 'known', 'fields', 'none'] as const;
export type StandRunId = (typeof STAND_RUN_IDS)[number];

/** One line of the saved record, as the board shows it, in write order. */
export interface StandLine {
  /** `history[2]`, `coverageDeclared[0]`, `answerValidation` … */
  readonly id: string;
  readonly key: string;
  /** The stage whose commit wrote it, and that commit's place in the run's log. */
  readonly stage: string;
  readonly runtimeStageId: string;
  readonly commit: number;
  readonly from: LineFrom;
  /** The written value as the page shows it: a message's words, a tool request as `name(args)`, a value as JSON. */
  readonly value: string;
}

/** What the gate in front of the tool did with the model's call, from the event the library filed. */
export interface Gate {
  /** The event's type: `agentfootprint.validation.args_invalid`, `agentfootprint.permission.check` … */
  readonly event: string;
  /** The call the model asked for, as `name(args)`. */
  readonly asked: string;
  /** The event's own values, as the page shows them. */
  readonly fields: readonly (readonly [string, string])[];
  /** What the model was sent back in place of a result, word for word. Absent when the run paused instead. */
  readonly sentBack?: string;
}

/** A reason on the standing, and the record line it points at. */
export interface StandReason {
  readonly reason: string;
  /** The board line's id. */
  readonly entry: string;
  readonly path: string;
}

/** One row of the run's disposition ledger (`agentfootprint.integrity.disposition`). */
export interface LedgerRow {
  readonly check: string;
  readonly seam: string;
  /** Passed or failed: the check met something in its scope. */
  readonly checked: number;
  /** Of those, how many it filed a finding for. */
  readonly findings: number;
  readonly notApplicable: number;
  readonly unreachable: number;
}

export interface StandRun {
  readonly id: StandRunId;
  /** How the agent was set up, as the builder calls that matter here. */
  readonly setup: readonly string[];
  /** Every tool call the model asked for, as `name(args)`, in order. */
  readonly calls: readonly string[];
  /** How many times the weather tool's own code ran. */
  readonly toolRan: number;
  readonly gate?: Gate;
  readonly board: readonly StandLine[];
  /** The model's last words, as the record holds them. Absent when the run paused before the model answered. */
  readonly answer?: string;
  /** What the caller got back. Absent when the run paused. */
  readonly delivered?: string;
  readonly paused: boolean;
  /** `known`, `consistent`, `not-sure`, `ask`, `not-assessed`: read from the saved recording. */
  readonly standing: string;
  readonly reasons: readonly StandReason[];
  /** The checks the standing counted, and on how many of their subjects each ran. */
  readonly checks: readonly { readonly check: string; readonly ran: number; readonly of: number }[];
  /** Names and numbers the answer holds that no tool result held, and the posture they were judged under. */
  readonly unsupported?: { readonly posture: string; readonly values: readonly string[] };
  /** The answer checks' report: its mode, its status and one row per check. */
  readonly validation?: {
    readonly mode: string;
    readonly status: string;
    readonly checks: readonly { readonly id: string; readonly path: string; readonly disposition: string; readonly reason?: string }[];
  };
  readonly ledger: readonly LedgerRow[];
  /** The account's "How sure" row, word for word (`accountForAnswer`). */
  readonly howSure: readonly string[];
}

export interface StandData {
  readonly recordedWith: string;
  readonly question: string;
  /** Every tool the agents registered, the weather station first. */
  readonly tools: readonly string[];
  readonly runs: Readonly<Record<StandRunId, StandRun>>;
}
