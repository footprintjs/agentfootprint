import { describe, expect, it, vi } from 'vitest';
import { Agent } from '../../../src/index.js';
import { mock } from '../../../src/llm-providers.js';
import { recordRun, assessAnswer } from '../../../src/observe.js';
import { routeVerification } from '../../../src/answer-validation/verification/index.js';
import type { AnswerValidationOptions } from '../../../src/answer-validation/types.js';
import { plugin, row, setup, pass } from './host.js';

const base: AnswerValidationOptions = {
  id: 'quality',
  version: '1',
  mode: 'observe',
  validate: () => ({ checks: [{ id: 'header', disposition: 'checked-pass' }] }),
};
const body = '{"a":8,"b":7}';

async function record(
  config: AnswerValidationOptions,
  reactMode: 'classic' | 'dynamic' | 'dynamic-grouped' = 'dynamic',
  content = body,
) {
  const provider = mock({ respond: () => content });
  const agent = Agent.create({ model: 'offline', provider, reactMode })
    .outputSchema({ parse: (value) => value })
    .answerValidation(config)
    .build();
  const recording = recordRun(agent);
  try {
    await agent.run('Compare both values.');
    const saved = JSON.parse(JSON.stringify(recording.toRecording()));
    expect(assessAnswer(saved)).toEqual(await agent.assessment());
    expect(saved.snapshot.sharedState).not.toHaveProperty('standVerifierDecision');
    expect(recording.droppedEvents).toBe(0);
    return saved;
  } finally {
    recording.stop();
    await agent.shutdown();
  }
}

describe('Final verifier decision commits', () => {
  it.each(['classic', 'dynamic', 'dynamic-grouped'] as const)(
    'addresses the admitted rows once, after a base check, in %s',
    async (mode) => {
      const compare = vi.fn<typeof plugin.compare>(({ value }) =>
        value === 8 ? pass : { disposition: 'checked-fail', reason: 'mismatch' },
      );
      const config = routeVerification(
        setup({
          base,
          obligations: ['a', 'b'].map((id) => ({ ...row, id, path: '/' + id })),
          verifiers: [{ ...plugin, compare }],
        }),
      );
      const { snapshot, events, structure } = await record(config, mode);
      const [start, first, second, assess] = snapshot.subflowResults.final.treeContext.history;
      expect(start.stageId).toBe('final');
      expect(assess.stageId).toBe('final/assess-answer');
      const report = snapshot.sharedState.answerValidation;
      expect(report.status).toBe('failed');
      for (const [i, step] of [first, second].entries()) {
        const slot = i + 1;
        const id = 'final/stand-verifier-' + slot;
        expect(JSON.stringify(structure)).toContain('"id":"stand-verifier-' + slot + '"');
        expect(step.stageId).toBe(id);
        expect(step.runtimeStageId).toMatch(new RegExp('^' + id + '#[0-9]+$'));
        expect(step.idx).toBe(slot);
        expect(step.overwrite).toEqual({
          standVerifierDecision: { version: 1, slot, checkIndex: slot },
        });
        expect(report.checks[step.overwrite.standVerifierDecision.checkIndex].disposition).toBe(
          i === 0 ? 'checked-pass' : 'checked-fail',
        );
      }
      expect(
        events.filter((e: { type: string }) => e.type === 'agentfootprint.answer.assessed'),
      ).toHaveLength(1);
      expect(compare).toHaveBeenCalledTimes(2);
    },
  );
  it('keeps all 32 native slots distinct when they share one verifier', async () => {
    const obligations = Array.from({ length: 32 }, (_, i) => ({
      ...row,
      id: 'n' + i,
      path: '/n' + i,
    }));
    const compare = vi.fn(plugin.compare);
    const config = routeVerification(setup({ obligations, verifiers: [{ ...plugin, compare }] }));
    const content = JSON.stringify(Object.fromEntries(obligations.map(({ id }) => [id, 8])));
    const { snapshot } = await record(config, 'dynamic', content);
    const history = snapshot.subflowResults.final.treeContext.history;
    for (const i of obligations.keys()) {
      expect(history[i + 1].stageId).toBe('final/stand-verifier-' + (i + 1));
      expect(history[i + 1].overwrite.standVerifierDecision).toEqual({
        version: 1,
        slot: i + 1,
        checkIndex: i,
      });
    }
    expect(history[33].stageId).toBe('final/assess-answer');
    expect(compare).toHaveBeenCalledTimes(32);
  });

  it('records the difference between an unreachable check and an absent report row', async () => {
    const config = routeVerification(setup({ routes: [] }));
    const missing = await record(config);
    expect(
      missing.snapshot.subflowResults.final.treeContext.history[1].overwrite.standVerifierDecision
        .checkIndex,
    ).toBe(0);
    expect(missing.snapshot.sharedState.answerValidation.checks[0].reason).toBe('missing-route');
    const aborted = await record(
      routeVerification(
        setup({
          base: {
            ...base,
            validate() {
              throw Error('unavailable');
            },
          },
        }),
      ),
    );
    expect(
      aborted.snapshot.subflowResults.final.treeContext.history[1].overwrite.standVerifierDecision
        .checkIndex,
    ).toBeNull();
  });
  it('does not add any stages for a regular validator', async () => {
    const saved = await record(base);
    expect(saved.snapshot.subflowResults.final.treeContext.history[1].stageId).toBe(
      'final/assess-answer',
    );
    expect(JSON.stringify(saved)).not.toMatch(/stand-verifier-|standVerifierDecision/u);
  });
});
