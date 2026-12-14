/** A request attempt series belongs to the outer dispatch that supplied its port. */
import { expect, it } from 'vitest';
import { adoptScopeOutsideRun, outsideRunFor } from '../../src/redaction/runRedaction.js';
import { auditExport } from '../../src/adapters/observability/audit.js';
import type { ToolsRequestAttemptsPayload } from '../../src/events/payloads.js';
import {
  REQUEST_EVIDENCE,
  requestEvidenceFor,
  servedRequestEvidence,
  type RequestEvidence,
  type RequestEvidenceCall,
} from '../../src/tools/requestEvidence.js';

const type = 'agentfootprint.tools.request_attempts';
const call = { toolCallId: 'same', toolName: 'lookup', iteration: 1 };
const row = { outcome: 'answered', reason: 'answered', status: 200 } as const;
const evidence: RequestEvidence = { attempts: [{ ...row, attempt: 1 }], omitted: 0, end: row };

function portFor(identity: RequestEvidenceCall) {
  const emitted: unknown[] = [];
  const scope = { $emit: (_name: string, payload?: unknown) => emitted.push(payload) };
  adoptScopeOutsideRun(scope, outsideRunFor({ state: 'declared-none' }));
  const sink = requestEvidenceFor(scope, identity)[REQUEST_EVIDENCE];
  return { sink, emitted };
}

it('captures the dispatch key before filing and rejects an attempt to supply another one', () => {
  const key: [number, number, number, number, number] = [1, 2, 3, 4, 0];
  const { sink, emitted } = portFor({ ...call, callOccurrenceKey: key });
  key[4] = 1;
  expect(servedRequestEvidence({ ...evidence, callOccurrenceKey: key })).toBeUndefined();
  sink.file(evidence);
  expect(emitted).toStrictEqual([{ ...call, ...evidence, callOccurrenceKey: [1, 2, 3, 4, 0] }]);
});

it('omits missing or unreadable keys and preserves a historical event in the audit', () => {
  const historical: ToolsRequestAttemptsPayload = { ...call, ...evidence };
  for (const identity of [call, { ...call, callOccurrenceKey: [1, 2, 3, 4, -1] as const }]) {
    const { sink, emitted } = portFor(identity);
    sink.file(evidence);
    expect(emitted).toStrictEqual([historical]);
  }
  const audit = auditExport();
  audit.exportEvent({
    type,
    payload: historical,
    meta: {
      wallClockMs: 1,
      runOffsetMs: 0,
      runtimeStageId: 'tool-calls#1',
      subflowPath: [],
      compositionPath: [],
      runId: 'run',
    },
  });
  expect(audit.bundle().records.find((r) => r.eventType === type)?.payload).toStrictEqual(
    historical,
  );
});
