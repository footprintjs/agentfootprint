import type { TypedScope } from 'footprintjs';
import type { RoutingDecision } from '../routing.js';

export interface RouterStepState {
  [k: string]: unknown;
}

export type ParseDecision = (raw: string, fallbackMessage: string) => RoutingDecision;
export type EnterRouter = (scope: TypedScope<RouterStepState>, args: { message: string }) => void;
