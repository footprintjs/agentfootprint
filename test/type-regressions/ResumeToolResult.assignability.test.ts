import { expect, it } from 'vitest';
import { resumeToolResult } from '../../src/index.js';
import type { ToolResultStatus } from '../../src/doors/skill-graph.js';

it('accepts the shared status vocabulary and no proposed effects', () => {
  const answer = (status: ToolResultStatus) =>
    resumeToolResult({ content: 'View changed.', status, effects: [] });
  expect(answer('failure').status).toBe('failure');
  expect(() =>
    // @ts-expect-error A new status spelling cannot extend the tool contract.
    resumeToolResult({ content: 'View changed.', status: 'error' }),
  ).toThrow(TypeError);
  const effects = [{ kind: 'propose-transition' }] as const;
  expect(() =>
    // @ts-expect-error A page reply cannot propose a transition.
    resumeToolResult({ content: 'Done.', status: 'success', effects }),
  ).toThrow(TypeError);
});
