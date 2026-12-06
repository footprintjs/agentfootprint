/** Stateless capabilities over the facade's existing fields and methods. */
type LiveAccessors<T extends object> = {
  [Key in keyof T]: {
    get: () => T[Key];
    set?: (value: T[Key]) => void;
  };
};

/** Define accessors without reading the values they expose. */
export function livePort<T extends object>(accessors: LiveAccessors<T>): T {
  return Object.defineProperties({}, accessors) as T;
}

/**
 * A method accessor for a live port: reads the method when the port is asked
 * (never earlier) and binds it to `self`, the receiver the builder method was
 * called on — a Proxy stays the receiver.
 */
export function liveMethod<F extends (...args: never[]) => unknown>(
  self: object,
  read: () => F,
): { get: () => F } {
  return {
    get: () => {
      const method = read();
      return ((...args: Parameters<F>) => Reflect.apply(method, self, args)) as F;
    },
  };
}
