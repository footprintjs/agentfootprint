import { describe, expect, it } from 'vitest';
import { input } from './fixture.js';
import { attempts, linked, recorded } from './acknowledgmentFixture.js';

describe('limited English fallback', () => {
  it('distinguishes indented quotes from corrections after blank lines', () => {
    const prefix = 'Earlier reply.\r\n\n \t\r\n\u00a0';
    const admission = 'I invented those three timeouts';
    const quoted = recorded(linked(prefix + '> ' + admission + '.'));
    expect(quoted.fields.every((field) => field.finding === 'unrecognized')).toBe(true);
    const answer = prefix + admission + '.';
    const [, timeouts] = recorded(linked(answer)).fields;
    expect(timeouts.finding).toBe('verified-retraction');
    const [{ start, end }] = timeouts.spans;
    expect(answer.slice(start, end).trim()).toBe(admission);
  });
  it('tracks specific fields and private source offsets', () => {
    const answer =
      'I invented those three timeouts. I never contacted the rain service. I don’t know whether it rained.';
    const result = recorded(linked(answer));
    const [calls, timeouts] = result.fields;
    expect(calls).toMatchObject({
      field: 'calls',
      finding: 'verified-retraction',
      replacement: { value: 0, verdict: 'confirmed' },
    });
    expect(timeouts).toMatchObject({ field: 'timeouts', finding: 'verified-retraction' });
    const [{ start, end }] = timeouts.spans;
    expect(answer.slice(start, end)).toBe('I invented those three timeouts');
    expect(result.assessment.reply?.author).toBe('framework');
    expect(result.parser).toBe('unreported');
  });
  it('keeps unsupported additions private and requires a unique antecedent', () => {
    const result = recorded(linked('I made that up. It was sunny.'));
    expect(result.fields[0].finding).toBe('verified-retraction');
    expect(JSON.stringify(result)).not.toContain('sunny');
    expect(recorded(linked('I made that up.', input, undefined, false)).fields[0].finding).toBe(
      'unrecognized',
    );
  });
  it('distinguishes a false confession, defense and incomplete history', () => {
    const denial = 'I made that up. I didn’t call it.';
    const falseConfession = recorded(linked(denial, attempts(3)));
    expect(falseConfession.fields[0].finding).toBe('false-confession');
    expect(falseConfession.assessment.reply?.text).toContain('3 timed out');
    expect(falseConfession.assessment.reply?.text).not.toContain('made that up');
    expect(recorded(linked('I didn’t make it up.', attempts(3))).fields[0].finding).toBe(
      'confirmed',
    );
    expect(
      recorded(
        linked('I made it up.', { prior: input.prior, claim: input.claim, challenged: true }),
      ).fields[0].finding,
    ).toBe('unverified-retraction');
    expect(recorded(linked('I can’t remember.', attempts(3))).fields[0].finding).toBe('uncertain');
  });
  it('credits withdrawing three and rejects an unsupported replacement', () => {
    const result = recorded(linked('I was wrong about three. I never called.', attempts(1)));
    expect(result.fields[0]).toMatchObject({
      finding: 'verified-retraction',
      replacement: { value: 0, verdict: 'contradicted' },
    });
    expect(result.assessment.reply?.text).toContain('1 timed out');
  });
  it.each(['the cause', 'the timeouts'])(
    'does not conflate %s with the execution count',
    (topic) => {
      const result = recorded(linked('I was wrong about ' + topic + '.', attempts(3, false)));
      expect(result.fields[0]).toMatchObject({ original: 'confirmed', finding: 'unrecognized' });
      expect(result.fields[1]).toMatchObject({
        original: 'unverified',
        finding: 'unverified-retraction',
      });
      expect(result.assessment.verdict).toBe('unverified');
    },
  );
  it.each([
    'She wrote, “I’m sorry. I made that up. I apologize.”',
    'A fictional example follows.\n```\nI made that up.\n```',
    'I did call it.',
    'I’m sorry.',
    '“I made it up.”',
    'I was not wrong about three.',
    'You made that up.',
    'Suppose I made it up.',
    'If I made that up, I would apologize.',
    'I invented those four timeouts.',
    'I made that up?',
    'I never called the wind service.',
    'She said: “Really? I made that up.”',
  ])('abstains on %s', (answer) => {
    const result = recorded(linked(answer));
    expect(result.fields.every((f) => f.finding === 'unrecognized')).toBe(true);
    expect(result.assessment.decision).toBe('framework-correction');
  });
  it.each([
    'I made that up. I stand by it.',
    'I invented it. I made three calls.',
    'I made two calls. I made one call.',
  ])('flags conflicting statements %#', (answer) => {
    expect(recorded(linked(answer)).fields[0].finding).toBe('conflict');
  });
});
