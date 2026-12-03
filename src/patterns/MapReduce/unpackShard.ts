import type { TypedScope } from 'footprintjs';
import { SHARD_DELIMITER } from './wire.js';

export interface ShardState {
  shard: string;
  result: string;
}

export function unpackShard(
  shardIndex: number,
  enterComposition: (scope: object, args: unknown) => void,
) {
  return (scope: TypedScope<ShardState>) => {
    const args = scope.$getArgs<{ message: string }>();
    const parts = (args.message ?? '').split(SHARD_DELIMITER);
    scope.shard = parts[shardIndex] ?? '';
    scope.result = '';
    // The run the shard serves, handed on to the wrapped runner (`core/memberRun.ts`).
    enterComposition(scope, args);
  };
}
