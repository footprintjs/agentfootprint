import { checkNotes } from './notes.js';
import { resolveAnswerValidation } from '../../answer-validation/validate.js';
import { copyJson, ownData } from '../../lib/boundedJson.js';
import type { AgentBuilder } from '../../core/Agent.js';
import type { AnswerValidationOptions } from '../../answer-validation/types.js';
import { compare, fieldVerdict } from '../../answer-validation/correction/evidence.js';
import {
  assessActionClaim,
  type ActionClaimInput,
} from '../../answer-validation/correction/index.js';
import {
  planRequestedFacts,
  type RequestedFactCatalog,
} from '../../answer-validation/requestedFacts/fromQuestion.js';
import type { RequestedFacts } from '../../answer-validation/requestedFacts/types.js';
import { type AnswerDelivery, type AnswerDeliveryOptions, withheld } from './decision.js';
import { prepareDelivery } from './settle.js';

export type DeliverySurface = 'answer' | 'summary' | 'handoff';

/** One isolated invocation. Never expose the provider or a raw event stream to a reader. */
export interface GuardedTurnOptions<T = unknown>
  extends Omit<AnswerDeliveryOptions, 'reviewProse'> {
  readonly catalog: RequestedFactCatalog;
  /** Return a fresh builder with the requested tools, schema and claims. */
  readonly create: (request: RequestedFacts) => AgentBuilder;
  readonly validation: Omit<AnswerValidationOptions<T>, 'requestedFacts'>;
  /** Check the recipient as well as the underlying turn and field grants. */
  readonly allowSurface: (surface: DeliverySurface) => boolean;
  /** Optional host-authenticated record for this request, never free text. */
  readonly priorAction?: {
    readonly input: ActionClaimInput;
    readonly allowed: (surface: DeliverySurface) => boolean;
  };
}

function actionNote(prior: ActionClaimInput | undefined) {
  if (prior === undefined) return { kind: 'clear' } as const;
  const result = assessActionClaim(prior, true);
  if (result.verdict === 'withheld') return withheld;
  if (result.verdict === 'unverified')
    return {
      kind: 'unknown',
      text: 'I couldn’t verify the earlier account of which checks ran.',
    } as const;
  if (result.reply) {
    const text = 'Earlier run (' + result.reply.author + '). ' + result.reply.text;
    // A disproved call count takes precedence in the aggregate verdict, but
    // correcting it cannot verify an independently asserted timeout count.
    const { claim, record } = prior;
    if (
      result.verdict === 'contradicted' &&
      claim?.timeouts !== undefined &&
      fieldVerdict('timeouts', claim.timeouts, compare(claim, record)) === 'unverified'
    )
      return {
        kind: 'unknown',
        author: result.reply.author,
        text: text + ' I couldn’t verify the earlier timeout count.',
      } as const;
    return { kind: 'note', text, author: result.reply.author } as const;
  }
  return result.verdict === 'confirmed' ? ({ kind: 'clear' } as const) : withheld;
}

/**
 * One verified projection shared by chat, summaries and handoffs. A new
 * paraphrase is a new claim and must be checked in a separate turn.
 */
export function guardedTurn<T = unknown>(question: string, options: GuardedTurnOptions<T>) {
  const {
    catalog,
    create,
    validation,
    allowed,
    authorizeField,
    allowSurface,
    mode,
    signal,
    priorAction,
  } = options;
  const planned = planRequestedFacts(catalog, question);
  const base = resolveAnswerValidation(validation);
  if (base.requestedFacts)
    throw new Error('guardedTurn requires one source of requested facts per turn.');
  const policy = {
    ...base,
    agentChecks: base.agentChecks.includes('claims')
      ? base.agentChecks
      : [...base.agentChecks, 'claims' as const],
  };
  const consumed = new Set<DeliverySurface>();
  const stopped = () => signal?.aborted === true;
  const cancelled = { kind: 'cancelled' } as const;
  let grantHistory: ((surface: DeliverySurface) => boolean) | undefined;
  let prior: ActionClaimInput | undefined;
  let invalid = false;
  if (priorAction !== undefined) {
    try {
      const data = ownData(priorAction, ['input', 'allowed']);
      if (typeof data.allowed !== 'function') throw new Error('Missing history grant.');
      grantHistory = data.allowed as (surface: DeliverySurface) => boolean;
      prior = copyJson(data.input, 1024 * 1024, true, 8) as ActionClaimInput;
    } catch {
      invalid = true;
    }
  }
  const granted = (surface: DeliverySurface) =>
    allowSurface(surface) === true &&
    (prior === undefined || grantHistory?.(surface) === true) &&
    allowed() === true;

  const notes = checkNotes(
    options.whatWasChecked,
    authorizeField,
    (surface) => !stopped() && granted(surface),
  );

  async function run(): Promise<AnswerDelivery | (() => AnswerDelivery)> {
    if (stopped()) return cancelled;
    if (planned.kind === 'ask') return { kind: 'ask' };
    const note = actionNote(prior);
    if (note.kind === 'withheld' || (note.kind === 'unknown' && mode === 'strict')) return withheld;
    const requestedFacts = planned.requestedFacts;
    const agent = create(requestedFacts)
      .answerValidation({ ...policy, requestedFacts })
      .build();
    try {
      const settle = prepareDelivery(
        agent,
        () => agent.run(question, { signal }),
        {
          mode,
          allowed,
          authorizeField,
          signal,
        },
        notes.capture,
      );
      return await settle();
    } finally {
      await agent.shutdown();
    }
  }

  let pending: ReturnType<typeof run> | undefined;
  type Prepared = AnswerDelivery | (() => AnswerDelivery);
  async function prepare(surface: DeliverySurface): Promise<Prepared> {
    if (surface !== 'answer' && surface !== 'summary' && surface !== 'handoff') return withheld;
    if (consumed.has(surface)) return { kind: 'consumed' };
    consumed.add(surface);
    try {
      if (stopped()) return cancelled;
      if (invalid || !granted(surface)) return withheld;
      if (!pending) {
        // Recheck each waiting recipient before sharing an invocation. A
        // withdrawal during scheduling must stay local to that recipient.
        await Promise.resolve();
        if (stopped()) return cancelled;
        if (!granted(surface)) return withheld;
        pending ??= run();
      }
      return await pending;
    } catch {
      return stopped() ? cancelled : withheld;
    }
  }
  // Render after the final await, including the stream's last async boundary.
  function finish(surface: DeliverySurface, render: Prepared): AnswerDelivery {
    try {
      if (stopped()) return cancelled;
      if (typeof render !== 'function') {
        if ((render.kind === 'ask' || render.kind === 'paused') && !granted(surface))
          return withheld;
        return { ...render };
      }
      if (!granted(surface)) return withheld;
      const answer = render();
      if (!('text' in answer)) return answer;
      if (!granted(surface)) return withheld;
      const note = actionNote(prior);
      if (stopped()) return cancelled;
      if (note.kind === 'withheld') return withheld;
      if (note.kind === 'unknown') {
        if (mode === 'strict') return withheld;
        notes.delivered(surface, note.author);
        return {
          kind: 'review',
          text:
            (answer.kind === 'review' ? '' : 'Human judgment required. ') +
            answer.text +
            ' ' +
            note.text,
        };
      }
      notes.delivered(surface, note.kind === 'note' ? note.author : undefined);
      return note.kind === 'note'
        ? { kind: answer.kind, text: answer.text + ' ' + note.text }
        : answer;
    } catch {
      return stopped() ? cancelled : withheld;
    }
  }
  return {
    /** Read optional What was checked lines for a recipient who received this answer. */
    notes: (surface: DeliverySurface = 'answer') => notes.read(surface),
    async read(surface: DeliverySurface = 'answer'): Promise<AnswerDelivery> {
      return finish(surface, await prepare(surface));
    },
    async *text(surface: DeliverySurface = 'answer'): AsyncIterable<string> {
      const answer = finish(surface, await prepare(surface));
      if ('text' in answer) yield answer.text;
    },
  };
}
