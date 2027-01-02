import type { RedactionPolicy } from 'footprintjs';
import { describe, expect, it, vi } from 'vitest';
import { routeVerification } from '../../src/answer-validation/verification/index.js';
import { inMemoryArtifacts } from '../../src/artifacts/inMemoryArtifacts.js';
import { conversationRedaction } from '../../src/doors/security.js';
import { Agent } from '../../src/index.js';
import { mock } from '../../src/llm-providers.js';
import { recordRun } from '../../src/observe.js';
import { evidence, kind, route, row, scope, setup } from './verification/host.js';

const verifier = 'internal-comparator@4';
const reason = 'private-match-code';
const memo = 'private-answer-837';
const detail = 'private-witness-184';
const occurrence = 'private-read-328';
const pointer = { version: 1, slot: 1, checkIndex: 0 };

async function capture(extra?: RedactionPolicy, withdraw = false) {
  const store = inMemoryArtifacts();
  const { meta } = await store.put(scope, {
    kind,
    mediaType: 'application/json',
    digest: 'sha-256',
    data: { count: 8, detail },
  });
  let active = true;
  const compare = vi.fn(() => ({ disposition: 'checked-pass' as const, reason }));
  const config = routeVerification(
    setup({
      routes: [{ ...route, verifier }],
      verifiers: [{ key: verifier, shows: 'support', reasons: [reason], compare }],
      allowed: () => active,
      async read(_obligation, context) {
        const resolved = await context.artifacts.resolve(meta.ref, { kind });
        if (resolved.ok) return { ...evidence, occurrence, data: resolved.record.data };
        return undefined;
      },
      admit() {
        if (withdraw) queueMicrotask(() => (active = false));
        return true;
      },
    }),
  );
  const reply = JSON.stringify({ data: { '~a/b': 8 }, memo });
  const agent = Agent.create({
    model: 'mock',
    provider: mock({ reply, chunkDelayMs: 0 }),
    artifacts: { store },
    redact: conversationRedaction(extra),
  })
    .outputSchema({ parse: (value: unknown) => value })
    .answerValidation(config)
    .build();
  const rec = recordRun(agent, { boundaryDetail: 'lean', contextShapes: false });
  try {
    await agent.run({ message: 'Check the count.', identity: scope });
    expect(compare).toHaveBeenCalledTimes(1);
    const wire = JSON.stringify(rec.toRecording());
    const { snapshot, structure } = JSON.parse(wire);
    const history = snapshot.subflowResults.final.treeContext.history;
    const stages = history.filter(
      (c: { stageId: string }) => c.stageId === 'final/stand-verifier-1',
    );
    expect(stages).toHaveLength(1);
    for (const secret of [memo, detail, occurrence]) expect(wire).not.toContain(secret);
    for (const field of [verifier, reason, row.path, meta.ref, 'checked-pass', 'access-denied'])
      expect(JSON.stringify([structure, stages])).not.toContain(field);
    expect(snapshot.sharedState).not.toHaveProperty('standVerifierDecision');
    return {
      wire,
      ref: meta.ref,
      report: snapshot.sharedState.answerValidation,
      write: stages[0].overwrite,
    };
  } finally {
    rec.stop();
    await agent.shutdown();
  }
}

describe('STAND decisions do not duplicate private verifier data', () => {
  it('keeps the authorized comparison only in the original report', async () => {
    const { report, ref, write } = await capture();
    expect(report.resolvedRefs).toEqual([ref]);
    expect(report.checks).toEqual([
      {
        id: row.id + ':' + verifier,
        reason,
        path: row.path,
        disposition: 'checked-pass',
        comparison: { basis: 'verifier', shows: 'support' },
      },
    ]);
    expect(write).toEqual({ standVerifierDecision: pointer });
  });

  it('points to the final refusal after a successful comparison loses access', async () => {
    const { report, ref, wire, write } = await capture(undefined, true);
    expect(report).toMatchObject({ status: 'unverified', checked: 0, resolvedRefs: [] });
    expect(write).toEqual({ standVerifierDecision: pointer });
    expect(report.checks[write.standVerifierDecision.checkIndex]).toMatchObject({
      disposition: 'unreachable',
      reason: 'access-denied',
    });
    expect(wire).not.toContain(reason);
    expect(wire).not.toContain(ref);
  });

  it.each([
    { keys: ['answerValidation'] },
    { fields: { answerValidation: ['checks'] } },
    { fields: { answerValidation: ['checks.0.id', 'checks.0.reason', 'checks.0.path'] } },
  ])('does not republish fields hidden by %j', async (mask) => {
    const { wire, write } = await capture(mask);
    for (const field of [verifier, reason, row.path]) expect(wire).not.toContain(field);
    expect(write).toEqual({ standVerifierDecision: pointer });
  });

  it('allows the host to mask the decision separately', async () => {
    const { report, write } = await capture({ keys: ['standVerifierDecision'] });
    expect(report.checks[0].id).toBe(row.id + ':' + verifier);
    expect(write).toEqual({ standVerifierDecision: 'REDACTED' });
  });
});
