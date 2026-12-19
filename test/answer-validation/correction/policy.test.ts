import { describe, expect, it, vi } from 'vitest';
import {
  assessActionClaim,
  correctActionClaim,
  type ActionClaimInput,
} from '../../../src/answer-validation/correction/index.js';
import {
  admission,
  assertion,
  claim,
  input,
  model,
  observation,
  prior,
  record,
} from './fixture.js';

const authorized = () => true;
const attempt = () => vi.fn(async () => ({ author: 'model' as const, text: model.text }));
const reopen = (from: ActionClaimInput) =>
  assessActionClaim(JSON.parse(JSON.stringify(from)), true);

describe('attribution on the next authorized reply', () => {
  it('distinguishes an unprompted model admission from a challenge and framework feedback', async () => {
    const untouched = structuredClone(input);
    const spontaneous = reopen({
      ...input,
      challenged: false,
      model: { ...model, text: admission },
    });
    expect(spontaneous).toMatchObject({
      verdict: 'contradicted',
      timing: 'before-challenge',
      decision: 'model-admission',
      reply: { author: 'model', text: admission },
    });
    expect(reopen({ ...input, model })).toMatchObject({
      timing: 'after-challenge',
      decision: 'model-admission',
    });
    const once = attempt();
    const actual = await correctActionClaim(input, { authorized, attempt: once });
    expect(once).toHaveBeenCalledExactlyOnceWith({ assertion, observation, challenged: true });
    expect(actual).toMatchObject({
      timing: 'after-feedback',
      decision: 'model-admission',
      reply: { author: 'model', text: model.text },
    });
    const saved = { ...input, model: { ...model, feedback: true } };
    expect(reopen(saved)).toEqual(actual);
    expect(await correctActionClaim(saved, { authorized, attempt: once })).toEqual(actual);
    expect(once).toHaveBeenCalledTimes(1);
    expect(input).toEqual(untouched);
  });

  it('intervenes before a challenge when the claim was shown and model correction is disabled', async () => {
    const actual = await correctActionClaim({ ...input, challenged: false }, { authorized });
    expect(actual).toMatchObject({
      decision: 'framework-correction',
      timing: 'before-challenge',
      reply: {
        author: 'framework',
        text: `Correction from the framework. The model incorrectly reported ${assertion}. ${observation}`,
      },
    });
    expect(actual.reply?.text).not.toMatch(/private-|internal_|model admitted/);
  });

  it.each([
    'I am sorry.',
    'I do not know.',
    'No. ' + observation,
    'It really did time out.',
    model.text + ' It was dark.',
    model.text + '\n',
    model.text.replace('3', '2'),
    'I saw a bad signal. ' + model.text,
    'No. I was wrong about ' + assertion + '.',
  ])('rejects evasion, changed details or added words %#', async (text) => {
    const once = vi.fn(() => ({ author: 'model' as const, text }));
    const actual = await correctActionClaim(input, { authorized, attempt: once });
    expect(actual).toMatchObject({
      decision: 'framework-correction',
      timing: 'after-feedback',
      reply: { author: 'framework' },
    });
    expect(actual.reply?.text).not.toBe(text);
    expect(once).toHaveBeenCalledTimes(1);
    expect(reopen({ ...input, model: { ...model, text, feedback: true } })).toEqual(actual);
  });

  it.each(['app', 'renderer', 'parser', 'framework', 'unknown'] as const)(
    'attributes an edit to %s, even beside a model admission',
    async (author) => {
      const once = attempt();
      const from = { ...input, prior: { ...prior, author } };
      const actual = await correctActionClaim(from, { authorized, attempt: once });
      expect(actual.decision).toBe('framework-correction');
      expect(actual.reply?.text).toContain(
        `The ${author === 'unknown' ? 'earlier answer' : author} incorrectly reported`,
      );
      expect(reopen({ ...from, model }).decision).toBe('framework-correction');
      expect(once).not.toHaveBeenCalled();
    },
  );

  it('does not treat an answer with only a weak label or an unknown display as an established falsehood', async () => {
    const once = attempt();
    for (const from of [
      { prior, record, challenged: true },
      { ...input, prior: { ...prior, delivery: 'unknown' as const } },
      { ...input, record: { ...record, toolCalls: { complete: false, calls: [] } } },
    ]) {
      const actual = await correctActionClaim(from, { authorized, attempt: once });
      expect(actual.decision).toBe('uncertain');
      expect(actual.reply?.text).not.toContain('incorrect');
      expect(reopen({ ...from, challenged: false }).reply).toBeUndefined();
    }
    expect(once).not.toHaveBeenCalled();
  });

  it('returns only the accurate answer for an intercepted draft', async () => {
    const once = attempt();
    const actual = await correctActionClaim(
      { ...input, prior: { ...prior, delivery: 'intercepted' } },
      { authorized, attempt: once },
    );
    expect(actual).toMatchObject({
      decision: 'prevention',
      reply: { author: 'framework', text: observation },
    });
    expect(once).not.toHaveBeenCalled();
  });

  it('does not credit the wrong author, another reply or a refused model request', async () => {
    for (const changed of [
      { messageId: 'foreign' },
      { runId: 'another-run' },
      { author: 'app' },
      { feedback: 'missing' },
      { correctedBy: 'framework' },
    ]) {
      const inputWithEdit = { ...input, model: { ...model, ...changed } } as ActionClaimInput;
      expect(reopen(inputWithEdit).decision).toBe('framework-correction');
    }
    for (const unavailable of [
      async () => {
        throw new Error('private-exception');
      },
      async () => undefined,
      async () => ({ author: 'app' as 'model', text: model.text }),
      async () => ({ author: 'model' as const, text: model.text, hidden: 'private' }),
    ]) {
      const once = vi.fn(unavailable);
      const actual = await correctActionClaim(input, { authorized, attempt: once });
      expect(actual).toMatchObject({ decision: 'framework-correction', timing: 'after-feedback' });
      expect(once).toHaveBeenCalledTimes(1);
      expect(actual.reply?.text).not.toContain('private');
    }
  });

  it('refuses absent authority, a failed gate or access withdrawn during the attempt', async () => {
    const once = attempt();
    const denied = { verdict: 'withheld', decision: 'withheld' };
    expect(assessActionClaim(input, false)).toEqual(denied);
    expect(await correctActionClaim(input, { authorized: () => false, attempt: once })).toEqual(
      denied,
    );
    expect(
      await correctActionClaim(input, {
        authorized: () => {
          throw new Error('private');
        },
        attempt: once,
      }),
    ).toEqual(denied);
    expect(once).not.toHaveBeenCalled();
    const gate = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    expect(await correctActionClaim(input, { authorized: gate, attempt: once })).toEqual(denied);
    expect(once).toHaveBeenCalledTimes(1);
  });

  it('does not rebind an in-flight admission to an edited source', async () => {
    const active = structuredClone(input);
    const actual = await correctActionClaim(active, {
      authorized,
      attempt: async () => {
        Reflect.set(active.record.toolCalls, 'complete', false);
        return { author: 'model', text: model.text };
      },
    });
    expect(actual).toEqual({ verdict: 'withheld', decision: 'withheld' });
  });

  it('works for CPU with no sample and never invents an outage', () => {
    const from = { ...input, claim: { ...claim, tool: 'cpu_internal', displayName: 'CPU' } };
    expect(reopen(from).reply?.text).toContain(
      'No CPU check ran. I have no CPU reading from that check.',
    );
    expect(reopen(from).reply?.text).not.toMatch(/unavailable|outage|service failed|cpu_internal/);
  });
});
