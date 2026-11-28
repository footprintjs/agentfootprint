import type { createChildContinuation as DeclaredCreate } from 'footprintjs/child-continuation';

const childContinuationDoor = 'footprintjs/child-continuation';

/** Load the Node peer only after tool admission. Earlier installed peers do not have this door. */
export async function loadChildContinuation(): Promise<typeof DeclaredCreate | undefined> {
  try {
    const { createChildContinuation } = await importChildContinuation(childContinuationDoor);
    return typeof createChildContinuation === 'function' ? createChildContinuation : undefined;
  } catch {
    return undefined;
  }
}

function importChildContinuation(
  specifier: typeof childContinuationDoor,
): Promise<{ readonly createChildContinuation: typeof DeclaredCreate }> {
  // A static edge, including a literal import(), can fail during bundling
  // when the installed engine is at the supported peer floor.
  return import(/* webpackIgnore: true */ /* @vite-ignore */ specifier);
}
