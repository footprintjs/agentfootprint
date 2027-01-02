import type { TypedScope } from 'footprintjs';

/** Keep the text as supplied. Only its presence is tested. */
export function requireAnswer(id: string, value: unknown): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`flowchartAsRunner '${id}': answer must return nonblank text`);
  }
  return value;
}

/**
 * Select inside the native hand-off. Only the selected text crosses the mount,
 * so the engine can carry the redaction of the fields the selector read.
 */
export function answerMapper<State extends object>(
  id: string,
  select: (state: Readonly<State>) => string,
) {
  return (state: State) => {
    if (state === null || typeof state !== 'object' || Array.isArray(state)) {
      throw new TypeError(`flowchartAsRunner '${id}': answer needs state. End with a void step.`);
    }
    return { answer: requireAnswer(id, select(state)) };
  };
}

/**
 * This explicit stage return is what a parent reads. Check here too because
 * earlier engines could continue past a failed output mapper.
 */
export function returnAnswer(id: string) {
  return (scope: TypedScope<object>): string => requireAnswer(id, scope.$getValue('answer'));
}
