import type { CacheMarker } from '../cache/types.js';
import type { LLMProvider } from './types.js';

type Resolve = (asked: string) => string;
type Point = NonNullable<CacheMarker['turnCheckpoint']>;
const route = Symbol.for('agentfootprint.checkpointRoute');
type Pin = (point: Point) => void;
type Routed = LLMProvider & { [route]?: Pin };
const planned = new WeakMap<Point, { recipient: Resolve; asked: string; model: string }>();

/** A native instance owns its resolver. Spread decorators and single-recipient
 * resilience wrappers carry that identity without declaring cache support. */
export function bindCheckpointRoute(provider: LLMProvider, resolve: Resolve): LLMProvider {
  // Pin in the adapter's module even if the Agent and adapter use different
  // package entry formats. The resolver is unique to this instance.
  const pin = (point: Point) => {
    planned.set(point, { recipient: resolve, asked: point.model, model: resolve(point.model) });
  };
  return attach(provider, pin);
}

function attach(provider: LLMProvider, pin: Pin): LLMProvider {
  Object.defineProperty(provider, route, { value: pin, enumerable: true });
  return provider;
}

export function forwardCheckpointRoute(wrapper: LLMProvider, inner: Routed): LLMProvider {
  const pin = inner[route];
  return pin ? attach(wrapper, pin) : wrapper;
}

/** Capture only a named point, after detachment but before strategy preparation.
 * Leave the provider request, public model and recorded marker data alone. */
export function pinCheckpointRoute(provider: Routed, markers: readonly CacheMarker[]): void {
  for (const { turnCheckpoint: point } of markers) {
    if (!point) continue;
    provider[route]?.(point);
  }
}

/** Use the model resolved at planning only on that same native recipient.
 * The wire still compares it to the actual model and checks the whole prompt. */
export function checkpointMarkers(
  markers: readonly CacheMarker[],
  asked: string,
  recipient?: Resolve,
): readonly CacheMarker[] {
  const point = markers.find((m) => m.turnCheckpoint)?.turnCheckpoint;
  const plan = point && planned.get(point);
  if (!plan) return markers;
  if (recipient !== plan.recipient || asked !== plan.asked || point.model !== plan.asked)
    return markers.filter((m) => !m.turnCheckpoint);
  if (point.model === plan.model) return markers;
  return markers.map((m) =>
    m.turnCheckpoint === point ? { ...m, turnCheckpoint: { ...point, model: plan.model } } : m,
  );
}
