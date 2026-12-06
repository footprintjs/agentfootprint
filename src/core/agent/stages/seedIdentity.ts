/**
 * stages/seedIdentity — WHO this run is for, and where that answer comes
 * from: the seed's identity rungs (`seedRunIdentity`), moved out of `seed.ts`
 * whole; behaviour unchanged. Returns the run's session id, if any.
 */

import type { TypedScope } from 'footprintjs';

import { MemberIdentityError, memberIdentityOf, type ParentRunRecord } from '../../memberRun.js';
import type { AgentInput, AgentState } from '../types.js';

/** The two instance accessors the rungs read (`SeedStageDeps`). */
export interface SeedIdentityDeps {
  readonly getCurrentRunId: () => string | undefined;
  readonly getCurrentSessionId?: () => string | undefined;
}

export function seedRunIdentity(
  scope: TypedScope<AgentState>,
  args: AgentInput,
  parentRun: ParentRunRecord | undefined,
  mounted: boolean,
  deps: SeedIdentityDeps,
): string | undefined {
  // ── WHO this run is for, and where that answer comes from ────────────
  //
  // Three rungs, in this order, and the order is the whole design:
  //
  //  1. AN EXPLICIT IDENTITY ALWAYS WINS. `agent.run({ identity })`,
  //     `run(input, { identity })`, or the identity a continued conversation
  //     carries — all three arrive here as `args.identity`. Nothing below may
  //     override it: a caller who named a tenant and a principal has said
  //     something this library is not entitled to second-guess.
  //  2. NO IDENTITY BUT A SESSION → `{ conversationId: sessionId }` (9.10.0).
  //     A hosting session IS a conversation — that is what the id means to the
  //     person holding it — so a session-bound run reads and writes its memory
  //     under the session's own namespace and turn two remembers turn one.
  //     Before this, a served session got `{ conversationId: '<runId>' }` and a
  //     FRESH runId every turn, so a `.memory()` behind `standingAgent` wrote
  //     twelve namespaces of one exchange each and recalled nothing. The turn
  //     always looked right; only the recall was missing.
  //  3. NEITHER → `{ conversationId: '<runId>' }`, unchanged since 1.x, so a
  //     script that names nobody still gets per-run isolation.
  //
  // The derivation is RECORDED rather than inferred: rung 2 also commits
  // `runIdentitySource: 'session'`, so a reader of the trace can tell a
  // namespace the caller chose from one this library derived. It is written on
  // that path ONLY. A session-bound run (rung 1 with a session, or rung 2) also
  // commits `runSessionId`, below; a run with no session commits exactly the
  // keys it always did. And note what does NOT change: `Agent.lastRunIdentity` stays
  // the CALLER's identity, so a derived namespace never reaches `tool.execute`
  // as `ctx.identity` and "absent" keeps meaning "nobody named one".
  //
  // A MEMBER — this chart run by another runner's executor (a composition, or
  // a chart a caller built) — never reads the instance accessors: they
  // describe the agent's own last run, which another user may own, or none at
  // all (`'pending'`). It runs for the run that mounted it (`memberRun.ts`):
  // the `parentRun` its composition handed down — the caller's identity, else
  // that run's own `{ conversationId: runId }` — and with neither that nor an
  // explicit identity it is refused by name, never filed under a shared one.
  const sessionId = mounted ? undefined : deps.getCurrentSessionId?.();
  if (parentRun !== undefined) {
    // The engine's run outranks anything in the input: a step's input can be
    // an earlier step's output (`workflow`, `graph`), and an `identity` there
    // is data, never who the run is for.
    scope.runIdentity = memberIdentityOf(parentRun);
    scope.runIdentitySource = parentRun.identity === undefined ? 'composition' : 'caller';
  } else if (args.identity !== undefined) {
    scope.runIdentity = args.identity;
    scope.runIdentitySource = 'caller';
  } else if (mounted) {
    throw new MemberIdentityError();
  } else if (sessionId !== undefined) {
    scope.runIdentity = { conversationId: sessionId };
    scope.runIdentitySource = 'session';
  } else {
    const runId = deps.getCurrentRunId();
    if (runId === undefined) throw new TypeError('Agent seed requires a native run origin');
    scope.runIdentity = { conversationId: runId };
    scope.runIdentitySource = 'run';
  }
  // The run a member serves, for the facts its tools are handed (`ctx.runId`,
  // `ctx.identity`) — written only on a member's run, so the agent's own runs
  // commit exactly the keys they always did. A chart a caller built that
  // handed an explicit identity and no run gets a run of its own.
  if (mounted) {
    const nativeRunId = deps.getCurrentRunId();
    if (nativeRunId === undefined) throw new TypeError('Agent member requires a native run origin');
    scope.memberRun = parentRun ?? {
      link: '',
      runId: nativeRunId,
      ...(args.identity !== undefined && { identity: args.identity }),
    };
  }
  // Transport context is explicit on EVERY new checkpoint. A memory identity
  // never supplies it; null positively records that this entry was sessionless.
  scope.runSessionId = sessionId ?? null;
  return sessionId;
}
