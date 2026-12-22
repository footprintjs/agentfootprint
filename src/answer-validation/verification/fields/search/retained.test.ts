import { expect, it } from 'vitest';
import { sha256Hex } from '../../../../lib/sha256.js';
import { stableJson } from '../../../../lib/stableJson.js';
import { retainedSearch } from './report.js';

// Pre-release records could faithfully bind a correctly transcribed but
// self-contradictory coverage statement. A matching seal alone cannot fix it.
it.each(['the logs', 'restart requests', 'log: A', 'A', 'log: B'])(
  'rechecks a bound exclusion of %s',
  (what) => {
    const row = {
      toolName: 'audit',
      toolCallId: 'lookup',
      callOccurrenceKey: [1, 2, 3, 4, 0],
      kind: 'ledger',
      composed: 'local',
      checked: [
        { facet: 'source', what: 'the logs' },
        { facet: 'subject', what: 'restart requests' },
        { facet: 'population', what: 'log: A', value: 'A' },
      ],
      cannotCover: [{ what }],
      notChecked: [],
    };
    const hash = sha256Hex(stableJson(row)!);
    const candidateDigest = 'sha-256:' + sha256Hex('{"restarted":true}');
    const fields = [{ checkIndex: 0 }];
    const checks = [
      { id: 'restart', path: '/restarted', disposition: 'checked-pass', reason: 'matches-read' },
    ];
    const decisions = checks.map((c) => [c.id, c.path, c.disposition, c.reason]);
    const bindingDigest =
      hash + '.' + sha256Hex(stableJson([hash, 0, fields, decisions, candidateDigest])!);
    const report = {
      checks,
      candidateDigest,
      status: 'passed',
      failed: 0,
      unreachable: 0,
      searchCoverage: { fields, coverageIndex: 0, bindingDigest },
    };
    expect(retainedSearch(report, [row])?.supported === true).toBe(what === 'log: B');
  },
);
