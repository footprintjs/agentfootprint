import { describe, expect, it } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  type AnswerVerificationSetup,
  type AnswerValidationOptions,
} from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { recordRun } from '../../../src/observe.js';
import { answer, setup } from './host.js';

const policy: AnswerVerificationSetup = setup({ read: () => undefined });
const base: AnswerValidationOptions = {
  id: 'host',
  version: '1',
  validate: () => ({ checks: [{ id: 'header', disposition: 'checked-pass' }] }),
};

const builder = () =>
  Agent.create({ model: 'offline', provider: mock({ respond: () => answer }) }).outputSchema({
    parse: (value) => value,
  });

describe('answerVerification builder', () => {
  it('rejects unsupported modes, malformed bases and dynamic revisions at enrollment', () => {
    let reads = 0;
    const mode = { ...policy, mode: 'enforce' };
    expect(() => builder().answerVerification(mode)).toThrow('Unknown property');
    expect(() =>
      builder().answerVerification({ ...policy, base: null } as unknown as AnswerVerificationSetup),
    ).toThrow();
    expect(() =>
      builder().answerVerification({
        ...policy,
        get revision() {
          return ++reads === 1 ? 'view1' : 'view2';
        },
      }),
    ).toThrow('enumerable data');
    expect(reads).toBe(0);
  });
  it('observes by default and records the unverified field as a real stage', async () => {
    const agent = builder().answerVerification(policy).build();
    const recorder = recordRun(agent);
    try {
      await agent.run('Check the count.');
      const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
      expect(saved.snapshot.sharedState.answerValidation.checks[0].disposition).toBe('unreachable');
      expect(JSON.stringify(saved.structure)).toContain('"id":"stand-verifier-1"');
    } finally {
      recorder.stop();
      await agent.shutdown();
    }
  });
  it('keeps base enforcement when a routed witness is missing', async () => {
    const agent = builder()
      .answerVerification({ ...policy, base })
      .build();
    try {
      await expect(agent.run('Check the count.')).rejects.toBeInstanceOf(AnswerValidationError);
    } finally {
      await agent.shutdown();
    }
  });
  it('refuses replacement in both directions before consulting the second setup', () => {
    expect(() => builder().answerVerification(policy).answerValidation(base)).toThrow(
      'already configured',
    );
    expect(() => builder().answerValidation(base).answerVerification(policy)).toThrow(
      'already configured',
    );
    expect(() => builder().answerVerification(policy).answerVerification(policy)).toThrow(
      'already configured',
    );
  });
});
