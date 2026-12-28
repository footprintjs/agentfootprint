/** `error` and the errors it names as its cause, one after the other. */
export function causesOf(error: unknown): readonly Error[] {
  const chain = new Set<Error>();
  for (let at = error; at instanceof Error && !chain.has(at); at = causeIn(at)) chain.add(at);
  return [...chain];
}

/** An error of the app can refuse the read. That must not replace the failure that is being reported. */
function causeIn(error: Error): unknown {
  try {
    return error.cause;
  } catch {
    return undefined;
  }
}
