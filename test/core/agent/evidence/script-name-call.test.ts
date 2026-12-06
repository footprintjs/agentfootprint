import { describe, expect, it } from 'vitest';
import { Agent, defineTool, reportScriptOutcome } from '../../../../src/index.js';
import { mock } from '../../../../src/providers.js';
import { accountForAnswer, recordRun } from '../../../../src/observe.js';
import { openRecording } from '../../../../src/debug.js';
import {
  recordedScripts,
  resolveScriptTravel,
  scriptsBlock,
} from '../../../../src/core/agent/scripts/attachment.js';
import { inertText } from '../../../../src/core/agent/scripts/inert.js';
import type { ScriptRow, ShownScript } from '../../../../src/core/agent/scripts/types.js';
import { answer, callCode, scriptAgent } from './fixtures/scriptAgent.js';

const hostTool = defineTool<{ code: string }, string>({
  name: 'host_runner',
  description: 'Ask the host to evaluate the program.',
  inputSchema: { type: 'object', properties: { code: { type: 'string' } } },
  script: { argument: 'code', language: 'python' },
  execute: (_args, ctx) => {
    reportScriptOutcome(ctx, { status: 'completed', exitCode: 0 });
    return 'done';
  },
});

const shown: ShownScript = {
  toolCallId: 'call_9',
  dispatch: 1,
  tool: 'host_runner',
  label: 'completed',
  exitCode: 0,
  bytes: 1,
  lines: 1,
  text: 'x',
};

describe('scriptTravelsWithTheAnswer({ nameCall: false })', () => {
  it('leaves the tool and the call id out, keeps the outcome, and the record rebuilds it', async () => {
    const { agent, turnEnds } = scriptAgent({
      tools: [hostTool],
      travel: { heading: 'Code used', nameCall: false },
      // An answer that claims no run, so no standing line opens the appended
      // section: only the block rebuilt from the record can split it off.
      replies: [callCode('call_9', 'print(1)', 'host_runner'), answer('The total is 1.')],
    });
    const recorder = recordRun(agent);
    const result = await agent.run('compute');
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    recorder.stop();
    expect(result.startsWith('The total is 1.\n\n---\n\nScript — ')).toBe(true);
    expect(result).toContain(
      'Script — tool call returned; the host runner reported completion, exit 0; the library recorded no outcome of its own. Code used:',
    );
    expect(result).not.toContain('host_runner');
    expect(result).not.toContain('call_9');
    expect(turnEnds.at(-1)?.scripts).toMatchObject({ nameCall: false, heading: 'Code used' });
    const end = openRecording(saved).events?.find(
      (e) => e.type === 'agentfootprint.agent.turn_end',
    );
    expect(end?.payload?.scripts).toMatchObject({ nameCall: false });
    // The account rebuilds the unnamed block from the record and keeps it out of the answer.
    const account = accountForAnswer(saved);
    expect(account.answer.value).toBe('The total is 1.');
  });

  it.each([
    ['an over-bound program (the omitted-only rebuild)', 'x'.repeat(40_000), 'The total is 1.'],
    [
      'an answer that leaves a fence open (the closed-fence rebuild)',
      'print(1)',
      'The total is 1.\n\n```',
    ],
  ])('rebuilds the unnamed block from the record for %s', async (_case, program, reply) => {
    const { agent } = scriptAgent({
      tools: [hostTool],
      travel: { nameCall: false },
      replies: [callCode('call_9', program, 'host_runner'), answer(reply)],
    });
    const recorder = recordRun(agent);
    const result = await agent.run('compute');
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    recorder.stop();
    expect(result).not.toContain('host_runner');
    expect(result).not.toContain('call_9');
    expect(accountForAnswer(saved).answer.value).toBe(reply);
  });

  it('names the call by default, byte for byte as before', async () => {
    const { agent, turnEnds } = scriptAgent({
      tools: [hostTool],
      travel: true,
      replies: [callCode('call_9', 'print(1)', 'host_runner'), answer('I ran code.')],
    });
    const result = await agent.run('compute');
    expect(result).toContain('Script submitted to `host_runner` on call `call_9` — ');
    expect(turnEnds.at(-1)?.scripts).not.toHaveProperty('nameCall');
  });

  it('drops the names from the withheld and over-bound lines too', () => {
    const row = { tool: 'host_runner', toolCallId: 'call_9', bytes: 99_999 } as ScriptRow;
    const overBound = scriptsBlock({ shown: [], omitted: 1, overSize: [row], nameCall: false });
    expect(overBound).toBe('One script of 99999 bytes is over the bound and is not shown.');
    expect(scriptsBlock({ shown: [], omitted: 1, overSize: [row] })).toContain('`call_9`');
    const withheld = scriptsBlock(
      { shown: [shown], omitted: 0, nameCall: false },
      { kind: 'unsettled' },
    );
    expect(withheld.startsWith('Script — completed, exit 0. The program is not shown here')).toBe(
      true,
    );
    expect(withheld).not.toContain('host_runner');
  });

  it('refuses a value that is not a boolean, and reads back only false', () => {
    expect(() => resolveScriptTravel({ nameCall: 'no' as unknown as boolean })).toThrow(
      /nameCall must be true .* or false .* got no/,
    );
    expect(() => resolveScriptTravel({ nameCall: null as unknown as boolean })).toThrow(/got null/);
    expect(resolveScriptTravel({ nameCall: true })).not.toHaveProperty('nameCall');
    expect(resolveScriptTravel({ nameCall: false })).toMatchObject({ nameCall: false });
    const record = { shown: [], omitted: 0 };
    expect(recordedScripts({ ...record, nameCall: false })).toMatchObject({
      nameCall: false,
      unread: 0,
    });
    expect(recordedScripts({ ...record, nameCall: true })?.unread).toBe(1);
    expect(recordedScripts({ ...record, nameCall: true })).not.toHaveProperty('nameCall');
  });

  it('names the given length when a heading is too long', () => {
    expect(() => resolveScriptTravel({ heading: 'x'.repeat(65) })).toThrow(
      'heading must be 1 to 64 non-blank characters — got 65.',
    );
    expect(() =>
      Agent.create({ provider: mock({ replies: [] }), model: 'mock' })
        .tool(hostTool)
        .scriptTravelsWithTheAnswer({ heading: 'x'.repeat(65) }),
    ).toThrow(/got 65/);
  });
});

describe('inertText — a host heading as plain text', () => {
  it('escapes every Markdown opener and every hidden character, and caps the length', () => {
    expect(inertText('Code used')).toBe('Code used');
    expect(inertText('*a* _b_ [c](d) `e` <f> &amp; #g \\h')).toBe(
      '\\*a\\* \\_b\\_ \\[c\\]\\(d\\) \\`e\\` \\<f\\> \\&amp\\; \\#g \\\\h',
    );
    expect(inertText('a\nb‮c')).toBe('a\\u{a}b\\u{202e}c');
    expect(inertText('x'.repeat(70))).toBe(`${'x'.repeat(64)}…`);
    expect(inertText('')).toBe('(empty)');
  });
});
