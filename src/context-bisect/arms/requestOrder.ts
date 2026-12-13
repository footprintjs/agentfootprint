import { issuedOrderOf } from '../requestReplay.js';
import { closeRequestReplayTicket, openRequestReplayTicket } from '../requestReplayEvidence.js';
import type { ArmFacetMismatch, ArmRunner } from './types.js';
import { armConfigKey } from './validate.js';

export interface OrderRepetition {
  readonly state: 'matched' | 'absent' | 'contradicted';
  readonly mismatch?: ArmFacetMismatch;
}

export interface RequestOrderCheck {
  readonly run: ArmRunner;
  readonly repetitions: (armId: string, samples: number) => readonly OrderRepetition[];
}

const ABSENT: OrderRepetition = { state: 'absent' };
const WRONG_ORDER: OrderRepetition = {
  state: 'contradicted',
  mismatch: { facet: 'systemOrder', declared: 'exact order on each repetition of one capture' },
};
const CHANGED_BASELINE: OrderRepetition = {
  state: 'contradicted',
  mismatch: {
    facet: 'baselineRequest',
    declared: 'unchanged captured request on every baseline repetition',
  },
};

export function requestOrderCheck(baseline: string, runner: ArmRunner): RequestOrderCheck {
  const outcomes = new Map<string, OrderRepetition[]>();
  const requestOwners = new Map<object, string>();
  const requestIds = new Map<string, object>();
  const identifyRequest = (json: string) => {
    const known = requestIds.get(json);
    if (known !== undefined) return known;
    const id = {};
    requestIds.set(json, id);
    return id;
  };
  let capture: object | undefined;

  return {
    run: async (arm, repetition) => {
      const plan = armConfigKey(arm);
      const expected = arm.systemOrder;
      const scope = Object.freeze({ ...repetition });
      const ticket = openRequestReplayTicket(scope, identifyRequest);
      let result;
      try {
        // The P0 budget and verifier keep the pinned declaration private.
        result = await runner(arm, scope);
      } finally {
        closeRequestReplayTicket(scope);
      }
      const issued =
        typeof result === 'object' && result !== null ? issuedOrderOf(result) : undefined;
      let evidence = ABSENT;
      if (issued !== undefined) {
        const previous = requestOwners.get(issued.request);
        if (
          expected === undefined ||
          issued.plan !== plan ||
          issued.armId !== arm.id ||
          issued.ticket !== ticket ||
          (capture !== undefined && issued.capture !== capture) ||
          expected.length !== issued.ids.length ||
          expected.some((id, i) => id !== issued.ids[i]) ||
          (previous !== undefined && previous !== arm.id)
        ) {
          evidence = WRONG_ORDER;
        } else {
          capture = issued.capture;
          requestOwners.set(issued.request, arm.id);
          evidence =
            arm.id === baseline && !issued.unchanged ? CHANGED_BASELINE : { state: 'matched' };
        }
      }
      const slots = outcomes.get(arm.id) ?? [];
      slots[repetition.rep ?? repetition.seed] = evidence;
      outcomes.set(arm.id, slots);
      return result;
    },
    repetitions: (armId, samples) =>
      Array.from({ length: samples }, (_, rep) => outcomes.get(armId)?.[rep] ?? ABSENT),
  };
}
