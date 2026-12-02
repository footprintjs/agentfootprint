import type { TypedScope } from 'footprintjs';
import type { EnterRouter, RouterStepState } from './types.js';

export function makeSeed(enter: EnterRouter) {
  const seed = (scope: TypedScope<RouterStepState>) => {
    const args = scope.$getArgs<{ message: string }>();
    enter(scope, args);
    scope.routerInput = args.message ?? '';
  };
  return seed;
}
