import { expect, it } from 'vitest';
import { Agent, epochLocations, slidingWindow } from '../../src/index.js';
import { mock } from '../../src/providers.js';

it('refuses classic findings and names all three supported dynamic modes', () => {
  const builder = Agent.create({
    provider: mock({ reply: 'done' }),
    model: 'fixture',
    reactMode: 'classic',
  });
  expect(() => builder.findings().build()).toThrow(
    /reactMode 'classic' is not supported.*'dynamic'.*'dynamic-grouped'.*'dynamic-whole-pass'/,
  );
});

it.each([
  { mode: 'classic', mount: undefined },
  { mode: 'dynamic', mount: undefined },
  { mode: 'dynamic-grouped', mount: /^sf-llm-call#\d+$/ },
  { mode: 'dynamic-whole-pass', mount: /^sf-react-pass\/sf-llm-call#\d+$/ },
] as const)('locates the model and window stage in $mode', async ({ mode, mount }) => {
  const builder = Agent.create({
    provider: mock({ reply: 'done' }),
    model: 'fixture',
    reactMode: mode,
  }).window(slidingWindow({ keepRecentTurns: 1 }));
  if (mode !== 'classic') builder.findings();
  const agent = builder.build();
  try {
    await agent.run({ message: 'Read.' });
    const snapshot = agent.getLastSnapshot()!;
    const calls = epochLocations(snapshot);
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    if (mount) expect(call.subflowScope).toMatch(mount);
    else expect(call.subflowScope).toBeUndefined();
    expect(call.log === call.runLog).toBe(!mount);
    expect(call.log[call.callIdx]?.runtimeStageId).toBe(call.callRuntimeStageId);

    const whole = mode === 'dynamic-whole-pass';
    expect(call.runLog.some((row) => row.stageId === 'compact')).toBe(!whole);
    if (whole) {
      const pass = Object.entries(snapshot.subflowResults ?? {}).find(([key]) =>
        /^sf-react-pass#\d+$/.test(key),
      )?.[1] as { treeContext: { history: { stageId: string }[] } };
      expect(pass).toBeDefined();
      const stages = pass.treeContext.history.map((row) => row.stageId);
      const compact = stages.indexOf('sf-react-pass/compact');
      expect(compact).toBeGreaterThanOrEqual(0);
      expect(compact).toBeLessThan(stages.indexOf('sf-react-pass/sf-llm-call'));
    }
  } finally {
    await agent.shutdown();
  }
});
