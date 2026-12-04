import type { DefineMemoryOptions } from './define.types.js';
import { bindWriteOptions, type BoundMemoryOptions } from './store/writeOptions.js';

/** The write options and scope to bind to the store, when either was given. */
export function boundOptionsOf(options: DefineMemoryOptions): BoundMemoryOptions | undefined {
  if (options.writeOptions === undefined && options.namespaceScope === undefined) return undefined;
  return {
    ...options.writeOptions,
    ...(options.namespaceScope !== undefined && { namespaceScope: options.namespaceScope }),
  };
}

/**
 * The options with the store bound: writes carrying `writeOptions` and the
 * scope, searches confined to the scope — when either was given.
 */
export function withBoundWrites(options: DefineMemoryOptions): DefineMemoryOptions {
  const bound = boundOptionsOf(options);
  if (bound === undefined) return options;
  return { ...options, store: bindWriteOptions(options.store, bound) };
}
