import type { AnswerValidationReport } from '../../types.js';
import type { ObservationField } from '../observation/types.js';
import type { VerificationSetup } from '../types.js';
import type { ServedFieldPlan } from './projection.js';

type Setup = Omit<VerificationSetup, 'base'>;
const sources = new WeakMap<object, NonNullable<AnswerValidationReport['toolFieldSource']>>();
const projections = new WeakMap<object, ServedFieldPlan>();
const issued = new WeakMap<object, Setup>();
const observations = new WeakMap<object, readonly ObservationField[]>();

/** The host can add a base validator. The slots and their source roles stay bound. */
function seal(setup: Setup) {
  for (const row of setup.verifiers) Object.freeze(row.reasons);
  for (const list of [setup.obligations, setup.routes, setup.verifiers]) {
    for (const row of list) Object.freeze(row);
    Object.freeze(list);
  }
  Object.freeze(setup);
  for (const part of [setup.read, setup.allowed, setup.admit, setup.verifiers])
    issued.set(part, setup);
}

export function enrollObservations<T>(
  setup: VerificationSetup<T>,
  fields: readonly ObservationField[],
) {
  seal(setup);
  observations.set(setup.read, fields);
  return setup;
}

export function observationsOf(key: object) {
  return observations.get(key);
}

export function enrollProjection<T>(setup: VerificationSetup<T>, projection: ServedFieldPlan) {
  seal(setup);
  sources.set(setup.read, projection.hostRead ? 'host-read' : 'served');
  projections.set(setup.read, projection);
  return setup;
}

export function checkProjection(setup: Setup) {
  const original =
    issued.get(setup.read) ??
    issued.get(setup.admit) ??
    issued.get(setup.allowed) ??
    issued.get(setup.verifiers);
  if (
    original &&
    (Object.keys(original) as (keyof Setup)[]).some((key) => {
      // A host reader may still opt into an open plan. This only changes
      // the treatment of extra fields. It cannot change a comparison.
      if (key === 'closed' && sources.has(original.read) && !projections.has(original.read))
        return false;
      return original[key] !== setup[key];
    })
  )
    throw new Error(
      observations.has(original.read)
        ? 'An observation verification plan cannot be changed.'
        : projections.has(original.read)
        ? 'A served verification plan cannot be changed.'
        : 'A host verification plan cannot be changed.',
    );
}

// Only the two tool-side obligations issued with a target have no dependency
// on a proposed value. A user-defined check with the same name still needs one.
export function comparesToolEvidence(reader: object, id: string): boolean {
  return (
    issued.get(reader)?.read === reader &&
    projections.get(reader)?.target !== undefined &&
    (id === 'target-argument' || id === 'target-returned')
  );
}

export function noteHostReader<T>(setup: VerificationSetup<T>, mode: 'parent' | 'tool') {
  seal(setup);
  sources.set(setup.read, mode === 'tool' ? 'host-read' : 'parent-read');
}

export function fieldSourceLabel(validate: object) {
  const toolFieldSource = sources.get(validate);
  return toolFieldSource ? { toolFieldSource } : {};
}

export function carryProjection(from: object, to: object) {
  const source = sources.get(from);
  if (source) sources.set(to, source);
  const plan = projections.get(from);
  if (plan) projections.set(to, plan);
  const fields = observations.get(from);
  if (fields) observations.set(to, fields);
}

export function projectionOf(key: object) {
  return projections.get(key);
}
