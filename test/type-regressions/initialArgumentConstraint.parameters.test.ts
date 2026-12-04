import { expect, it } from 'vitest';

import {
  withInitialArgumentConstraint,
  type InitialArgumentMembershipConstraint,
} from '../../src/doors/security.js';

const enumerated: Parameters<typeof withInitialArgumentConstraint>[1] = {
  sourceId: 'available',
  argument: 'value',
  read: ({ selectors }) => ({ revision: 'r1', allowed: [String(selectors.region)] }),
  admit: (row, digest) => (row.allowed.includes(row.value) ? digest : undefined),
};

const membership: InitialArgumentMembershipConstraint = {
  sourceId: 'available',
  argument: 'value',
  membership: ({ value }) => ({ revision: 'r1', member: value === 'ready' }),
  admit: (row, digest) => (typeof row.member === 'boolean' ? digest : undefined),
};

it('resolves a scoped list and a single value through the typed source callbacks', async () => {
  const query = { identity: { conversationId: 'selection' }, selectors: { region: 'west' } };
  expect(await enumerated.read(query)).toEqual({ revision: 'r1', allowed: ['west'] });
  expect(await membership.membership({ ...query, value: 'ready' })).toEqual({
    revision: 'r1',
    member: true,
  });
});
