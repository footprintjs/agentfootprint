import { expect, it } from 'vitest';
import { assessAnswer } from '../../../../src/time-travel/assessAnswer.js';
import {
  assessmentDataFrom,
  assessmentDataOf,
} from '../../../../src/core/agent/assessment/compose.js';

const original = {
  assessment: 'known',
  standing: 'known',
  reasons: [],
  checked: [{ layer: 4, check: 'answer-checks', ran: 1, of: 1 }],
};
function previous(data: unknown) {
  return {
    snapshot: {
      sharedState: {
        history: [],
        answerValidation: {
          schemaAccepted: true,
          candidateDigest: 'sha-256:' + 'b'.repeat(64),
          mode: 'enforce',
          status: 'passed',
          checked: 1,
          failed: 0,
          unreachable: 0,
          checks: [{ id: 'typed', path: '/reading', disposition: 'checked-pass' }],
        },
      },
    },
    events: [{ type: 'agentfootprint.agent.turn_end', payload: { answerAssessment: data } }],
  };
}
it('separates recorded pre-comparison standing from a fresh reading of the saved report', () => {
  const saved = previous(original);
  const value = assessAnswer(saved);
  expect(value).toMatchObject({
    ruleVersion: 2,
    standing: 'not-assessed',
    original: { ruleVersion: 1, standing: 'known', assessment: 'known' },
  });
  expect(assessmentDataOf(value)).toMatchObject({ ruleVersion: 2, standing: 'not-assessed' });
  expect(saved.events[0].payload.answerAssessment).toEqual(original);
});
it('never promotes a saved label into proof and does not assume an unknown version', () => {
  expect(assessmentDataFrom({ ...original, ruleVersion: 3 })).toBeUndefined();
  expect(assessAnswer(previous({ ...original, ruleVersion: 3 })).original).toBeUndefined();
  expect(assessAnswer(previous({ ...original, ruleVersion: 2 }))).toMatchObject({
    ruleVersion: 2,
    standing: 'not-assessed',
    original: { ruleVersion: 2, standing: 'known' },
  });
});
