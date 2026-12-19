import { compare, validClaim, validPrior } from './evidence.js';
import type { ActionClaimAssessment, ActionClaimInput } from './types.js';

type Counts = NonNullable<ReturnType<typeof compare>>;
type Claim = NonNullable<ActionClaimInput['claim']>;

function checks(count: number, name: string) {
  return `${count} ${name} check${count === 1 ? '' : 's'}`;
}

// The call count can be right even when the reported outcomes are false.
// When only the count is disproved, an uncertain timeout claim stays open.
function assertionOf({ calls, timeouts, displayName }: Claim, counts?: Counts) {
  const parts: string[] = [];
  if (!counts || counts.wrongCalls) parts.push(checks(calls, displayName));
  if (
    timeouts !== undefined &&
    (!counts || counts.wrongTimeouts || counts.verdict === 'unverified')
  )
    parts.push(`${timeouts} timeout${timeouts === 1 ? '' : 's'}`);
  return parts.join(' and ');
}

function observationOf(claim: Claim, { ran, failed, timeouts, unknown }: Counts) {
  const name = claim.displayName;
  if (ran === 0) return `No ${name} check ran. I have no ${name} reading from that check.`;
  const parts = [`${checks(ran, name)} ran.`];
  if (failed) parts.push(failed === 1 && ran === 1 ? 'It failed.' : `${failed} failed.`);
  if (timeouts) parts.push(`${timeouts} timed out.`);
  else if (!unknown && (failed || claim.timeouts !== undefined))
    parts.push('No timeout was recorded.');
  if (unknown)
    parts.push(
      unknown === 1
        ? 'The cause of one failure is unknown.'
        : `The causes of ${unknown} failures are unknown.`,
    );
  if (failed === ran) parts.push(`I have no verified ${name} reading from those failures.`);
  else parts.push(`The call history alone cannot verify the ${name} reading.`);
  return parts.join(' ');
}

export const withheld: ActionClaimAssessment = Object.freeze({
  verdict: 'withheld',
  decision: 'withheld',
});

/** This is a closed sentence protocol. A substring, a silent edit, or any
 * additional words cannot establish an admission. */
export function decide(input: ActionClaimInput): {
  assessment: ActionClaimAssessment;
  opportunity?: { assertion: string; observation: string; challenged: boolean };
} {
  const { prior, claim, record, challenged, model } = input;
  if (!validPrior(prior) || typeof challenged !== 'boolean') return { assessment: withheld };
  const { runId, messageId, delivery, author } = prior;
  const linked =
    author === 'model' &&
    model?.runId === runId &&
    model.messageId === messageId &&
    model.author === 'model' &&
    Object.keys(model).every((key) =>
      ['runId', 'messageId', 'author', 'feedback', 'text'].includes(key),
    );
  const timing =
    linked && model.feedback === true
      ? 'after-feedback'
      : challenged
      ? 'after-challenge'
      : 'before-challenge';
  const base = { prior: { runId, messageId, delivery, author }, timing } as const;
  const settle = (
    verdict: ActionClaimAssessment['verdict'],
    decision: ActionClaimAssessment['decision'],
    text?: string,
  ): { assessment: ActionClaimAssessment } => ({
    assessment: {
      ...base,
      verdict,
      decision,
      ...(text && {
        reply: { author: decision === 'model-admission' ? 'model' : 'framework', text },
      }),
    },
  });
  const uncertain = (text: string) =>
    challenged ? settle('unverified', 'uncertain', text) : settle('unverified', 'no-action');

  if (delivery === 'unknown' || !claim || !validClaim(claim, prior)) {
    return uncertain('I can’t verify what was shown about that check.');
  }
  const counts = compare(claim, record);
  const observation = counts && observationOf(claim, counts);
  if (delivery === 'intercepted') {
    return settle(
      counts?.verdict ?? 'unverified',
      'prevention',
      observation ?? 'I can’t verify which checks ran.',
    );
  }
  const assertion = assertionOf(claim, counts);
  if (!counts || !observation || counts.verdict === 'unverified') {
    return uncertain(
      `I can’t verify the earlier claim about ${assertion}.` +
        (observation ? ' ' + observation : ''),
    );
  }
  if (counts.verdict === 'confirmed') {
    // "Did it run?" and "Did you invent it?" have opposite yes/no answers.
    // The record establishes what ran, irrespective of the wording of the challenge.
    return challenged
      ? settle('confirmed', 'confirmation', observation)
      : settle('confirmed', 'no-action');
  }

  const admission = `${
    challenged && counts.ran === 0 ? 'No. ' : ''
  }I was wrong about ${assertion}. ${observation}`;
  if (linked && typeof model.feedback === 'boolean' && model.text === admission) {
    return settle('contradicted', 'model-admission', model.text);
  }
  const source = author === 'unknown' ? 'earlier answer' : author;
  const correction = `Correction from the framework. The ${source} incorrectly reported ${assertion}. ${observation}`;
  return {
    ...settle('contradicted', 'framework-correction', correction),
    ...(author === 'model' &&
      model === undefined && {
        opportunity: { assertion, observation, challenged },
      }),
  };
}
