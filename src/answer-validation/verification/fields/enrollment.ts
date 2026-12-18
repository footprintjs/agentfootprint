import type { AnswerValidationReport } from '../../types.js';
import type { VerificationSetup } from '../types.js';
import type { ServedFieldPlan } from './projection.js';

type Setup = Omit<VerificationSetup, 'base'>;
const sources = new WeakMap<object, NonNullable<AnswerValidationReport['toolFieldSource']>>();
const projections = new WeakMap<object, ServedFieldPlan>();
const issued = new WeakMap<object, Setup>();

/** Only an intact served plan can use its live capture. A host may add a
 * base validator, but a different reader must never inherit the source label. */
export function enrollProjection<T>(setup: VerificationSetup<T>, projection: ServedFieldPlan) {
  for (const row of setup.verifiers) Object.freeze(row.reasons);
  for (const list of [setup.obligations, setup.routes, setup.verifiers]) {
    for (const row of list) Object.freeze(row);
    Object.freeze(list);
  }
  Object.freeze(setup);
  for (const part of [setup.read, setup.allowed, setup.admit, setup.verifiers])
    issued.set(part, setup);
  sources.set(setup.read, 'served');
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
    (Object.keys(original) as (keyof Setup)[]).some((key) => original[key] !== setup[key])
  )
    throw new Error('A served verification plan cannot be changed.');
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

export function noteHostReader(reader: object, mode: 'parent' | 'tool') {
  sources.set(reader, mode === 'tool' ? 'host-read' : 'parent-read');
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
}

export function projectionOf(key: object) {
  return projections.get(key);
}
