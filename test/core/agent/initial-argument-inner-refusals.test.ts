import { expect, it, vi } from 'vitest';
import { agentToolDispatch, type InnerCallFacts } from '../../../src/core/agent/toolDispatch.js';
import * as constraints from '../../../src/tools/initialArgumentConstraint.js';
import type { InnerOccurrenceOwner } from '../../../src/lib/callOccurrence.js';
import type { Tool, ToolExecutionContext } from '../../../src/tools/tools.js';
import { target } from './fixtures/innerCalls.js';

function enrollment() {
  const { tool, entered } = target('sample');
  const read = vi.fn(() => ({ revision: 'r1', allowed: ['current'] }));
  const admit = vi.fn((_row: unknown, digest: string) => digest);
  const guarded = constraints.withInitialArgumentConstraint(tool, {
    sourceId: 'fixture',
    argument: 'account',
    read,
    admit,
  });
  return { tool, guarded, entered, read, admit };
}

function inner(tool: Tool, nativeParent?: InnerOccurrenceOwner) {
  const rows: InnerCallFacts[] = [];
  const dispatch = agentToolDispatch({
    outerToolCallId: 'outer',
    ...(nativeParent !== undefined && { nativeParent }),
    lookup: () => tool,
    innerContext: () => ({} as ToolExecutionContext),
    record: (row) => rows.push(row),
  });
  return { dispatch, rows };
}

it('refuses at inner dispatch even when the enrolled execution would run', async () => {
  const { tool, guarded, entered, read, admit } = enrollment();
  const registration = constraints.initialArgumentConstraintOf(guarded);
  const dispatchLookup = vi
    .spyOn(constraints, 'initialArgumentConstraintOf')
    .mockReturnValue(registration);
  try {
    const { dispatch, rows } = inner(tool, {
      runId: 'fixture-run',
      callOccurrenceKey: [1, 2, 3, 4, 0],
    });
    await expect(dispatch.call('sample', { account: 'current' })).rejects.toThrow(
      constraints.ARGUMENT_ADMISSION_UNAVAILABLE,
    );
    expect(rows).toMatchObject([
      {
        entered: false,
        ended: 'refused',
        argumentAdmissionRefusal: 'inner-call',
        innerOccurrence: { runId: 'fixture-run', callOccurrenceKey: [1, 2, 3, 4, 0], ordinal: 1 },
      },
    ]);
    expect(entered).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(admit).not.toHaveBeenCalled();
  } finally {
    dispatchLookup.mockRestore();
  }
});

it('refuses in the enrolled wrapper when inner dispatch cannot see enrollment', async () => {
  const { guarded, entered, read, admit } = enrollment();
  const dispatchLookup = vi
    .spyOn(constraints, 'initialArgumentConstraintOf')
    .mockReturnValue(undefined);
  try {
    const { dispatch, rows } = inner(guarded);
    await expect(dispatch.call('sample', { account: 'current' })).rejects.toThrow(
      constraints.ARGUMENT_ADMISSION_UNAVAILABLE,
    );
    expect(rows.at(-1)).toMatchObject({ ended: 'threw' });
    expect(entered).toEqual([]);
    expect(read).not.toHaveBeenCalled();
    expect(admit).not.toHaveBeenCalled();
  } finally {
    dispatchLookup.mockRestore();
  }
});

it('refuses without claiming a typed occurrence when native ownership is unavailable', async () => {
  const { guarded, entered, read, admit } = enrollment();
  const { dispatch, rows } = inner(guarded);
  await expect(dispatch.call('sample', { account: 'current' })).rejects.toThrow(
    constraints.ARGUMENT_ADMISSION_UNAVAILABLE,
  );
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ entered: false, ended: 'refused', refusedBy: 'dispatch' });
  expect(rows[0]).not.toHaveProperty('argumentAdmissionRefusal');
  expect(rows[0]).not.toHaveProperty('innerOccurrence');
  expect(entered).toEqual([]);
  expect(read).not.toHaveBeenCalled();
  expect(admit).not.toHaveBeenCalled();
});
