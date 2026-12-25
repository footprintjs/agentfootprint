import type { refuseAnswer as DeclaredRefusal } from 'footprintjs';

// FootPrintJS 17 brought this function, and older supported engines lack it. A named value import
// would break linking there even when unused; the named type still checks ownership. The
// architecture test pins this exception to this one function and public door.
// eslint-disable-next-line no-restricted-syntax -- Optional export; test/architecture/optionalEngineExports.test.ts guards this single boundary.
import * as engine from 'footprintjs';

const candidate: unknown = Reflect.get(engine, 'refuseAnswer');

/** The engine's `refuseAnswer(scope, error)` when it has one; `undefined` on an engine before 17. */
export const refuseAnswer: typeof DeclaredRefusal | undefined =
  typeof candidate === 'function' ? (candidate as typeof DeclaredRefusal) : undefined;
