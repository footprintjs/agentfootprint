/**
 * agentfootprint/hosting — the ports between an agent and the place it runs.
 *
 * An agent that answers one call in a script and an agent that has been up for
 * a month differ in a few things: something has to carry requests to it,
 * something sometimes has to hold a channel OPEN to it, and the conversation
 * has to outlive the request. This subpath is those things as **ports**, plus
 * local adapters that prove the ports work, plus the composer that wires the
 * request half together.
 *
 *   `AgentHost`         — something can call me.
 *   `ConversationHost`  — something can talk to me, both ways, until one of us
 *                         ends it. `HostRequest → HostReply` is one exchange;
 *                         some doors are not.
 *   `SessionLifecycle`  — the conversation outlives the request.
 *   `standingAgent`     — hydrate → resume-or-fresh → persist → reply.
 *
 * ── Why the ports look like nothing in particular ────────────────────────────
 * Deliberately. Not one field, name or assumption here comes from any hosting
 * product, cloud or protocol. A port shaped around one provider's request
 * envelope stops being a port and becomes that provider's SDK with extra steps,
 * and every adapter after the first pays for the shortcut. So the ports carry
 * an input, a reply, an optional session id, headers, a signal — the vocabulary
 * every transport already has — and everything specific to one place you might
 * deploy lives in the adapter for that place. `nodeHost` gets no special
 * treatment: its paths, status codes and JSON body shape are all in
 * `nodeHost.ts` and the port types do not know they exist. A test greps these
 * source files for vendor names, crudely and on purpose.
 *
 * ── What ships here ──────────────────────────────────────────────────────────
 *   • `nodeHost({ port?, hostname?, invokePath?, healthPath? })` — plain
 *     `node:http`, zero dependencies. `POST /invoke`, `GET /health`, and
 *     Server-Sent Events when the caller asks for them.
 *   • `httpHost({ name, wire, invokePath, healthPath, ... })` — the HTTP work
 *     itself, parameterised by the JSON dialect it speaks. `nodeHost` is one
 *     configuration of it; an adapter for someone's container runtime is
 *     another. Two paths and five body shapes are all a second HTTP adapter
 *     re-decides. Pass `server` and it attaches to a `node:http` server YOU
 *     own instead of binding one — for the container that gets a single port
 *     and must serve a WebSocket upgrade (or anything else) beside the agent.
 *   • `host.serveConversations(handler)` — the conversation door, on every
 *     adapter built on `httpHost` that was given a `conversationPath`.
 *     `nodeHost` serves it on `/conversation` with a real WebSocket
 *     implementation and **no dependency to install**, sharing the socket with
 *     `/invoke`. Frames are STRINGS at the port; what they mean is your
 *     protocol's business, not this port's.
 *   • `ConversationLimits` — the ceilings a door DECLARES
 *     (`maxFrameBytes`, `idleMs`, `maxPendingBytes`) so the layer above can
 *     chunk or heartbeat on its own protocol. The port does neither, on
 *     purpose: hiding a cap inside auto-chunking decides a protocol question
 *     for every consumer at once.
 *   • `memorySessions()` — conversations in a Map, for tests and local dev.
 *   • `sqliteSessions({ file })` — the same port, in a file, so a restart is not
 *     an amnesia event. Conversations AND runs paused waiting on a person, in
 *     one table, on Node's built-in `node:sqlite` — nothing to install and no
 *     peer dependency. One machine, one file, one writer at a time is the
 *     stated ceiling; it is not a distributed store. Refuses BY NAME on a Node
 *     without `node:sqlite` rather than falling back to memory, because a store
 *     that silently forgot everything looks exactly like a new user.
 *   • `standingAgent({ agent, sessions, host, durability? })` — the composer.
 *     `{ agentFactory }` instead of `{ agent }` gives every ACTIVE SESSION its
 *     own agent, so sessions run in parallel while each session's turns still
 *     serialize on its own instance — bounded by `maxActiveSessions`, evicted
 *     least-recently-used, and invisible when it evicts because the
 *     conversation lives in the store rather than in the instance.
 *   • `toEnvelope` / `readEnvelope` — pack a conversation, and refuse by name to
 *     unpack a format this runtime does not know.
 *   • `toPausedEnvelope` / `readPausedRun` — the same for a run that stopped to
 *     ask a person something (`'flowchart-v1'`). `checkEnvelope` validates
 *     either without committing to which half you wanted — what a STORE wants.
 *   • `UnreadableEnvelopeError` — the refusal every reader and every store
 *     adapter inherits when a stored session is PRESENT but cannot be read. An
 *     unreadable stored conversation and an absent one are different facts, and
 *     only one of them is safe to answer with a fresh start.
 *   • `sessionRetention(sessions)` — how long a store keeps a conversation.
 *     The port's optional `retention()` member, feature-detected once: a store
 *     that deletes its own bytes hands back a sweep your cron calls, one whose
 *     backend expires rows hands back the policy and the step that arms it, and
 *     a store that can do neither is REFUSED BY NAME rather than sweeping
 *     nothing. Nothing here runs on a timer of its own, and no wire op deletes
 *     a conversation.
 *   • `requireCapability` — feature-detection with teeth.
 *
 * @example  An agent that stays up and remembers
 *   import { Agent } from 'agentfootprint';
 *   import { standingAgent, nodeHost, memorySessions } from 'agentfootprint/hosting';
 *
 *   const handle = await standingAgent({
 *     agent: Agent.create({ provider, model }).system('You help customers.').build(),
 *     sessions: memorySessions(),
 *     host: nodeHost({ port: 8080 }),
 *   });
 *   process.on('SIGTERM', () => void handle.close());
 */

export {
  nodeHost,
  jsonWire,
  jsonWireWith,
  DEFAULT_SESSION_HEADER,
  DEFAULT_NODE_MAX_BODY_BYTES,
} from './nodeHost.js';
export type { NodeHost, NodeHostHandle, NodeHostOptions, JsonWireOptions } from './nodeHost.js';
// `browserSessionId` — the CLIENT half of a session — is deliberately NOT on
// this barrel. It lives in `./browserSession.ts` beside the server half it
// pairs with, and is exported from the MAIN barrel instead: everything else in
// this folder is Node (`node:http` behind a dynamic import, `node:sqlite`
// behind `createRequire`), and a browser bundle must not have to reach through
// a Node door to mint a session id.

export { protocolRoute } from './protocolRoute.js';
export type { ProtocolRouteOptions, HttpProtocolRoute } from './protocolRoute.js';
export type { HostedProtocolRequest, ProtocolOpenOptions } from './protocolAdapter.js';

export { httpHost, headerValue } from './httpHost.js';
export type {
  ConversationHandshake,
  HandshakeFacts,
  HttpHost,
  HttpHostHandle,
  HttpHostOptions,
  FailureOrigin,
  HttpRequestFacts,
  HttpWire,
  StreamFrame,
  StreamFraming,
} from './httpHost.js';

// The port a wire protocol implements to speak for a run — AG-UI
// (`agentfootprint/ag-ui`) is one adapter; a future protocol is one more.
export type {
  HeldConversation,
  PlanFacts,
  ProtocolAdapter,
  ProtocolPlan,
  ProtocolRequestFacts,
  ProtocolTurn,
  RunRefusal,
  RunSettlement,
  RunTranslation,
  StreamRunContext,
  ThreadBinder,
  ThreadBinding,
} from './protocolAdapter.js';
export {
  streamHandler,
  DEFAULT_STREAM_HEARTBEAT_MS,
  DEFAULT_STREAM_MAX_BODY_BYTES,
  type StreamHandler,
  type StreamHandlerOptions,
  type StreamRunner,
} from './streamHandler.js';
export { verifiedThreads } from './verifiedThreads.js';
// A credential the request carries, sealed for its own run — `standingAgent`
// and `streamHandler` take `sealRequest`.
export type { RequestSealer, RequestSealFacts } from './requestSealing.js';

export { memorySessions } from './memorySessions.js';
export {
  sqliteSessions,
  SqliteUnavailableError,
  UnreadableSessionFileError,
} from './sqliteSessions.js';
// The `node:sqlite` shape types (`SqliteModuleLike` and friends) stay OFF this
// barrel on purpose: they exist to type the adapter's internal test seam, and a
// name on the public door is a name somebody will build on.
export type { SqliteSessions, SqliteSessionsOptions } from './sqliteSessions.js';
export { sqliteApprovalSessions } from './durableApproval/runtime.js';
export type {
  DurableApprovalAuthority,
  DurableApprovalEffect,
  DurableApprovalReceipt,
  SqliteApprovalSessions,
  SqliteApprovalSessionsOptions,
} from './durableApproval/types.js';
export {
  toEnvelope,
  envelopeOwner,
  envelopeTranscript,
  toPausedEnvelope,
  readEnvelope,
  readPausedRun,
  checkEnvelope,
} from './envelope.js';
// What a session listing reports for a stored envelope — every store that
// lists calls it, in-tree and out (the conformance battery checks it).
export { listedFormatOf } from './answeredPause.js';
export { standingAgent } from './standingAgent.js';
export type {
  CompletedTurnEvidenceOptions,
  HostedCompletedAgentTurn,
} from './standingAgent/completedTurn.js';

export {
  DEFAULT_ARTIFACT_OPS_PER_SESSION,
  DEFAULT_MAX_ACTIVE_SESSIONS,
  DEFAULT_SWEEP_LIMIT,
  TURN_ARTIFACTS_TIMEOUT_MS,
} from './types.js';

export { requireCapability } from './requireCapability.js';
export {
  HostClosedError,
  ConcurrentRunError,
  ReplacedRunnerMethodError,
  PauseNotCarriedError,
  AwaitingDecisionError,
  NoPendingAskError,
  UnreadableEnvelopeError,
  ConversationClosedError,
  FrameTooLargeError,
  InvalidWireOpError,
  ArtifactSessionRequiredError,
  NoArtifactStoreError,
  ArtifactNotFoundError,
  ArtifactNotCarriedError,
  ArtifactOpsBusyError,
  RecordingTooLargeForAccountError,
  TurnArtifactsExpiredError,
  RequestArtifactsRevokedError,
  IdentityNotVerifiedError,
  VerifierUnavailableError,
  AdmissionRefusedError,
  SessionOpNeedsIdentityError,
  SessionIndexUnavailableError,
  SessionRetentionUnavailableError,
  SessionNotFoundError,
  SessionOwnershipConflictError,
  SessionsNotCarriedError,
  RequestTooLargeError,
  WireRequestRefusal,
  UnsupportedMediaTypeError,
  OriginNotAllowedError,
  HostNotAllowedError,
  InvalidSessionIdError,
} from './errors.js';
export type { IdentityFailureClass, OriginRefusalRule } from './errors.js';

// The door guard — what a request has to be before any handler sees it: a
// request that changes something says it is JSON, a browser drives the door
// only from an allowed origin, a Host is one the door was configured for, and
// a session id is bounded. `httpHost` enforces it on both of its doors; it is
// exported so an application's OWN routes beside the door (a sign-in route on
// `onUnhandled`) keep the same rule in the same spelling.
export { checkSessionId, doorGuard, MAX_SESSION_ID_LENGTH } from './doorGuard.js';
export type {
  CrossSiteOptions,
  CrossSiteRefusal,
  DoorGuard,
  DoorGuardOptions,
  DoorRequest,
} from './doorGuard.js';

// Retention (9.42.0) — the ONE feature detection for the port's optional
// `retention()` member, and the refusal a store without one produces. A door
// rather than `sessions.retention?.()`, because `undefined` there reads as
// "fine" and a retention job that quietly deletes nothing is the failure this
// whole member exists to prevent.
export { sessionRetention } from './sessionRetention.js';

// The one owner-transition rule (9.36.1) — shared by every store here, and
// available to any store anybody else writes. Four adapters each spelling this
// rule out in their own dialect is how all four came to be missing the same
// half of it.
export { resolveSessionOwner } from './sessionOwnership.js';

// The battery a store must pass to CLAIM the port (9.36.1), exported beside
// the port itself so an out-of-tree store imports the check the same way it
// imports the interface it is implementing.
// See src/hosting/conformance/README.md.
export {
  formatConformanceReport,
  runSessionLifecycleCase,
  runSessionLifecycleConformance,
  sessionLifecycleConformance,
} from './conformance/index.js';
export type {
  ConformanceKit,
  SessionLifecycleCase,
  SessionLifecycleCaseName,
  SessionLifecycleOutcome,
  SessionLifecycleReport,
  SessionStoreHarness,
  SessionStoreMember,
} from './conformance/index.js';

// Verified identity at the door (9.26.0) — the badge is CHECKED instead of
// read off. `IdentityVerifier` is the port; `jwksIdentity` (from
// `agentfootprint/security`) is the shipped adapter; `bearerToken` is the one
// extraction every dialect's credential arrives through.
export { bearerToken, verifyRequestIdentity } from './identityVerification.js';
export type {
  DoorIdentity,
  IdentityVerificationOptions,
  SignInOnlyIdentity,
  IdentityVerifier,
  VerifiedIdentity,
} from './identityVerification.js';

// The credential seam (identity strategies, step 3) — the sign-in cookie comes
// off the headers at the transport and only its KEY goes on; one credential per
// request; a socket's sign-in is checked before the 101, re-checked per frame,
// and closed when it ends. See src/hosting/signin/README.md.
export {
  CREDENTIAL_HEADERS,
  readSignIn,
  signInKeyOf,
  withoutCredentials,
  type HeaderBag,
  type SignInRead,
} from './signin/cookie.js';
export { signInSource, type SignInSourceOptions, type SignIns } from './signin/source.js';
// The sign-in door (identity strategies, step 4) — `/auth/config`, `/auth/me`,
// `/auth/login` (password), `/auth/logout`; a bounded in-memory store.
export {
  accountKeyOf,
  signInDoor,
  WRONG_CREDENTIAL_SENTENCE,
  type SignInDoor,
  type SignInDoorOptions,
} from './signin/door.js';
export {
  DEFAULT_SIGN_IN_MAX,
  DEFAULT_SIGN_INS_PER_ACCOUNT,
  memorySignIns,
  type MemorySignIns,
  type MemorySignInsOptions,
} from './signin/memorySignIns.js';
export {
  MemorySignInsConfigError,
  PasswordCheckUnreachableError,
  SignInDoorConfigError,
  SignInStoreFullError,
} from './signin/errors.js';
export type { CheckGateOptions } from './signin/checkGate.js';
// The sign-in door's audit trail — `signInDoor({ onAudit, log })`: one record
// per sign-in outcome, never a password, cookie or token.
export {
  SIGN_IN_AUDIT_PREFIX,
  signInAuditLine,
  type AdSubCodeName,
  type PasswordCheckDetail,
  type PasswordRefusalReason,
  type SignInAuditRecord,
  type SignInAuditSink,
  type SignInOutcome,
  type SignInReason,
} from './signin/audit.js';
export type { AttemptLimits } from './signin/limits.js';
export { safeReturnTo } from './signin/returnTo.js';
export { randomSealKey, sealKeyFrom, type SealKey } from './signin/seal.js';
export {
  SIGN_IN_COOKIE,
  SIGN_IN_COOKIE_LOCALHOST,
  type HostSignInOptions,
  RedirectSignInError,
  type PasswordAccepted,
  type PasswordChecker,
  type PasswordKind,
  type RedirectFailure,
  type RedirectSignIn,
  type SignInAccepted,
  type SignInAttempt,
  type SignIn,
  type SignInSource,
  type SignInStore,
} from './signin/types.js';

// Admission (9.26.0) — decide whether a request runs before it costs anything.
// `turnsPerHour` is the shipped reference policy; `spendLedger` is the
// in-process rolling-window accountant the composer feeds.
export { spendKeyFor, spendLedger, turnsPerHour } from './admission.js';
export type {
  AdmissionContext,
  AdmissionPolicy,
  AdmissionVerdict,
  RecentSpend,
  SpendLedger,
  SpendLedgerOptions,
  TurnsPerHourOptions,
} from './admission.js';

// The ingress record (9.32.0) — one record per DOOR decision, including every
// request that never became a run, so the 401s and 429s `auditExport()` cannot
// see have somewhere honest to land. Types only: the seam is the
// `onIngressDecision` option, and this package emits nothing on its own.
export type {
  IngressAdmissionVerdict,
  IngressDoor,
  IngressOutcome,
  IngressRecord,
  IngressSink,
} from './ingressRecord.js';

// The session-history wire operations (9.26.0) — a person's own conversations,
// answered only for a VERIFIED caller. One grammar owner, exactly as the
// artifact ops have.
export {
  readSessionWireOp,
  sessionWireBody,
  SESSION_LIST_OP,
  SESSION_TRANSCRIPT_OP,
  SESSION_PENDING_OP,
} from './sessionWire.js';
export type {
  SessionSummary,
  SessionWireRequest,
  SessionWireResult,
  TranscriptMessage,
} from './sessionWire.js';
export { ALL_WIRE_OPS, isWireOp, refuseUnknownWireOp, WIRE_OPS } from './wireOps.js';
export type { WireOpName } from './wireOps.js';

// The artifact wire operations (9.23.0) — the screen's half of render-by-ref:
// `{ op: 'artifact-head' | 'artifact-get', ref }` on the invoke path redeems
// a claim ticket under the requesting session's identity-composed scope.
// The grammar has ONE owner; a custom HttpWire dialect reads the ops with
// `readArtifactWireOp` and answers with `artifactWireBody`, exactly as the
// two shipped dialects do.
export {
  readArtifactWireOp,
  artifactWireBody,
  ARTIFACT_HEAD_OP,
  ARTIFACT_GET_OP,
} from './artifactWire.js';
export type {
  AnswerAccountWireBody,
  ArtifactWireRequest,
  ArtifactWireResult,
} from './artifactWire.js';
// "Explain this answer" (explain-answer): `{ op: 'answer-account', ref }`,
// opted into with `standingAgent({ answerAccounts })`. The op is a branch of
// the artifact redemption above — same grammar owner, same ownership path —
// and answers `{ account, shown }` through `artifactWireBody`.
export type { AnswerAccountsOptions } from './answerAccounts.js';

export type {
  AgentHost,
  ArtifactsForRequestInput,
  ArtifactsForRequestResult,
  CheckpointEnvelope,
  ConcurrentInvokePolicy,
  ConversationClose,
  ConversationEnvelope,
  ConversationHandler,
  ConversationHost,
  ConversationLimits,
  DurabilityMode,
  HostCapability,
  HostConversation,
  HostHandle,
  HostHandler,
  HostRefusal,
  HostReply,
  HostRequest,
  PausedRun,
  PausedRunEnvelope,
  PausedWire,
  PendingAsk,
  SessionExpiryPolicy,
  SessionLifecycle,
  SessionListOptions,
  SessionListPage,
  SessionRetention,
  SessionSweep,
  SessionSweepOptions,
  SessionSweepResult,
  StandingAgentBaseOptions,
  StandingAgentHandle,
  StandingAgentOptions,
  StandingAgentPoolOptions,
  StandingAgentSharedOptions,
  TurnArtifacts,
  Unsubscribe,
  WakeReason,
} from './types.js';
