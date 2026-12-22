import { copyJson, ownData, readOwnList } from '../../lib/boundedJson.js';
import { sha256Hex } from '../../lib/sha256.js';
import { stableJson } from '../../lib/stableJson.js';
import { readRequiredPaths } from '../paths.js';
import type { ResolvedAnswerValidation } from '../types.js';
import type { Obligation, Route, Selector, VerificationSetup, Verifier } from './types.js';

const maxChecks = 32;
const maxRoutes = 128;

function requireValid(condition: unknown, name: string): asserts condition {
  if (!condition) throw new Error('Invalid or ambiguous verification ' + name + '.');
}

function atom(value: string): boolean {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,47}$/u.test(value);
}

function key(task: string, selector: Selector): string {
  const { kind, scope, contract } = selector;
  requireValid([task, kind, scope, contract].every(atom), 'selector');
  return JSON.stringify([task, kind, scope, contract]);
}

function registry(verifiers: readonly Verifier[]) {
  const supplied = readOwnList(verifiers, maxRoutes);
  requireValid(supplied && !supplied.unread, 'registry');
  const registry = new Map<string, Verifier>();
  for (const item of supplied.entries) {
    const { key, reasons, compare, shows, whole } = ownData(item, [
      'key',
      'reasons',
      'compare',
      'shows',
      'whole',
    ]);
    requireValid(
      shows === undefined || shows === 'support' || shows === 'no-disagreement',
      'pass meaning',
    );
    requireValid(
      whole === undefined || (whole === true && shows !== undefined),
      'comparison scope',
    );
    requireValid(
      typeof key === 'string' &&
        /^[a-zA-Z0-9][a-zA-Z0-9_./-]{0,47}@[1-9][0-9]{0,8}$/u.test(key) &&
        !registry.has(key) &&
        typeof compare === 'function',
      'verifier',
    );
    const labels = copyJson(reasons, 4096, true);
    requireValid(
      Array.isArray(labels) &&
        labels.length &&
        labels.every(atom) &&
        new Set(labels).size === labels.length,
      'reason codes',
    );
    registry.set(
      key,
      Object.freeze({
        key,
        reasons: labels,
        ...(shows && { shows }),
        ...(whole && { whole: true as const }),
        compare: compare as Verifier['compare'],
      }),
    );
  }
  return registry;
}

export interface Slot {
  readonly id: string;
  readonly obligation: Obligation;
  readonly verifier?: Verifier;
  readonly timeoutMs: number;
}

/** Freeze exactly one choice per obligation. A route miss is an owed, unresolved check. */
export function compile<T>(setup: VerificationSetup<T>, base?: ResolvedAnswerValidation) {
  const { task, revision, closed } = setup;
  requireValid(closed === undefined || typeof closed === 'boolean', 'closed flag');
  const obligations = copyJson(setup.obligations, 32768, true) as readonly Obligation[];
  const routes = copyJson(setup.routes, 65536, true) as readonly Route[];
  requireValid(
    atom(task) && typeof revision === 'string' && /^[a-zA-Z0-9._/-]{1,128}$/u.test(revision),
    'plan',
  );
  requireValid(
    Array.isArray(obligations) && obligations.length && obligations.length <= maxChecks,
    'obligations',
  );
  requireValid(Array.isArray(routes) && routes.length <= maxRoutes, 'routes');
  const verifiers = registry(setup.verifiers);
  const table = new Map<string, Route>();
  const selector = ['kind', 'scope', 'contract'];
  for (const route of routes) {
    ownData(route, [...selector, 'task', 'timeoutMs', 'verifier']);
    const index = key(route.task, route);
    requireValid(!table.has(index) && verifiers.has(route.verifier), 'route');
    requireValid(
      Number.isSafeInteger(route.timeoutMs) &&
        route.timeoutMs > 0 &&
        route.timeoutMs < (base?.limits.timeoutMs ?? 5000),
      'deadline',
    );
    table.set(index, route);
  }
  const ids = new Set<string>();
  const subjects = new Set<string>();
  const slots = obligations.map((obligation: Obligation): Slot => {
    ownData(obligation, [...selector, 'id', 'path']);
    const { id, path } = obligation;
    const index = key(task, obligation);
    const subject = JSON.stringify([index, path]);
    requireValid(
      atom(id) && id !== 'agent' && id !== 'verification' && !ids.has(id) && !subjects.has(subject),
      'obligation',
    );
    ids.add(id);
    subjects.add(subject);
    const route = table.get(index);
    return Object.freeze({
      id: id + ':' + (route?.verifier ?? 'unrouted'),
      obligation,
      verifier: route && verifiers.get(route.verifier),
      timeoutMs: route?.timeoutMs ?? 0,
    });
  });
  const paths = new Set([...(base?.requiredPaths ?? []), ...slots.map((s) => s.obligation.path)]);
  const requiredPaths = readRequiredPaths([...paths], maxChecks + (base?.limits.maxChecks ?? 0));
  requireValid(requiredPaths, 'paths');
  const identity = stableJson({
    task,
    revision,
    // Absent when open, so every plan compiled before the flag keeps its pin.
    ...(closed === true && { closed: true }),
    slots: slots.map(({ id, obligation, timeoutMs, verifier }) => [
      id,
      obligation,
      timeoutMs,
      verifier?.reasons ?? [],
      ...(verifier?.shows ? [verifier.shows, !!verifier.whole] : []),
    ]),
    host: base && [
      base.id,
      base.version,
      base.requiredPaths ?? [],
      base.agentChecks,
      base.mode,
      base.limits,
    ],
  });
  requireValid(identity, 'identity');
  return { slots, requiredPaths, pin: sha256Hex(identity) };
}
