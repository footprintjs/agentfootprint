import type {
  FinderSpec,
  FindingReceipt,
  FindingRequest,
} from '../../../../src/answer-validation/discovery/policy/index.js';
import { judgeTypedNegatives } from '../../../../src/integrity/negative-claim/judge.js';
import {
  CLOCK,
  incidentCall,
  rid,
  turnRecord,
} from '../../../integrity/negative-claim/fixtures.js';

export const now = Date.parse(CLOCK);
const details = {
  task: 'lookup',
  version: '1',
  metric: 'incidents',
  intent: 'existence',
  revision: 'r1',
  unit: 'records',
  predicate: 'open',
  scopes: ['east'],
} as const;
export const request: FindingRequest = {
  ...details,
  id: 'fact',
  subject: 'payments',
  origin: 'app',
  window: { start: now - 7200000, end: now },
  maxAgeMs: 1000,
};
export const finder: FinderSpec = {
  ...details,
  id: 'source-a',
  tool: 'list_incidents',
  priority: 10,
};
export const paired: FindingRequest = { ...request, scopes: ['east', 'west'] };
export const measure: FindingRequest = { ...request, intent: 'measurement' };
export const read: FindingReceipt = {
  requestId: request.id,
  scope: request.scopes[0],
  subject: request.subject,
  metric: request.metric,
  unit: request.unit,
  predicate: request.predicate,
  revision: request.revision,
  window: request.window,
  occurrence: rid('c1'),
  tool: finder.tool,
  authorized: true,
  identity: 'bound',
  outcome: 'returned',
  observedAt: now - 1000,
  examined: 96,
  matches: 96,
  usable: 96,
  complete: true,
  gaps: false,
  conflict: false,
};
export const empty = { ...read, matches: 0, usable: 0 };
export const west = { ...read, occurrence: rid('c2'), scope: 'west' };

// Obtain the actual typed row, including the library's canonical occurrence and disposition.
export function negative(id: string, ledgerComplete = true, complete = true) {
  const { row } = judgeTypedNegatives({
    field: 'negatives',
    negatives: [{ kind: 'none', restsOn: [rid(id)] }],
    record: turnRecord([incidentCall({ id, complete })], { ledgerComplete }),
  })[0];
  if (row.disposition === 'checked-pass') throw new Error('Unexpected negative disposition');
  return { ...row, disposition: row.disposition };
}
export const absent = { ...empty, negative: negative('c1') };
export const absentWest = {
  ...empty,
  occurrence: west.occurrence,
  scope: west.scope,
  negative: negative('c2'),
};
