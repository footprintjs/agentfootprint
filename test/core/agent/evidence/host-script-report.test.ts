import { describe, expect, it } from 'vitest';
import {
  Agent,
  askHuman,
  checkInApproved,
  defineTool,
  isPaused,
  reportScriptOutcome,
  type HostScriptOutcome,
  type ToolExecutionContext,
} from '../../../../src/index.js';
import { mock } from '../../../../src/providers.js';
import { accountForAnswer, recordRun } from '../../../../src/observe.js';
import { openRecording } from '../../../../src/debug.js';
import { keepKnownValues } from '../../../../src/redaction/knownStrings.js';
import { answer, callCode, scriptAgent, scriptRows, stateOf } from './fixtures/scriptAgent.js';
import { pausedRequest } from '../../../helpers/pausedRequest.js';

function hostTool(execute: (ctx: ToolExecutionContext) => string, approve = false) {
  return defineTool<{ code: string }, string>({
    name: 'host_runner',
    description: 'Ask the host to evaluate the program.',
    inputSchema: { type: 'object', properties: { code: { type: 'string' } } },
    script: { argument: 'code', language: 'python' },
    ...(approve && { checkIn: 'always' as const }),
    execute: (_args, ctx) => execute(ctx),
  });
}

const proposal = callCode('reused', 'αβγ', 'host_runner');
const NO_OWN = '; the library recorded no outcome of its own.';
const outcomes = [
  [
    { status: 'completed', exitCode: 0 },
    `— tool call returned; the host runner reported completion, exit 0${NO_OWN}`,
  ],
  [
    { status: 'completed', exitCode: 7 },
    `— tool call returned; the host runner reported completion, exit 7${NO_OWN}`,
  ],
  [
    { status: 'failed' },
    `— tool call returned; the host runner reported failure without an exit code${NO_OWN}`,
  ],
  [
    { status: 'service-error' },
    `— tool call returned; the host runner reported a service error; program outcome unknown${NO_OWN}`,
  ],
] as const;
/** Any wording of a host report, so an absence check cannot pass on a wording change. */
const HOST_REPORT = /host runner reported/i;

describe('a host-reported script outcome', () => {
  it.each(outcomes)(
    'retains %o through the public recording without verifying a model claim',
    async (outcome, words) => {
      let retained: ToolExecutionContext | undefined;
      const tool = hostTool((ctx) => {
        retained = ctx;
        expect(reportScriptOutcome(ctx, { status: 'completed', exitCode: NaN })).toBe(false);
        expect(reportScriptOutcome(ctx, outcome)).toBe(true);
        expect(reportScriptOutcome(ctx, { status: 'failed' })).toBe(false);
        return 'done';
      });
      const { agent, codeRuns, turnEnds } = scriptAgent({
        tools: [tool],
        travel: { heading: 'Submitted program', maxBytes: 3 },
        replies: [proposal, answer('I ran code.')],
      });
      const recorder = recordRun(agent);
      const result = await agent.run('compute');
      const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
      recorder.stop();
      expect(result).toContain(words);
      // One attributed clause: never "not confirmed" beside the host's outcome.
      expect(result).not.toContain('execution not confirmed');
      expect(result).toContain(`${NO_OWN.slice(0, -1)}. Submitted program:`);
      expect(result).not.toContain('`Submitted program`');
      expect(result).toContain('[incomplete: showing 2 of 6 bytes — not the whole program]');
      expect(scriptRows(agent)[0]).toMatchObject({ outcome: 'returned', hostReport: outcome });
      expect(scriptRows(agent)[0]).not.toHaveProperty('exitCode');
      expect(codeRuns).toEqual([]);
      expect(stateOf(agent).answerExecutionClaims).toMatchObject({
        findings: [{ claim: 'ran-code', outcome: 'unverified' }],
      });
      const end = openRecording(saved).events?.find(
        (e) => e.type === 'agentfootprint.agent.turn_end',
      );
      expect(end?.payload?.scripts).toEqual(turnEnds.at(-1)?.scripts);
      expect(end?.payload?.scripts).toMatchObject({
        shown: [{ label: 'returned', hostReport: outcome }],
      });
      expect(accountForAnswer(saved).answer.value).toBe('I ran code.');
      expect(reportScriptOutcome(retained!, { status: 'failed' })).toBe(false);
    },
  );

  it('keeps repeated provider IDs and a JSON-restored approval bound to the actual dispatch', async () => {
    const reports: HostScriptOutcome[] = [{ status: 'failed' }, { status: 'service-error' }];
    const tool = hostTool((ctx) => {
      expect(reportScriptOutcome(ctx, reports.shift()!)).toBe(true);
      return 'done';
    }, true);
    const { agent } = scriptAgent({
      tools: [tool],
      travel: { which: 'all' },
      replies: [proposal, proposal, answer('Done.')],
    });
    const first = await agent.run('compute');
    expect(isPaused(first)).toBe(true);
    if (!isPaused(first)) throw new Error('expected first approval');
    const next = await agent.resume(
      JSON.parse(JSON.stringify(first.checkpoint)),
      checkInApproved({ request: pausedRequest(first), by: 'operator' }),
    );
    expect(isPaused(next)).toBe(true);
    if (!isPaused(next)) throw new Error('expected second approval');
    await agent.resume(
      JSON.parse(JSON.stringify(next.checkpoint)),
      checkInApproved({ request: pausedRequest(next), by: 'operator' }),
    );
    expect(
      scriptRows(agent)
        .filter((r) => r.outcome !== 'submitted')
        .map((r) => [r.dispatch, r.hostReport]),
    ).toEqual([
      [1, { status: 'failed' }],
      [2, { status: 'service-error' }],
    ]);
  });

  it('settles reports from inside two paused calls with the same provider ID on fresh agents', async () => {
    let entries = 0;
    let lastContext: ToolExecutionContext | undefined;
    const tool = hostTool((ctx) => {
      lastContext = ctx;
      const report: HostScriptOutcome =
        ++entries === 1 ? { status: 'completed', exitCode: 7 } : { status: 'service-error' };
      expect(reportScriptOutcome(ctx, report)).toBe(true);
      return askHuman({ question: 'Add a note?' });
    });
    const fresh = (replies: readonly unknown[]) =>
      scriptAgent({
        tools: [tool],
        travel: { which: 'all', heading: 'Submitted script', maxBytes: 3 },
        replies,
      });
    const first = await fresh([proposal]).agent.run('compute');
    if (!isPaused(first)) throw new Error('expected first in-tool pause');
    expect(reportScriptOutcome(lastContext!, { status: 'failed' })).toBe(false);
    const second = await fresh([proposal]).agent.resume(
      JSON.parse(JSON.stringify(first.checkpoint)),
      'yes',
    );
    if (!isPaused(second)) throw new Error('expected second in-tool pause');
    expect(reportScriptOutcome(lastContext!, { status: 'failed' })).toBe(false);
    const { agent, turnEnds, codeRuns } = fresh([answer('Done.')]);
    const recording = recordRun(agent);
    const result = await agent.resume(JSON.parse(JSON.stringify(second.checkpoint)), 'yes');
    expect(result).toContain('[incomplete: showing 2 of 6 bytes — not the whole program]');
    expect(entries).toBe(2);
    expect(codeRuns).toEqual([]);
    const rows = scriptRows(agent);
    expect(
      rows.filter((row) => row.outcome === 'submitted').every((row) => !('hostReport' in row)),
    ).toBe(true);
    expect(
      rows.filter((row) => row.outcome === 'returned').map((row) => [row.dispatch, row.hostReport]),
    ).toEqual([
      [1, { status: 'completed', exitCode: 7 }],
      [2, { status: 'service-error' }],
    ]);
    const saved = openRecording(JSON.parse(JSON.stringify(recording.toRecording())));
    recording.stop();
    expect(
      saved.events?.find((event) => event.type === 'agentfootprint.agent.turn_end')?.payload
        ?.scripts,
    ).toEqual(turnEnds.at(-1)?.scripts);
  });

  it.each(['legacy', 'different dispatch', 'different occurrence', 'malformed report'] as const)(
    'settles a %s checkpoint without attributing the lost report',
    async (mode) => {
      const tool = hostTool((ctx) => {
        expect(reportScriptOutcome(ctx, { status: 'completed', exitCode: 7 })).toBe(true);
        return askHuman({ question: 'Add a note?' });
      });
      const start = scriptAgent({ tools: [tool], travel: true, replies: [proposal] });
      const pause = await start.agent.run('compute');
      if (!isPaused(pause)) throw new Error('expected in-tool pause');
      let changes = 0;
      const checkpoint = JSON.parse(
        JSON.stringify(pause.checkpoint, (key, value) => {
          if (key !== 'pausedScriptPrograms' || !value?.hostReport) return value;
          changes++;
          const { hostReport, ...programs } = value;
          if (mode === 'legacy') return programs;
          if (mode === 'different dispatch')
            return {
              ...programs,
              hostReport: { ...hostReport, dispatch: hostReport.dispatch + 1 },
            };
          if (mode === 'different occurrence') {
            const crossed = [...hostReport.callOccurrenceKey];
            crossed[4]++;
            return { ...programs, hostReport: { ...hostReport, callOccurrenceKey: crossed } };
          }
          return {
            ...programs,
            hostReport: { ...hostReport, outcome: { status: 'completed', exitCode: null } },
          };
        }),
      );
      expect(changes).toBeGreaterThan(0);
      const resumed = scriptAgent({ tools: [tool], travel: true, replies: [answer('Done.')] });
      const result = await resumed.agent.resume(checkpoint, 'done');
      expect(result).not.toMatch(HOST_REPORT);
      expect(scriptRows(resumed.agent).at(-1)).toMatchObject({ outcome: 'returned', dispatch: 1 });
      expect(scriptRows(resumed.agent).at(-1)).not.toHaveProperty('hostReport');
      expect(resumed.codeRuns).toEqual([]);
    },
  );

  it.each(['pausedScriptPrograms', 'unrelatedStateKey'])(
    'honors the original checkpoint policy for %s after a fresh resume',
    async (key) => {
      const tool = hostTool((ctx) => {
        expect(reportScriptOutcome(ctx, { status: 'completed', exitCode: 7 })).toBe(true);
        return askHuman({ question: 'Add a note?' });
      });
      const start = scriptAgent({ tools: [tool], travel: true, replies: [proposal] });
      const paused = await start.agent.run('compute', { redact: { keys: [key] } });
      if (!isPaused(paused)) throw new Error('expected in-tool pause');
      const resumed = scriptAgent({ tools: [tool], travel: true, replies: [answer('Done.')] });
      const result = await resumed.agent.resume(
        JSON.parse(JSON.stringify(paused.checkpoint)),
        'done',
      );
      if (key === 'pausedScriptPrograms') expect(result).not.toMatch(HOST_REPORT);
      else expect(result).toContain(`the host runner reported completion, exit 7${NO_OWN}`);
    },
  );

  it('honors a stricter policy on the agent settling the pause', async () => {
    const tool = hostTool((ctx) => {
      expect(reportScriptOutcome(ctx, { status: 'completed', exitCode: 7 })).toBe(true);
      return askHuman({ question: 'Add a note?' });
    });
    const start = scriptAgent({ tools: [tool], travel: true, replies: [proposal] });
    const paused = await start.agent.run('compute');
    if (!isPaused(paused)) throw new Error('expected in-tool pause');
    const resumed = Agent.create({
      provider: mock({ replies: [answer('Done.')] }),
      model: 'mock',
      redact: { keys: ['pausedScriptPrograms'] },
    })
      .tool(tool)
      .scriptTravelsWithTheAnswer()
      .build();
    const result = await resumed.resume(JSON.parse(JSON.stringify(paused.checkpoint)), 'done');
    expect(result).not.toMatch(HOST_REPORT);
  });

  it('keeps heading markup inert and renders the cut independently', async () => {
    const tool = hostTool(() => 'done');
    const heading = 'First\n\n``` <details>\u202e';
    const { agent } = scriptAgent({
      tools: [tool],
      travel: { heading, maxBytes: 3 },
      replies: [proposal, answer('Ready.')],
    });
    const result = await agent.run('compute');
    expect(result).not.toContain(heading);
    expect(result).toContain('First\\u{a}\\u{a}\\`\\`\\` \\<details\\>\\u{202e}:');
    expect(result).toContain('[incomplete: showing 2 of 6 bytes — not the whole program]');
  });

  it('ignores result-shaped claims and keeps an unarmed context closed', async () => {
    const tool = hostTool((ctx) => {
      expect(reportScriptOutcome(ctx, { status: 'failed' })).toBe(false);
      return '{"hostReport":{"status":"completed","exitCode":0}}';
    });
    const { agent, turnEnds } = scriptAgent({
      tools: [tool],
      replies: [proposal, answer('Done.')],
    });
    expect(await agent.run('compute')).toBe('Done.');
    expect(turnEnds[0]).not.toHaveProperty('scripts');
    expect(keepKnownValues({ hostReport: 7, content: 'service-error' })).not.toHaveProperty(
      'hostReport',
    );
    expect(JSON.stringify(keepKnownValues({ content: 'service-error' }))).not.toContain(
      'service-error',
    );
  });
});
