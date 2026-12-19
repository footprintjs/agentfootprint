import type { Authority } from '../fields/source.js';

/** One top-level scalar. The host defines the exact subject, unit and observation or forecast interval. */
export interface ObservationField {
  readonly key: string;
  readonly subject: string;
  readonly unit: string;
  readonly scope: string;
  readonly tool: string;
  /** Tool-free recall only. Pin a unique historical occurrence under this grant. */
  readonly historicalOccurrence?: string;
  /** Require this particular shared snapshot only when the task calls for one. */
  readonly snapshot?: string;
  /** Trusted clock and inclusive maximum age in milliseconds. */
  readonly freshness?: { readonly asOfMs: number; readonly maxAgeMs: number };
  /** Compare a second named source for this same subject, unit, field and period. */
  readonly compare?: { readonly tool: string; readonly policy: 'primary' | 'agreement' };
}

/** The host authenticates one reading for the current run and grant. Use a fresh revision even
 * when another run reused a provider's call ID. Each key identifies the column being read. */
export interface ObservationReceipt {
  readonly tool: string;
  readonly occurrence: string;
  readonly revision: string;
  readonly values: Readonly<
    Record<
      string,
      {
        readonly subject: string;
        readonly unit: string;
        readonly scope: string;
        readonly snapshot?: string;
        /** Time of measurement as Unix milliseconds. Retrieval time does not qualify. */
        readonly measuredAtMs?: number;
        readonly value?: number | string | boolean;
      }
    >
  >;
}

/** Host-authorized readings only. A tool name or provider call ID alone cannot authenticate a reading. */
export interface ObservationVerificationOptions {
  readonly task: string;
  readonly revision: string;
  readonly fields: readonly ObservationField[];
  /** Check this run's grant and, if supplied, the exact tool occurrence. */
  allowed(tool: string, occurrence?: string): boolean;
  /** Return a bounded receipt under that same grant. Called at most once per source per validation. */
  read(
    tool: string,
    occurrence: string,
    signal: AbortSignal,
  ): ObservationReceipt | undefined | Promise<ObservationReceipt | undefined>;
}

/** Select one numeric facts[] column from a describedResult. The answer must carry entity and that column.
 * Use the same entity and field in .claims(). The reader attests occurrence and revision only. */
export interface ServedFactVerificationOptions
  extends Pick<Authority, 'revision' | 'allowed' | 'read'> {
  readonly task: string;
  readonly tool: string;
  readonly field: string;
  readonly entity: string;
  /** Effective tool argument which carries the trusted entity. */
  readonly argument: string;
}
