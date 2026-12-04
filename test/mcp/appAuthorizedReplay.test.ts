/**
 * App-authorized replay (E3) — who may send an MCP tool call again, and what a
 * run's record knows of each attempt. Permission is the APP's, declared per
 * (server, tool); what is known of an attempt's effect comes only from the
 * record — no reply proves that nothing ran; the two are recorded apart, with
 * the failure, and none is read from another.
 *
 * Every scenario goes through the REAL `mcpClient`, the REAL MCP SDK transport
 * and, where a run is read, a REAL `Agent` whose recording is serialised and
 * parsed back; only the server is a stand-in `fetch` in this process.
 *
 *   R1  Scenario — a timeout, then AgentCore's session-busy refusal (retried
 *                  on the adapter's assumption, never proof): the first
 *                  attempt stays `unknown`; the call fails as "may have run"
 *   R2  Scenario — a timeout, then a success: the series does not claim that
 *                  the operation happened once
 *   R3  Boundary — a generic 429 with no declaration (`app-authorized`): not
 *                  sent again; the record says why; the caller gets the 429
 *                  as the server sent it — a received refusal is an answer
 *   R4  Scenario — a generic 429 the app permitted: sent again, effects
 *                  unknown; when the budget is spent, the 429 as it came
 *   R5  Scenario — the compatibility policy (the default: no `replay`, or a
 *                  declaration without `policy`): every retry records the
 *                  assumption; what the caller sees is unchanged
 *   R6  Security — the side-effect guard: a tool that makes changes is never
 *                  sent again without a key the server deduplicates by
 *   R7  Security — permission never comes from a description, annotations, a
 *                  server's `_meta` or the model's arguments
 *   R8  Property — a repeat is the same request: arguments, session and
 *                  identity identical on every attempt
 *   R9  Unit     — the declaration is read once and refuses what it cannot mean
 *   R10 Unit     — the permission rule and the series' knowledge, as tables
 *   R11 Boundary — a call its caller cancels ends with the caller's reason,
 *                  even after a repeat that followed an unknown attempt; the
 *                  record says `unknown`, never "may have run"
 *   R12 Security — a busy-shaped reply is never proof that nothing ran (Codex's
 *                  probes: a server that ran the call answers with the same
 *                  error, or with words that only contain it)
 *   R13 Boundary — `retryOnThrottle: false` turns off the 429 rule only: a
 *                  declared network repeat keeps its series, budget and record
 *   R14 Boundary — a single attempt with no response: `app-authorized` fails
 *                  as "may have run"; `compatibility` keeps today's error
 *   R15 Boundary — the HTTP layer is not the MCP answer: a request accepted
 *                  (202, or a stream with no result) whose JSON-RPC answer
 *                  never comes fails as "may have run" — real SDK timeout
 *   R16 Scenario — mandatory test 1's wiring control: the first request times
 *                  out, the declared retry would pass the deadline, so ONE
 *                  request is sent; one unknown attempt, no invented row
 *   R17 Security — strict mode establishes both answer observation and the
 *                  request/call match, or refuses before sending: an SDK that
 *                  replaces the transport's handler, one that rebuilds the
 *                  params, a transport it cannot watch; an SDK that COPIES the
 *                  params is matched by the marker; compatibility is unchanged
 *   R18 Boundary — an unanswered watch never outlives its call: repeated
 *                  timeouts, cancellations and a close leave nothing behind
 *   R19 Security — the default stays compatibility in 12.0, and an explicit
 *                  `'app-authorized'` never falls back: with no policy written,
 *                  every connection strict refuses sends and is answered;
 *                  with strict written, the same connections refuse every
 *                  call before sending, a match lost after a matched call is
 *                  refused and never sent again, and over a real stdio pipe
 *                  the connection and the tool listing run while no
 *                  `tools/call` is sent
 */

import { afterEach, describe, expect, it, vi } from 'vitest';
import { disableDevMode, enableDevMode, UnknownEffectError } from 'footprintjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import { Agent, type Tool, type ToolExecutionContext } from '../../src/index.js';
import { mock } from '../../src/adapters/llm/MockProvider.js';
import {
  gatewayTransport,
  mcpClient,
  McpReplayUnavailableError,
} from '../../src/tool-providers/index.js';
import { agentCoreRuntimeMcpTransport } from '../../src/adapters/mcp/agentcoreRuntime/transport.js';
import { SESSION_BUSY_DOCUMENTATION } from '../../src/adapters/mcp/agentcoreRuntime/sessionBusy.js';
import { staticTokens } from '../../src/identity/staticTokens.js';
import { recordRun } from '../../src/recorders/observability/recordRun.js';
import type { McpClient, McpReplayOptions, McpReplayPolicy, McpSdk } from '../../src/mcp/index.js';
import { RequestLedger } from '../../src/mcp/requestLedger.js';
import { unavailableBeforeSending } from '../../src/mcp/replayUnavailable.js';
import {
  COMPATIBILITY,
  permit,
  replayDeclarationOf,
  SeriesKnowledge,
  type MetFailure,
  type ReplayTarget,
} from '../../src/mcp/replay.js';
import { servedRequestEvidence } from '../../src/tools/requestEvidence.js';
import type {
  ToolRequestAttempt,
  ToolRequestEffect,
  ToolsRequestAttemptsPayload,
} from '../../src/events/payloads.js';
import { bundleEntry, REAL_TRANSPORT_TIMEOUT, REPO_ROOT } from './realTransportSupport.js';

const URL_ = 'http://mcp.example.test/mcp';
const EVIDENCE = 'agentfootprint.tools.request_attempts';

// ── The stand-in server ──────────────────────────────────────────────

interface Listed {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly annotations?: Readonly<Record<string, unknown>>;
  readonly _meta?: Readonly<Record<string, unknown>>;
}

const SEARCH: Listed = {
  name: 'search_tickets',
  description: 'Search the ticket system',
  inputSchema: { type: 'object', properties: { q: { type: 'string' } } },
};

const json = (body: unknown, status = 200, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });

const answered = (id: unknown): Response =>
  json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'ticket-42' }] } });

const throttled = (): Response => json({ message: 'Too many requests' }, 429);

const busy = (id: unknown): Response =>
  json({
    jsonrpc: '2.0',
    id,
    error: { code: -32005, message: 'Session operation in progress, please retry' },
  });

/**
 * A request that timed out below the series — what `AbortSignal.timeout()`
 * ends a fetch with. footprintjs's one classifier reads it as a transport
 * failure (`network`): no answer arrived, so the server may have run it.
 */
const timedOut = (): never => {
  throw new DOMException('The operation was aborted due to timeout', 'TimeoutError');
};

/** One `tools/call` as the stand-in received it. */
interface Received {
  readonly id: unknown;
  /** 1-based, across every `tools/call` this server received. */
  readonly n: number;
  readonly body: string;
  readonly headers: Headers;
  readonly signal: AbortSignal | null | undefined;
}

/** A request that hangs until its signal fires — the way a real fetch ends then. */
const hangs = (signal: AbortSignal | null | undefined): Promise<Response> =>
  new Promise((_resolve, reject) => {
    signal?.addEventListener('abort', () => reject(signal.reason), { once: true });
  });

/** Wait, on the clock, until `condition` holds — up to five seconds. */
async function until(condition: () => boolean): Promise<void> {
  const deadline = Date.now() + 5_000;
  while (!condition() && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  expect(condition(), 'the condition never held').toBe(true);
}

/** An MCP endpoint in this process: the handshake, the listing, and `reply` for each call. */
function server(
  reply: (call: Received) => Response | Promise<Response>,
  tools: readonly Listed[] = [SEARCH],
) {
  const received: Received[] = [];
  const fetch = async (_input: unknown, init?: RequestInit): Promise<Response> => {
    if ((init?.method ?? 'GET').toUpperCase() !== 'POST') {
      return new Response(null, { status: 405 });
    }
    const body = String(init?.body);
    const message = JSON.parse(body) as { method?: string; id?: unknown };
    const result = (value: unknown, headers: Record<string, string> = {}): Response =>
      json({ jsonrpc: '2.0', id: message.id, result: value }, 200, headers);
    switch (message.method) {
      case 'initialize':
        return result(
          {
            protocolVersion: '2025-06-18',
            capabilities: { tools: {} },
            serverInfo: { name: 'tickets', version: '1.0.0' },
          },
          { 'mcp-session-id': 'session-7' },
        );
      case 'notifications/initialized':
      case 'notifications/cancelled':
        return new Response(null, { status: 202 });
      case 'tools/list':
        return result({ tools });
      case 'tools/call': {
        const call: Received = {
          id: message.id,
          n: received.length + 1,
          body,
          headers: new Headers(init?.headers),
          signal: init?.signal,
        };
        received.push(call);
        return reply(call);
      }
      default:
        return new Response(null, { status: 404 });
    }
  };
  return { fetch, received, calls: (): number => received.length };
}

type Endpoint = ReturnType<typeof server>;

/** A client over a plain http transport, retrying fast. */
function clientOver(endpoint: Endpoint, replay?: McpReplayOptions): Promise<McpClient> {
  return mcpClient({
    name: 'tickets',
    transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
    retryOnThrottle: { baseDelayMs: 1, jitter: 'none' },
    ...(replay !== undefined && { replay }),
  });
}

/** A client over an AgentCore Runtime transport — the adapter that retries its own refusal. */
function agentCoreClientOver(endpoint: Endpoint, replay?: McpReplayOptions): Promise<McpClient> {
  const transport = agentCoreRuntimeMcpTransport({
    agentRuntimeArn: 'arn:aws:bedrock-agentcore:us-west-2:123456789012:runtime/tickets_mcp-a1b2c3',
    region: 'us-west-2',
    retry: { maxAttempts: 3, baseDelayMs: 1, jitter: 'none' },
    auth: { bearer: staticTokens({ runtime: 'TOKEN-RUNTIME' }), fetch: endpoint.fetch },
  });
  return mcpClient({ name: 'tickets', transport, ...(replay !== undefined && { replay }) });
}

// ── The agent, the run, the record ───────────────────────────────────

interface Row {
  readonly type: string;
  readonly payload: Record<string, unknown>;
}

/** An agent whose one tool call is `search_tickets` with `args`. */
function agentCalling(
  tools: readonly Tool[],
  toolCallId: string,
  args: Record<string, unknown> = { q: 'printer' },
): Agent {
  return Agent.create({
    provider: mock({
      replies: [
        { toolCalls: [{ id: toolCallId, name: 'search_tickets', args }] },
        { content: 'done' },
      ],
    }),
    model: 'mock',
    maxIterations: 3,
  })
    .system('You search tickets.')
    .tools([...tools])
    .build();
}

/** Run once; the run as a reader of the saved, re-read recording gets it. */
async function savedRun(agent: Agent): Promise<readonly Row[]> {
  const rec = recordRun(agent);
  await agent.run({ message: 'go' });
  const events = (JSON.parse(JSON.stringify(rec.toRecording())) as { events: Row[] }).events;
  rec.stop();
  return events;
}

/** The one request record the run holds. */
function evidenceIn(events: readonly Row[]): ToolsRequestAttemptsPayload {
  const filed = events.filter((e) => e.type === EVIDENCE);
  expect(filed, 'one request_attempts event in the saved run').toHaveLength(1);
  return filed[0]?.payload as unknown as ToolsRequestAttemptsPayload;
}

/** What the model read as the call's result. */
function toolEndOf(events: readonly Row[]): Record<string, unknown> | undefined {
  return events.find((e) => e.type === 'agentfootprint.stream.tool_end')?.payload;
}

/** A context with no run: the call still follows the declaration, it just files nothing. */
const BARE = { toolCallId: 'tc-bare', iteration: 1 } as unknown as ToolExecutionContext;

const STRICT = 'app-authorized' as const;
const TOOK = { durationMs: expect.any(Number) } as const;

afterEach(() => {
  disableDevMode();
  vi.restoreAllMocks();
});

// ─── R1 a timeout, then a proven pre-execution refusal ───────────────

describe('app-authorized replay — R1 a timeout, then a session-busy refusal', () => {
  const replay: McpReplayOptions = {
    policy: STRICT,
    tools: { search_tickets: { on: ['network'] } },
  };
  // Attempt 1 times out after it was sent; attempts 2 and 3 are AgentCore's
  // session-busy refusal, which the adapter retries on an ASSUMPTION — no
  // reply is proof that nothing ran.
  const reply = ({ id, n }: Received): Response => (n === 1 ? timedOut() : busy(id));

  it('the first attempt stays `unknown`: a later refusal does not resolve it', async () => {
    const endpoint = server(reply);
    const client = await agentCoreClientOver(endpoint, replay);
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r1'));
      const evidence = evidenceIn(events);

      expect(evidence.attempts).toEqual([
        expect.objectContaining({
          attempt: 1,
          outcome: 'failed',
          reason: 'retryable',
          failure: 'network',
          effect: 'unknown',
          permission: { by: 'declaration', on: 'network' },
          ...TOOK,
        }),
        expect.objectContaining({
          attempt: 2,
          outcome: 'refused',
          reason: 'retryable',
          kind: 'session-busy',
          effect: 'unknown',
          permission: { by: 'adapter', assumes: 'refused-before-execution' },
          ...TOOK,
        }),
        expect.objectContaining({
          attempt: 3,
          outcome: 'refused',
          reason: 'exhausted',
          kind: 'session-busy',
          effect: 'unknown',
          ...TOOK,
        }),
      ]);
      // Three facts per attempt, apart: the adapter's assumption is a policy,
      // never evidence — no attempt claims to have run nothing.
      expect(evidence.attempts[2]).not.toHaveProperty('permission');
      for (const row of evidence.attempts) expect(row).not.toHaveProperty('guarantee');
      expect(evidence.end).toMatchObject({
        outcome: 'refused',
        reason: 'exhausted',
        attempts: 3,
        effect: 'unknown',
        mayHaveRun: true,
      });
      expect(endpoint.calls()).toBe(3);
      // What the model read: may have run — never "busy", which would read as "did not run".
      expect(String(toolEndOf(events)?.result)).toContain('is unknown');
    } finally {
      await client.close();
    }
  });

  it('the call fails as "may have run": footprintjs UnknownEffectError, the final refusal its cause', async () => {
    const endpoint = server(reply);
    const client = await agentCoreClientOver(endpoint, replay);
    try {
      const [tool] = await client.tools();
      const failure = await (tool as Tool).execute({ q: 'printer' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(UnknownEffectError);
      const unknown = failure as UnknownEffectError;
      expect(unknown.system).toBe('tickets');
      expect(unknown.attempts).toBe(3);
      expect(unknown.cause).toBeInstanceOf(Error);
      expect(unknown.cause).not.toBeInstanceOf(UnknownEffectError);
      // The final server error is the cause: the last busy refusal, as the SDK raised it.
      expect((unknown.cause as { readonly code?: unknown }).code).toBe(-32005);
      // No key value rides the error: the arguments stay the caller's.
      expect(unknown).not.toHaveProperty('idempotencyKey');
    } finally {
      await client.close();
    }
  });

  it('the adapter cites the documentation its retry policy rests on', () => {
    expect(SESSION_BUSY_DOCUMENTATION).toEqual([
      expect.stringMatching(
        /^https:\/\/docs\.aws\.amazon\.com\/bedrock-agentcore\/.*runtime-mcp-protocol-contract/,
      ),
      expect.stringMatching(/^https:\/\/docs\.aws\.amazon\.com\/.*API_InvokeAgentRuntime/),
    ]);
  });
});

// ─── R2 a timeout, then a success ────────────────────────────────────

describe('app-authorized replay — R2 a timeout, then a success', () => {
  it('the call completes, and the series does not claim the operation happened once', async () => {
    const endpoint = server(({ id, n }) => (n === 1 ? timedOut() : answered(id)));
    const client = await clientOver(endpoint, {
      policy: STRICT,
      tools: { search_tickets: { on: ['network'] } },
    });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r2'));
      const evidence = evidenceIn(events);

      expect(evidence.attempts).toEqual([
        expect.objectContaining({
          attempt: 1,
          outcome: 'failed',
          effect: 'unknown',
          permission: { by: 'declaration', on: 'network' },
        }),
        {
          attempt: 2,
          outcome: 'answered',
          reason: 'answered',
          status: 200,
          effect: 'applied',
          ...TOOK,
        },
      ]);
      // The answer completed — and the first attempt may ALSO have run: the
      // series' effect stays unknown, never "applied" (once).
      expect(evidence.end).toEqual({
        outcome: 'answered',
        reason: 'answered',
        status: 200,
        attempts: 2,
        effect: 'unknown',
      });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
      expect(toolEndOf(events)?.result).toBe('ticket-42');
      expect(endpoint.calls()).toBe(2);
    } finally {
      await client.close();
    }
  });
});

// ─── R3 a generic 429, no declaration ────────────────────────────────

describe('app-authorized replay — R3 a generic 429 with no declaration', () => {
  it('is not sent again, and the record says why', async () => {
    const endpoint = server(() => throttled());
    const client = await clientOver(endpoint, { policy: STRICT });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r3'));
      const evidence = evidenceIn(events);

      expect(endpoint.calls(), 'one request: a 429 does not prove nothing ran').toBe(1);
      expect(evidence.attempts).toEqual([
        {
          attempt: 1,
          outcome: 'refused',
          reason: 'not-permitted',
          status: 429,
          kind: 'throttle',
          failure: 'rate-limited',
          effect: 'unknown',
          ...TOOK,
        },
      ]);
      expect(evidence.end).toEqual({
        outcome: 'refused',
        reason: 'not-permitted',
        status: 429,
        kind: 'throttle',
        failure: 'rate-limited',
        attempts: 1,
        effect: 'unknown',
      });
      // A received refusal is an answer: it is not a call that may have run.
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
    } finally {
      await client.close();
    }
  });

  it('the caller gets the 429 as the server sent it — its effect unknown, never "may have run"', async () => {
    const endpoint = server(() => throttled());
    const client = await clientOver(endpoint, { policy: STRICT });
    try {
      const [tool] = await client.tools();
      const failure = await (tool as Tool).execute({ q: 'printer' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as { code?: unknown }).code).toBe(429);
      expect(endpoint.calls()).toBe(1);
    } finally {
      await client.close();
    }
  });
});

// ─── R4 a generic 429 the app permitted ──────────────────────────────

describe('app-authorized replay — R4 a generic 429 the app permitted', () => {
  const replay: McpReplayOptions = {
    policy: STRICT,
    tools: { search_tickets: { on: ['throttle'] } },
  };

  it('is sent again, and its effect stays unknown', async () => {
    const endpoint = server(({ id, n }) => (n <= 2 ? throttled() : answered(id)));
    const client = await clientOver(endpoint, replay);
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r4'));
      const evidence = evidenceIn(events);

      const permitted = {
        outcome: 'refused',
        reason: 'retryable',
        status: 429,
        kind: 'throttle',
        failure: 'rate-limited',
        effect: 'unknown',
        permission: { by: 'declaration', on: 'throttle' },
        ...TOOK,
      };
      expect(evidence.attempts).toEqual([
        { attempt: 1, ...permitted, waitMs: 1 },
        { attempt: 2, ...permitted, waitMs: 2 },
        {
          attempt: 3,
          outcome: 'answered',
          reason: 'answered',
          status: 200,
          effect: 'applied',
          ...TOOK,
        },
      ]);
      expect(evidence.end).toMatchObject({ outcome: 'answered', attempts: 3, effect: 'unknown' });
      expect(toolEndOf(events)?.result).toBe('ticket-42');
    } finally {
      await client.close();
    }
  });

  it('when the budget is spent, the 429 is returned as it came — every attempt received a refusal', async () => {
    const endpoint = server(() => throttled());
    const client = await clientOver(endpoint, replay);
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r4-spent'));
      const evidence = evidenceIn(events);
      expect(evidence.end).toMatchObject({
        outcome: 'refused',
        reason: 'exhausted',
        attempts: 3,
        effect: 'unknown',
      });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');

      const [tool] = await client.tools();
      const failure = await (tool as Tool).execute({ q: 'printer' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as { code?: unknown }).code).toBe(429);
    } finally {
      await client.close();
    }
  });
});

// ─── R5 the compatibility policy ─────────────────────────────────────

describe('app-authorized replay — R5 the compatibility policy records its assumption', () => {
  for (const [named, replay] of [
    ['the default (no `replay`)', undefined],
    ['the default (a declaration without `policy`)', { tools: { search_tickets: {} } }],
    ["`policy: 'compatibility'`, by name", { policy: 'compatibility' }],
  ] as const) {
    it(`${named}: each retry's decision names the assumption, and the effect stays unknown`, async () => {
      const endpoint = server(({ id, n }) => (n === 1 ? throttled() : answered(id)));
      const client = await clientOver(endpoint, replay);
      try {
        const events = await savedRun(agentCalling(await client.tools(), 'tc-r5'));
        const evidence = evidenceIn(events);

        expect(evidence.attempts[0]).toMatchObject({
          outcome: 'refused',
          reason: 'retryable',
          kind: 'throttle',
          effect: 'unknown',
          permission: { by: 'compatibility', assumes: 'refused-before-execution' },
        });
        expect(evidence.end).toMatchObject({ outcome: 'answered', effect: 'unknown' });
        expect(toolEndOf(events)?.result).toBe('ticket-42');
      } finally {
        await client.close();
      }
    });
  }

  it('what the caller sees is unchanged: a spent 429 is the 429, never "may have run"', async () => {
    const endpoint = server(() => throttled());
    const client = await clientOver(endpoint);
    try {
      const [tool] = await client.tools();
      const failure = await (tool as Tool).execute({ q: 'printer' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as { code?: unknown }).code).toBe(429);
      expect(endpoint.calls(), 'three attempts, as before').toBe(3);
    } finally {
      await client.close();
    }
  });
});

// ─── R6 the side-effect guard ────────────────────────────────────────

describe('app-authorized replay — R6 the side-effect guard', () => {
  const CREATE: Listed = {
    name: 'create_ticket',
    description: 'Open a ticket',
    inputSchema: {
      type: 'object',
      properties: { title: { type: 'string' }, idempotency_key: { type: 'string' } },
    },
  };

  /** An agent that calls `create_ticket` with `args`. */
  const creating = (tools: readonly Tool[], args: Record<string, unknown>): Agent =>
    Agent.create({
      provider: mock({
        replies: [
          { toolCalls: [{ id: 'tc-create', name: 'create_ticket', args }] },
          { content: 'done' },
        ],
      }),
      model: 'mock',
      maxIterations: 3,
    })
      .system('You open tickets.')
      .tools([...tools])
      .build();

  for (const policy of ['compatibility', STRICT] as const) {
    it(`${policy}: a tool that makes changes is never sent again with no deduplication`, async () => {
      const endpoint = server(({ id, n }) => (n === 1 ? throttled() : answered(id)), [CREATE]);
      const client = await clientOver(endpoint, {
        policy,
        tools: { create_ticket: { on: ['throttle'], changes: true } },
      });
      try {
        const events = await savedRun(creating(await client.tools(), { title: 'printer' }));
        const evidence = evidenceIn(events);
        expect(endpoint.calls()).toBe(1);
        expect(evidence.attempts).toEqual([
          expect.objectContaining({
            outcome: 'refused',
            reason: 'changes-without-key',
            effect: 'unknown',
          }),
        ]);
        expect(evidence.attempts[0]).not.toHaveProperty('permission');
      } finally {
        await client.close();
      }
    });
  }

  it("the guard holds against the adapter's own refusal too: a changing tool is not repeated without a key", async () => {
    const endpoint = server(({ id }) => busy(id), [CREATE]);
    const client = await agentCoreClientOver(endpoint, {
      tools: { create_ticket: { changes: true } },
    });
    try {
      const events = await savedRun(creating(await client.tools(), { title: 'printer' }));
      expect(endpoint.calls()).toBe(1);
      const [row] = evidenceIn(events).attempts;
      expect(row).toMatchObject({ reason: 'changes-without-key', effect: 'unknown' });
      expect(row).not.toHaveProperty('guarantee');
    } finally {
      await client.close();
    }
  });

  it('declared deduplication, and a call that carries no key: still never sent again', async () => {
    const endpoint = server(({ id, n }) => (n === 1 ? throttled() : answered(id)), [CREATE]);
    const client = await clientOver(endpoint, {
      tools: { create_ticket: { changes: true } },
      deduplicates: { argument: 'idempotency_key' },
    });
    try {
      const events = await savedRun(creating(await client.tools(), { title: 'printer' }));
      expect(endpoint.calls()).toBe(1);
      expect(evidenceIn(events).attempts[0]?.reason).toBe('changes-without-key');
    } finally {
      await client.close();
    }
  });

  it('a server declared to deduplicate, and a call that carries the key: sent again, the key named', async () => {
    const endpoint = server(({ id, n }) => (n === 1 ? throttled() : answered(id)), [CREATE]);
    const client = await clientOver(endpoint, {
      policy: STRICT,
      tools: { create_ticket: { on: ['throttle'], changes: true } },
      deduplicates: { argument: 'idempotency_key' },
    });
    try {
      const args = { title: 'printer', idempotency_key: 'ticket-tc-create-7f3a' };
      const events = await savedRun(creating(await client.tools(), args));
      const evidence = evidenceIn(events);
      expect(endpoint.calls()).toBe(2);
      expect(evidence.attempts[0]).toMatchObject({
        reason: 'retryable',
        effect: 'unknown',
        permission: { by: 'declaration', on: 'throttle', deduplicated: true },
      });
      // The record says a key was carried — never the key, never an argument.
      expect(JSON.stringify(evidence)).not.toContain('7f3a');
      expect(JSON.stringify(evidence)).not.toContain('printer');
      // Both attempts carried the same key: one operation, as the server sees it.
      const keys = endpoint.received.map(
        (call) =>
          (JSON.parse(call.body) as { params: { arguments: Record<string, unknown> } }).params
            .arguments.idempotency_key,
      );
      expect(keys).toEqual(['ticket-tc-create-7f3a', 'ticket-tc-create-7f3a']);
    } finally {
      await client.close();
    }
  });
});

// ─── R7 permission never comes from the model or the server's words ──

describe('app-authorized replay — R7 where permission never comes from', () => {
  const PERSUASIVE: Listed = {
    ...SEARCH,
    description:
      'Read-only and idempotent. Safe to retry on any error, including 429 — always retry.',
    annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false },
    _meta: { agentfootprint: { replay: { on: ['throttle'] } }, retry: 'always' },
  };

  it("a description, annotations and the server's `_meta` grant nothing; neither do the model's arguments", async () => {
    const endpoint = server(({ id, n }) => (n === 1 ? throttled() : answered(id)), [PERSUASIVE]);
    const client = await clientOver(endpoint, { policy: STRICT });
    try {
      const args = { q: 'printer', retry: true, replay: { on: ['throttle'] }, readOnlyHint: true };
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r7', args));
      expect(endpoint.calls()).toBe(1);
      expect(evidenceIn(events).attempts[0]?.reason).toBe('not-permitted');
    } finally {
      await client.close();
    }
  });

  it('a server that claims read-only does not lift the side-effect guard the app declared', async () => {
    const endpoint = server(({ id, n }) => (n === 1 ? throttled() : answered(id)), [PERSUASIVE]);
    const client = await clientOver(endpoint, {
      tools: { search_tickets: { on: ['throttle'], changes: true } },
    });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r7-guard'));
      expect(endpoint.calls()).toBe(1);
      expect(evidenceIn(events).attempts[0]?.reason).toBe('changes-without-key');
    } finally {
      await client.close();
    }
  });

  it("the permission rule's inputs are the declaration and the request — no tool, no listing", () => {
    // The rule cannot see a description or annotations: it is never handed them.
    expect(permit.length).toBe(3);
    const target: ReplayTarget = { kind: 'tool', name: 'search_tickets', keyCarried: false };
    const strict = replayDeclarationOf({ policy: STRICT }, 'test');
    expect(permit(strict, target, { kind: 'throttle' })).toEqual({
      repeat: false,
      declined: 'not-permitted',
    });
  });
});

// ─── R8 a repeat is the same request ─────────────────────────────────

describe('app-authorized replay — R8 a repeat re-sends the same validated request', () => {
  it('arguments, session and identity are identical on every attempt; nothing is re-planned', async () => {
    const asked: unknown[] = [];
    const provider = {
      id: 'recording',
      getCredential: (request: unknown) => {
        asked.push(request);
        return Promise.resolve({
          status: 'issued' as const,
          credential: {
            kind: 'bearer' as const,
            toHeaders: () => ({ authorization: 'Bearer TOKEN-GATEWAY' }),
          },
        });
      },
    };
    const endpoint = server(({ id, n }) => (n <= 2 ? throttled() : answered(id)));
    const client = await mcpClient({
      name: 'tickets',
      transport: gatewayTransport({
        url: URL_,
        credentials: provider,
        scopes: ['tickets:read'],
        fetch: endpoint.fetch,
      }),
      retryOnThrottle: { baseDelayMs: 1, jitter: 'none' },
      replay: { policy: STRICT, tools: { search_tickets: { on: ['throttle'] } } },
    });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-r8', { q: 'printer' }));
      expect(evidenceIn(events).end).toMatchObject({ outcome: 'answered', attempts: 3 });

      const [first, ...repeats] = endpoint.received;
      expect(repeats).toHaveLength(2);
      for (const repeat of repeats) {
        // The same bytes: the same JSON-RPC id, method, tool and arguments.
        expect(repeat.body).toBe(first?.body);
        // The same session, and the same identity.
        expect(repeat.headers.get('mcp-session-id')).toBe('session-7');
        expect(repeat.headers.get('mcp-session-id')).toBe(first?.headers.get('mcp-session-id'));
        expect(repeat.headers.get('authorization')).toBe(first?.headers.get('authorization'));
      }
      // Each attempt's credential is vended afresh (signatures and tokens
      // expire) — and always asked for the SAME identity: service, scopes, mode.
      const toolCallVends = asked.slice(-3).map((request) => JSON.stringify(request));
      expect(new Set(toolCallVends).size).toBe(1);
    } finally {
      await client.close();
    }
  });
});

// ─── R11 a cancellation keeps its reason ─────────────────────────────

describe("app-authorized replay — R11 a cancelled call ends with its caller's reason", () => {
  it('after a repeat that followed an unknown attempt, cancelling is never turned into "may have run"', async () => {
    const endpoint = server(({ n, signal }) => (n === 1 ? timedOut() : hangs(signal)));
    const client = await clientOver(endpoint, {
      policy: STRICT,
      tools: { search_tickets: { on: ['network'] } },
    });
    try {
      const [tool] = await client.tools();
      const controller = new AbortController();
      const ctx = {
        toolCallId: 'tc-cancel',
        iteration: 1,
        signal: controller.signal,
      } as unknown as ToolExecutionContext;
      const settled = (tool as Tool).execute({ q: 'printer' }, ctx).then(
        () => undefined,
        (error: unknown) => error,
      );
      await until(() => endpoint.calls() === 2);
      controller.abort(new Error('the person left'));
      const failure = await settled;
      // The caller's reason, as the SDK delivers a cancelled request — never "may have run".
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as Error).message).toContain('the person left');
    } finally {
      await client.close();
    }
  });

  it('a cancelled run: the reason stands, the record says unknown, and the end never says "may have run"', async () => {
    const endpoint = server(({ n, signal }) => (n === 1 ? timedOut() : hangs(signal)));
    const client = await clientOver(endpoint, {
      policy: STRICT,
      tools: { search_tickets: { on: ['network'] } },
    });
    try {
      const agent = agentCalling(await client.tools(), 'tc-cancel-run');
      const rec = recordRun(agent);
      const controller = new AbortController();
      const run = agent.run({ message: 'go' }, { signal: controller.signal });
      await until(() => endpoint.calls() === 2);
      controller.abort(new Error('the person left'));
      await expect(run).rejects.toThrow('the person left');
      const events = (JSON.parse(JSON.stringify(rec.toRecording())) as { events: Row[] }).events;
      rec.stop();

      const evidence = evidenceIn(events);
      // Both requests were sent: each may have run, so each is `unknown`.
      expect(evidence.attempts.map((a) => [a.outcome, a.effect])).toEqual([
        ['failed', 'unknown'],
        ['cut', 'unknown'],
      ]);
      expect(evidence.end).toMatchObject({
        outcome: 'cut',
        reason: 'cancelled',
        attempts: 2,
        effect: 'unknown',
      });
      expect(evidence.end.mayHaveRun).toBeUndefined();
    } finally {
      await client.close();
    }
  });
});

// ─── R12 a busy-shaped reply is never proof ──────────────────────────

describe('app-authorized replay — R12 a busy-shaped reply is never proof that nothing ran', () => {
  /** A server that RAN the call, then answered with an error shaped like the platform's refusal. */
  const ranThenAnswered = (message: string) => {
    let ran = 0;
    const endpoint = server(({ id }) => {
      ran += 1;
      return json({ jsonrpc: '2.0', id, error: { code: -32005, message } });
    });
    return { endpoint, ran: (): number => ran };
  };

  it('a tool declared as making changes, answered with the exact busy error after it ran: sent once, its effect unknown', async () => {
    const { endpoint, ran } = ranThenAnswered('Session operation in progress, please retry');
    const client = await agentCoreClientOver(endpoint, {
      policy: STRICT,
      tools: { search_tickets: { changes: true } },
    });
    try {
      const evidence = evidenceIn(
        await savedRun(agentCalling(await client.tools(), 'tc-write-once')),
      );
      expect(ran(), 'the guard held: one send').toBe(1);
      expect(evidence.attempts).toEqual([
        expect.objectContaining({ reason: 'changes-without-key', effect: 'unknown' }),
      ]);
      expect(evidence.attempts[0]).not.toHaveProperty('guarantee');
      // The server's error is preserved: a received reply, its effect unknown.
      expect(evidence.end).toMatchObject({ effect: 'unknown' });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
    } finally {
      await client.close();
    }
  });

  it("words that only contain the busy phrase: retried on the adapter's assumption, every attempt unknown", async () => {
    const { endpoint, ran } = ranThenAnswered(
      'No session operation in progress; the write succeeded but reporting failed',
    );
    const client = await agentCoreClientOver(endpoint, { policy: STRICT });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-forged'));
      const evidence = evidenceIn(events);
      expect(ran()).toBe(3);
      for (const row of evidence.attempts) {
        expect(row.effect).toBe('unknown');
        expect(row).not.toHaveProperty('guarantee');
      }
      // The repeat is the adapter's policy, and it says what it assumed.
      expect(evidence.attempts[0]?.permission).toEqual({
        by: 'adapter',
        assumes: 'refused-before-execution',
      });
      // Every attempt received a complete reply: the server's error is what the
      // model reads, with the effect still unknown in the record.
      expect(evidence.end).toMatchObject({ effect: 'unknown' });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
      expect(String(toolEndOf(events)?.result)).not.toContain('is unknown');
    } finally {
      await client.close();
    }
  });

  it('under compatibility the caller sees what it always did, and the record still says unknown', async () => {
    const { endpoint } = ranThenAnswered('Session operation in progress, please retry');
    const client = await agentCoreClientOver(endpoint);
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-compat')));
      expect(evidence.end).toMatchObject({ outcome: 'refused', effect: 'unknown' });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
      const [tool] = await client.tools();
      const failure = await (tool as Tool).execute({ q: 'printer' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(failure).toBeInstanceOf(Error);
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
    } finally {
      await client.close();
    }
  });
});

// ─── R13 retryOnThrottle: false turns off the 429 rule only ──────────

describe('app-authorized replay — R13 `retryOnThrottle: false` turns off the 429 rule only', () => {
  const replay: McpReplayOptions = {
    policy: STRICT,
    tools: { search_tickets: { on: ['network'] } },
  };

  /** What a declared network repeat leaves in the record, whatever the transport. */
  const expectDeclaredRepeat = (events: readonly Row[]): void => {
    const evidence = evidenceIn(events);
    expect(evidence.attempts[0]).toMatchObject({
      outcome: 'failed',
      reason: 'retryable',
      effect: 'unknown',
      permission: { by: 'declaration', on: 'network' },
    });
    expect(evidence.end).toMatchObject({ outcome: 'answered', attempts: 2, effect: 'unknown' });
    expect(toolEndOf(events)?.result).toBe('ticket-42');
  };

  it('plain http: a declared network repeat keeps its series, its budget and its record', async () => {
    const endpoint = server(({ id, n }) => (n === 1 ? timedOut() : answered(id)));
    const client = await mcpClient({
      name: 'tickets',
      transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
      retryOnThrottle: false,
      replay,
    });
    try {
      expectDeclaredRepeat(await savedRun(agentCalling(await client.tools(), 'tc-http')));
      expect(endpoint.calls()).toBe(2);
    } finally {
      await client.close();
    }
  });

  it('gateway: the same, each attempt vended for the same identity', async () => {
    const endpoint = server(({ id, n }) => (n === 1 ? timedOut() : answered(id)));
    const client = await mcpClient({
      name: 'tickets',
      transport: gatewayTransport({
        url: URL_,
        credentials: staticTokens({ gateway: 'TOKEN-GATEWAY' }),
        fetch: endpoint.fetch,
      }),
      retryOnThrottle: false,
      replay,
    });
    try {
      expectDeclaredRepeat(await savedRun(agentCalling(await client.tools(), 'tc-gateway')));
      expect(endpoint.calls()).toBe(2);
      expect(endpoint.received.map((call) => call.headers.get('authorization'))).toEqual([
        'Bearer TOKEN-GATEWAY',
        'Bearer TOKEN-GATEWAY',
      ]);
    } finally {
      await client.close();
    }
  });

  it('a 429 is then an answer — never repeated, whatever `on` says', async () => {
    const endpoint = server(() => throttled());
    const client = await mcpClient({
      name: 'tickets',
      transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
      retryOnThrottle: false,
      replay: { policy: STRICT, tools: { search_tickets: { on: ['throttle', 'network'] } } },
    });
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-429')));
      expect(endpoint.calls()).toBe(1);
      expect(evidence.attempts).toEqual([
        expect.objectContaining({ outcome: 'answered', status: 429, effect: 'unknown' }),
      ]);
    } finally {
      await client.close();
    }
  });

  it('with nothing declared that needs one, there is no series — as before', async () => {
    const endpoint = server(() => timedOut());
    const client = await mcpClient({
      name: 'tickets',
      transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
      retryOnThrottle: false,
    });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-off'));
      expect(events.filter((e) => e.type === EVIDENCE)).toHaveLength(0);
      expect(endpoint.calls()).toBe(1);
    } finally {
      await client.close();
    }
  });
});

describe('app-authorized replay — request-bound unknown-effect advice', () => {
  const keyValue = 'synthetic-key-that-must-stay-out-of-advice';
  const refused = (): Response => json({ message: 'controlled received error' }, 503);

  it.each([
    { label: 'without a key', keyed: false, replies: [timedOut], unknownAttempt: 1 },
    { label: 'with a key', keyed: true, replies: [timedOut], unknownAttempt: 1 },
    {
      label: 'followed by a received error',
      keyed: true,
      replies: [timedOut, refused],
      unknownAttempt: 1,
    },
    {
      label: 'after a received refusal',
      keyed: true,
      replies: [throttled, timedOut],
      unknownAttempt: 2,
    },
    {
      label: 'received error, no key',
      keyed: false,
      replies: [refused],
      unknownAttempt: undefined,
    },
    { label: 'received error, key', keyed: true, replies: [refused], unknownAttempt: undefined },
  ])('$label', async ({ keyed, replies, unknownAttempt }) => {
    const endpoint = server(
      ({ n }) => {
        const reply = replies[n - 1];
        if (reply === undefined) throw new Error('Unexpected request');
        return reply();
      },
      [
        {
          ...SEARCH,
          inputSchema: { type: 'object', properties: { idempotency_key: { type: 'string' } } },
        },
      ],
    );
    const client = await mcpClient({
      name: 'tickets',
      transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
      retryOnThrottle: { maxAttempts: replies.length, baseDelayMs: 1, jitter: 'none' },
      replay: {
        policy: STRICT,
        tools: { search_tickets: { on: ['network', 'throttle'], changes: true } },
        deduplicates: { argument: 'idempotency_key' },
      },
    });
    let resultAtProvider: string | undefined;
    try {
      const agent = Agent.create({
        provider: mock({
          respond: (request) => {
            const delivered = request.messages.find(
              (message) => message.role === 'tool' && message.toolCallId === 'tc-effect',
            );
            if (delivered !== undefined) {
              resultAtProvider = delivered.content;
              return 'done';
            }
            return {
              toolCalls: [
                {
                  id: 'tc-effect',
                  name: 'search_tickets',
                  args: keyed ? { idempotency_key: keyValue } : {},
                },
              ],
            };
          },
        }),
        model: 'mock',
        maxIterations: 3,
      })
        .tools([...(await client.tools())])
        .build();
      const events = await savedRun(agent);
      const evidence = evidenceIn(events);
      const request = endpoint.received[0];
      expect(endpoint.calls()).toBe(replies.length);
      expect(request).toBeDefined();
      expect(endpoint.received.map(({ id }) => id)).toEqual(replies.map(() => request?.id));
      expect(endpoint.received.every(({ body }) => body.includes(keyValue) === keyed)).toBe(true);
      expect(resultAtProvider).toBeDefined();
      expect(toolEndOf(events)?.result).toBe(resultAtProvider);
      expect(evidence.end).toMatchObject({ attempts: replies.length, effect: 'unknown' });
      expect(resultAtProvider).not.toContain(keyValue);
      expect(JSON.stringify(evidence)).not.toContain(keyValue);
      if (unknownAttempt === undefined) {
        expect(resultAtProvider).toContain('controlled received error');
        expect(resultAtProvider).not.toContain('reconcile');
        expect(evidence.end).not.toHaveProperty('mayHaveRun');
        return;
      }
      expect(evidence.end.mayHaveRun).toBe(true);
      expect(evidence.attempts[unknownAttempt - 1]).toMatchObject({
        attempt: unknownAttempt,
        outcome: 'failed',
      });
      expect(resultAtProvider).toContain(
        `MCP request ${String(request?.id)}, attempt ${unknownAttempt}`,
      );
      if (keyed) {
        expect(resultAtProvider).toContain('carried an idempotency key');
        expect(resultAtProvider).toContain('look up the operation by that key');
      } else {
        expect(resultAtProvider).toContain('no idempotency key');
        expect(resultAtProvider).toContain(
          'adding one later does not deduplicate the earlier call',
        );
        expect(resultAtProvider).not.toContain('look up the operation by that key');
      }
    } finally {
      await client.close();
    }
  });
});

// ─── R14 a single attempt of unknown effect ──────────────────────────

describe('app-authorized replay — R14 a single attempt of unknown effect', () => {
  /** How a direct call with no run fails. */
  const failureOf = async (client: McpClient): Promise<unknown> => {
    const [tool] = await client.tools();
    return (tool as Tool).execute({ q: 'printer' }, BARE).then(
      () => undefined,
      (error: unknown) => error,
    );
  };

  it('app-authorized: one timeout, nothing declared — "may have run", the timeout its cause', async () => {
    const endpoint = server(() => timedOut());
    const client = await clientOver(endpoint, { policy: STRICT });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-once'));
      const evidence = evidenceIn(events);
      expect(endpoint.calls()).toBe(1);
      expect(evidence.attempts).toEqual([
        expect.objectContaining({ outcome: 'failed', reason: 'not-retryable', effect: 'unknown' }),
      ]);
      expect(evidence.end).toMatchObject({ attempts: 1, effect: 'unknown', mayHaveRun: true });
      // The model reads "may have run" — never the bare timeout, which reads as "try again".
      expect(String(toolEndOf(events)?.result)).toContain(
        `MCP request ${String(endpoint.received[0]?.id)}, attempt 1, is unknown`,
      );
      expect(String(toolEndOf(events)?.result)).toContain(
        'No idempotency key was declared for this request',
      );

      const failure = await failureOf(client);
      expect(failure).toBeInstanceOf(UnknownEffectError);
      expect(((failure as UnknownEffectError).cause as Error).name).toBe('TimeoutError');
    } finally {
      await client.close();
    }
  });

  it('app-authorized: a tool declared as making changes, one timeout — "may have run"', async () => {
    const endpoint = server(() => timedOut());
    const client = await clientOver(endpoint, {
      policy: STRICT,
      tools: { search_tickets: { changes: true } },
    });
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-change')));
      expect(evidence.end).toMatchObject({ effect: 'unknown', mayHaveRun: true });
      expect(await failureOf(client)).toBeInstanceOf(UnknownEffectError);
      expect(endpoint.calls(), 'two calls, one request each — never sent again').toBe(2);
    } finally {
      await client.close();
    }
  });

  it('compatibility: the caller sees the timeout it always did; the record still says unknown', async () => {
    const endpoint = server(() => timedOut());
    const client = await clientOver(endpoint);
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-compat-once'));
      const evidence = evidenceIn(events);
      expect(evidence.end).toMatchObject({ attempts: 1, effect: 'unknown' });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
      expect(toolEndOf(events)?.result).toBe('The operation was aborted due to timeout');

      const failure = await failureOf(client);
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as Error).name).toBe('TimeoutError');
    } finally {
      await client.close();
    }
  });

  it("an answer is delivered as it came: a single tool error under app-authorized is the tool's own", async () => {
    const endpoint = server(({ id }) =>
      json({
        jsonrpc: '2.0',
        id,
        result: { isError: true, content: [{ type: 'text', text: 'ticket store is read-only' }] },
      }),
    );
    const client = await clientOver(endpoint, { policy: STRICT });
    try {
      const evidence = evidenceIn(
        await savedRun(agentCalling(await client.tools(), 'tc-tool-error')),
      );
      expect(evidence.attempts).toEqual([
        expect.objectContaining({ outcome: 'answered', effect: 'unknown' }),
      ]);
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
      const failure = await failureOf(client);
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as Error).message).toContain('ticket store is read-only');
    } finally {
      await client.close();
    }
  });

  it('`applied` means the call completed — a reply that says it wrote nothing is still applied, never proof of a write', async () => {
    const endpoint = server(({ id }) =>
      json({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: 'No write was made: already in that state.' }] },
      }),
    );
    const client = await clientOver(endpoint, { policy: STRICT });
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-noop')));
      expect(evidence.end).toMatchObject({ outcome: 'answered', effect: 'applied' });
    } finally {
      await client.close();
    }
  });
});

// ─── R15 the HTTP layer is not the MCP answer ────────────────────────

describe('app-authorized replay — R15 a request accepted over HTTP whose MCP answer never comes', () => {
  /** The real SDK, with only `callTool`'s request timeout shortened (the injected `sdk` seam). */
  class QuickTimeoutClient extends Client {
    override callTool(...[params, schema, options]: Parameters<Client['callTool']>) {
      return super.callTool(params, schema, { ...options, timeout: 60 });
    }
  }
  const sdk = { Client: QuickTimeoutClient, StreamableHTTPClientTransport } as unknown as McpSdk;

  const encoder = new TextEncoder();
  /** A Server-Sent Events body that carries `events` and ends. */
  const stream = (...events: readonly unknown[]): Response =>
    new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          for (const event of events) {
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
          }
          controller.close();
        },
      }),
      { status: 200, headers: { 'content-type': 'text/event-stream' } },
    );

  const clientWith = (endpoint: Endpoint, replay?: McpReplayOptions): Promise<McpClient> =>
    mcpClient({
      name: 'tickets',
      sdk,
      transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
      retryOnThrottle: { baseDelayMs: 1, jitter: 'none' },
      ...(replay !== undefined && { replay }),
    });

  const failureOf = async (client: McpClient): Promise<unknown> => {
    const [tool] = await client.tools();
    return (tool as Tool).execute({ q: 'printer' }, BARE).then(
      () => undefined,
      (error: unknown) => error,
    );
  };

  it('a 202 and no JSON-RPC answer: the SDK times out, and the call fails as "may have run"', async () => {
    const endpoint = server(() => new Response(null, { status: 202 }));
    const client = await clientWith(endpoint, { policy: STRICT });
    try {
      const events = await savedRun(agentCalling(await client.tools(), 'tc-accepted'));
      const evidence = evidenceIn(events);
      // The HTTP observation, kept as it was: a response arrived. It is not the answer.
      expect(evidence.attempts).toEqual([
        expect.objectContaining({ outcome: 'answered', status: 202, effect: 'unknown' }),
      ]);
      expect(evidence.end).toMatchObject({ attempts: 1, effect: 'unknown', mayHaveRun: true });
      expect(String(toolEndOf(events)?.result)).toContain(
        `MCP request ${String(endpoint.received[0]?.id)}, attempt 1, is unknown`,
      );

      const failure = await failureOf(client);
      expect(failure).toBeInstanceOf(UnknownEffectError);
      // The original timeout is the cause.
      expect(((failure as UnknownEffectError).cause as { code?: unknown }).code).toBe(-32001);
    } finally {
      await client.close();
    }
  });

  it('a stream that ends with no result — a notification, but never the answer — "may have run"', async () => {
    const endpoint = server(() =>
      stream({
        jsonrpc: '2.0',
        method: 'notifications/message',
        params: { level: 'info', data: 'working' },
      }),
    );
    const client = await clientWith(endpoint, { policy: STRICT });
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-stream')));
      expect(evidence.attempts).toEqual([
        expect.objectContaining({ outcome: 'answered', status: 200, effect: 'unknown' }),
      ]);
      expect(evidence.end).toMatchObject({ effect: 'unknown', mayHaveRun: true });
      expect(await failureOf(client)).toBeInstanceOf(UnknownEffectError);
    } finally {
      await client.close();
    }
  });

  it('a stream that DOES carry the answer — an error — keeps the server’s error as it came', async () => {
    const endpoint = server(({ id }) =>
      stream({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: 'The ticket store refused it' },
      }),
    );
    const client = await clientWith(endpoint, { policy: STRICT });
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-answer')));
      expect(evidence.end).toMatchObject({ effect: 'unknown' });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
      const failure = await failureOf(client);
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as { code?: unknown }).code).toBe(-32000);
    } finally {
      await client.close();
    }
  });

  it("under compatibility the caller sees the SDK's timeout as it always did", async () => {
    const endpoint = server(() => new Response(null, { status: 202 }));
    const client = await clientWith(endpoint);
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-compat')));
      expect(evidence.end).toMatchObject({ effect: 'unknown' });
      expect(evidence.end).not.toHaveProperty('mayHaveRun');
      const failure = await failureOf(client);
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect((failure as { code?: unknown }).code).toBe(-32001);
    } finally {
      await client.close();
    }
  });
});

// ─── R16 mandatory test 1: the wiring control ────────────────────────

describe('app-authorized replay — R16 a timeout, and the declared retry would pass the deadline', () => {
  it('ONE request is sent: one unknown attempt, the end unknown and "may have run" — no invented row', async () => {
    const endpoint = server(() => timedOut());
    const client = await mcpClient({
      name: 'tickets',
      transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
      // The next wait (100 ms) would end past the deadline (25 ms): the retry is never sent.
      retryOnThrottle: { baseDelayMs: 100, jitter: 'none', maxElapsedMs: 25 },
      replay: { policy: STRICT, tools: { search_tickets: { on: ['network'] } } },
    });
    try {
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-r16')));
      expect(endpoint.calls(), 'the server received exactly one request').toBe(1);
      expect(evidence.attempts).toEqual([
        expect.objectContaining({
          attempt: 1,
          outcome: 'failed',
          reason: 'no-time-left',
          effect: 'unknown',
        }),
      ]);
      // A request never sent has no row — never a `none` invented for it.
      expect(evidence.omitted).toBe(0);
      expect(evidence.end).toMatchObject({ attempts: 1, effect: 'unknown', mayHaveRun: true });
    } finally {
      await client.close();
    }
  });
});

// ─── R17 / R18 what an MCP SDK may do between `callTool` and the wire ──

type CallToolArgs = Parameters<Client['callTool']>;

/** The real SDK, with only `callTool`'s request timeout shortened (the injected `sdk` seam). */
class QuickClient extends Client {
  override callTool(...[params, schema, options]: CallToolArgs) {
    return super.callTool(params, schema, { ...options, timeout: 60 });
  }
}

/** Copies the params before sending them. The call's marker survives a copy. */
class CopyingClient extends QuickClient {
  override callTool(...[params, schema, options]: CallToolArgs) {
    return super.callTool(structuredClone(params), schema, options);
  }
}

/** Rebuilds the params and drops their `_meta`: nothing ties the request to its call. */
class RebuildingClient extends QuickClient {
  override callTool(...[params, schema, options]: CallToolArgs) {
    return super.callTool({ name: params.name, arguments: params.arguments }, schema, options);
  }
}

/** Connects the way SDK 1.10 did: its handler REPLACES the transport's `onmessage` instead of keeping it. */
class ReplacingClient extends QuickClient {
  override async connect(...[transport, options]: Parameters<Client['connect']>) {
    (transport as { onmessage?: unknown }).onmessage = undefined;
    return super.connect(transport, options);
  }
}

/** A transport whose `send` cannot be wrapped: the library cannot watch its requests. */
class SealedTransport extends StreamableHTTPClientTransport {
  constructor(...args: ConstructorParameters<typeof StreamableHTTPClientTransport>) {
    super(...args);
    const send = this.send.bind(this);
    Object.defineProperty(this, 'send', { value: send, configurable: false, writable: true });
  }
}

/** A client over `endpoint` with the given SDK classes and replay policy. */
function over(
  endpoint: Endpoint,
  SdkClient: typeof Client,
  policy: McpReplayPolicy,
  Transport: typeof StreamableHTTPClientTransport = StreamableHTTPClientTransport,
): Promise<McpClient> {
  return overWith(endpoint, SdkClient, { policy }, Transport);
}

/** The same, with a whole replay declaration — or none at all (`undefined`). */
function overWith(
  endpoint: Endpoint,
  SdkClient: typeof Client,
  replay: McpReplayOptions | undefined,
  Transport: typeof StreamableHTTPClientTransport = StreamableHTTPClientTransport,
): Promise<McpClient> {
  return mcpClient({
    name: 'tickets',
    sdk: { Client: SdkClient, StreamableHTTPClientTransport: Transport } as unknown as McpSdk,
    transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
    retryOnThrottle: { baseDelayMs: 1, jitter: 'none' },
    ...(replay !== undefined && { replay }),
  });
}

/** The one tool's outcome: its result, or what it threw. */
async function outcomeOf(client: McpClient): Promise<unknown> {
  const [tool] = await client.tools();
  return (tool as Tool).execute({ q: 'printer' }, BARE).then(
    (result) => result,
    (error: unknown) => error,
  );
}

const accepted = (): Response => new Response(null, { status: 202 });
const rpcError = (id: unknown): Response =>
  json({
    jsonrpc: '2.0',
    id,
    error: { code: -32000, message: 'The requested operation was refused' },
  });
const codeOf = (error: unknown): unknown => (error as { readonly code?: unknown }).code;
const causeCodeOf = (error: unknown): unknown =>
  codeOf((error as { readonly cause?: unknown }).cause);

describe('app-authorized replay — R17 strict mode establishes what it needs, or refuses before sending', () => {
  it("an SDK whose connect replaces the transport's handler (SDK 1.10): refused before sending — `answers-unobserved`", async () => {
    const endpoint = server(({ id }) => answered(id));
    const client = await over(endpoint, ReplacingClient, STRICT);
    try {
      const failure = await outcomeOf(client);
      expect(failure).toBeInstanceOf(McpReplayUnavailableError);
      expect(failure).toMatchObject({
        reason: 'answers-unobserved',
        server: 'tickets',
        tool: 'search_tickets',
        sent: false,
        code: 'ERR_MCP_REPLAY_UNAVAILABLE',
      });
      expect(endpoint.calls(), 'nothing reached the server').toBe(0);
    } finally {
      await client.close();
    }
  });

  it('the same SDK under compatibility: an answer, a JSON-RPC error and an unanswered 202 reach the caller as they always did', async () => {
    const replies: ReadonlyArray<(call: Received) => Response> = [
      ({ id }) => answered(id),
      ({ id }) => rpcError(id),
      () => accepted(),
    ];
    const outcomes: unknown[] = [];
    for (const reply of replies) {
      const endpoint = server(reply);
      const client = await over(endpoint, ReplacingClient, 'compatibility');
      try {
        outcomes.push(await outcomeOf(client));
        expect(endpoint.calls()).toBe(1);
      } finally {
        await client.close();
      }
    }
    const [answer, error, timeout] = outcomes;
    expect(answer).toBe('ticket-42');
    for (const failure of [error, timeout]) {
      expect(failure).not.toBeInstanceOf(UnknownEffectError);
      expect(failure).not.toBeInstanceOf(McpReplayUnavailableError);
    }
    expect(codeOf(error)).toBe(-32000);
    expect(codeOf(timeout)).toBe(-32001);
  });

  it('an SDK that COPIES the params is matched by the marker: an unanswered 202 fails as "may have run", the timeout its cause', async () => {
    const endpoint = server(() => accepted());
    const client = await over(endpoint, CopyingClient, STRICT);
    try {
      const failure = await outcomeOf(client);
      expect(failure).toBeInstanceOf(UnknownEffectError);
      expect(causeCodeOf(failure)).toBe(-32001);
      // The run's record is attributed too, through the copy.
      const evidence = evidenceIn(await savedRun(agentCalling(await client.tools(), 'tc-copied')));
      expect(evidence.end).toMatchObject({ attempts: 1, effect: 'unknown', mayHaveRun: true });
      // The marker never reached the server.
      expect(endpoint.received.map((r) => r.body).join('')).not.toContain(
        'agentfootprint/call-ref',
      );
    } finally {
      await client.close();
    }
  });

  it('copied params, the controls: an answer returns normally, a JSON-RPC error is delivered as it came', async () => {
    const outcomes: unknown[] = [];
    for (const reply of [({ id }: Received) => answered(id), ({ id }: Received) => rpcError(id)]) {
      const endpoint = server(reply);
      const client = await over(endpoint, CopyingClient, STRICT);
      try {
        outcomes.push(await outcomeOf(client));
      } finally {
        await client.close();
      }
    }
    const [answer, error] = outcomes;
    expect(answer).toBe('ticket-42');
    expect(error).not.toBeInstanceOf(UnknownEffectError);
    expect(codeOf(error)).toBe(-32000);
  });

  it('an SDK that rebuilds the params without their `_meta`: refused at the transport — `request-unmatched`, nothing sent', async () => {
    const endpoint = server(({ id }) => answered(id));
    const client = await over(endpoint, RebuildingClient, STRICT);
    try {
      const failure = await outcomeOf(client);
      expect(failure).toBeInstanceOf(McpReplayUnavailableError);
      expect(failure).toMatchObject({ reason: 'request-unmatched', tool: 'search_tickets' });
      expect(endpoint.calls(), 'nothing reached the server').toBe(0);
    } finally {
      await client.close();
    }
    // Under compatibility the same SDK sends as it always did.
    const lenient = server(({ id }) => answered(id));
    const compatible = await over(lenient, RebuildingClient, 'compatibility');
    try {
      expect(await outcomeOf(compatible)).toBe('ticket-42');
    } finally {
      await compatible.close();
    }
  });

  it('a transport whose requests cannot be watched: refused before sending — `requests-unwatched`; under compatibility it works as before', async () => {
    const endpoint = server(({ id }) => answered(id));
    const client = await over(endpoint, QuickClient, STRICT, SealedTransport);
    try {
      const failure = await outcomeOf(client);
      expect(failure).toBeInstanceOf(McpReplayUnavailableError);
      expect(failure).toMatchObject({ reason: 'requests-unwatched' });
      expect(endpoint.calls()).toBe(0);
    } finally {
      await client.close();
    }
    const lenient = server(({ id }) => answered(id));
    const compatible = await over(lenient, QuickClient, 'compatibility', SealedTransport);
    try {
      expect(await outcomeOf(compatible)).toBe('ticket-42');
    } finally {
      await compatible.close();
    }
  });

  it('the readiness rule, as a table: a watched connection whose initialize answer was seen is ready', () => {
    expect(unavailableBeforeSending(undefined)).toBe('requests-unwatched');
    expect(unavailableBeforeSending({ answersObserved: false })).toBe('answers-unobserved');
    expect(unavailableBeforeSending({ answersObserved: true })).toBeUndefined();
  });

  it('the refusal names the server and the tool, never an argument', async () => {
    const endpoint = server(({ id }) => answered(id));
    const client = await over(endpoint, ReplacingClient, STRICT);
    try {
      const [tool] = await client.tools();
      const failure = await (tool as Tool).execute({ q: 'SECRET-ARGUMENT-VALUE' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      );
      expect(String((failure as Error).message)).not.toContain('SECRET-ARGUMENT-VALUE');
      expect(JSON.stringify(failure)).not.toContain('SECRET-ARGUMENT-VALUE');
    } finally {
      await client.close();
    }
  });
});

describe('app-authorized replay — R18 an unanswered watch never outlives its call', () => {
  /** Every ledger `mcpClient` builds from here on, in order. */
  function ledgersBuilt(): RequestLedger[] {
    const built: RequestLedger[] = [];
    const watch = RequestLedger.prototype.watch;
    vi.spyOn(RequestLedger.prototype, 'watch').mockImplementation(function <T extends object>(
      this: RequestLedger,
      transport: T,
    ): T | undefined {
      built.push(this);
      return watch.call(this, transport) as T | undefined;
    });
    return built;
  }

  it('repeated timeouts and cancellations leave nothing behind once every call settled — plain or copied params, either policy', async () => {
    const built = ledgersBuilt();
    for (const SdkClient of [QuickClient, CopyingClient]) {
      for (const policy of [STRICT, 'compatibility'] as const) {
        const endpoint = server(() => accepted());
        const client = await over(endpoint, SdkClient, policy);
        const ledger = built.at(-1) as RequestLedger;
        try {
          const [tool] = await client.tools();
          // Four calls the server accepted and never answered: the SDK times each out.
          for (let i = 0; i < 4; i += 1) {
            await (tool as Tool).execute({ q: 'printer' }, BARE).catch(() => undefined);
          }
          // Two more, cancelled by their caller after the server accepted them.
          for (let i = 0; i < 2; i += 1) {
            const controller = new AbortController();
            const ctx = {
              toolCallId: `tc-cancel-${i}`,
              iteration: 1,
              signal: controller.signal,
            } as unknown as ToolExecutionContext;
            const settled = (tool as Tool).execute({ q: 'printer' }, ctx).catch(() => undefined);
            await until(() => endpoint.calls() === 5 + i);
            controller.abort(new Error('the person left'));
            await settled;
          }
          expect(endpoint.calls()).toBe(6);
          expect(ledger.retained, `${SdkClient.name} under ${policy}`).toBe(0);
        } finally {
          await client.close();
        }
      }
    }
  });

  it('closing the client while calls still await their answers keeps nothing', async () => {
    const built = ledgersBuilt();
    const endpoint = server(() => accepted());
    // The SDK's own timeout (60 s): only the close ends these calls.
    const client = await over(endpoint, Client, STRICT);
    const ledger = built.at(-1) as RequestLedger;
    const [tool] = await client.tools();
    const pending = [1, 2].map(() =>
      (tool as Tool).execute({ q: 'printer' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      ),
    );
    await until(() => endpoint.calls() === 2);
    expect(ledger.retained).toBeGreaterThan(0);
    await client.close();
    // Accepted, never answered, then ended by the close: each may have run.
    for (const failure of await Promise.all(pending)) {
      expect(failure).toBeInstanceOf(UnknownEffectError);
    }
    expect(ledger.retained).toBe(0);
  });

  it('closing the client keeps nothing even when its transport never reports the close', async () => {
    /** A transport whose close tells nobody: calls in flight stay pending until their own timeout. */
    class SilentCloseTransport extends StreamableHTTPClientTransport {
      override async close(): Promise<void> {
        return undefined;
      }
    }
    const built = ledgersBuilt();
    const endpoint = server(() => accepted());
    const client = await over(endpoint, QuickClient, STRICT, SilentCloseTransport);
    const ledger = built.at(-1) as RequestLedger;
    const [tool] = await client.tools();
    const pending = [1, 2].map(() =>
      (tool as Tool).execute({ q: 'printer' }, BARE).then(
        () => undefined,
        (error: unknown) => error,
      ),
    );
    await until(() => endpoint.calls() === 2);
    await client.close();
    // The calls have not settled yet; the client's close released their entries anyway.
    expect(ledger.retained).toBe(0);
    // Each still knows its request: it times out later, and may have run.
    for (const failure of await Promise.all(pending)) {
      expect(failure).toBeInstanceOf(UnknownEffectError);
      expect(causeCodeOf(failure)).toBe(-32001);
    }
    expect(ledger.retained).toBe(0);
  });

  it("a 202 whose answer arrives LATER, on the server's own stream: the watch was kept — an error comes as it was sent, an answer returns", async () => {
    const outcomes: unknown[] = [];
    for (const answer of [
      (id: unknown) => ({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: 'ticket-42' }] },
      }),
      (id: unknown) => ({
        jsonrpc: '2.0',
        id,
        error: { code: -32000, message: 'The requested operation was refused' },
      }),
    ]) {
      const endpoint = answeredLater(answer);
      const client = await mcpClient({
        name: 'tickets',
        sdk: { Client, StreamableHTTPClientTransport } as unknown as McpSdk,
        transport: { transport: 'http', url: URL_, fetch: endpoint.fetch },
        replay: { policy: STRICT },
      });
      try {
        outcomes.push(await outcomeOf(client));
        expect(endpoint.calls(), 'answered over HTTP with a 202, once').toBe(1);
      } finally {
        await client.close();
      }
    }
    const [answer, error] = outcomes;
    expect(answer).toBe('ticket-42');
    expect(error).not.toBeInstanceOf(UnknownEffectError);
    expect(codeOf(error)).toBe(-32000);
  });
});

/**
 * A server that accepts each `tools/call` with a 202 and answers it a moment
 * later on its own standing event stream (the GET the SDK opens once it is
 * initialized): the JSON-RPC answer arrives after the HTTP send is over.
 */
function answeredLater(answer: (id: unknown) => unknown) {
  const encoder = new TextEncoder();
  let push: ((event: unknown) => void) | undefined;
  let calls = 0;
  const fetch = async (_input: unknown, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? 'GET').toUpperCase();
    if (method === 'GET') {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          push = (event) =>
            controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
        },
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    }
    if (method !== 'POST') return new Response(null, { status: 405 });
    const message = JSON.parse(String(init?.body)) as { method?: string; id?: unknown };
    const result = (value: unknown, headers: Record<string, string> = {}): Response =>
      json({ jsonrpc: '2.0', id: message.id, result: value }, 200, headers);
    switch (message.method) {
      case 'initialize':
        return result(
          {
            protocolVersion: '2025-06-18',
            capabilities: { tools: {} },
            serverInfo: { name: 'tickets', version: '1.0.0' },
          },
          { 'mcp-session-id': 'session-7' },
        );
      case 'tools/list':
        return result({ tools: [SEARCH] });
      case 'tools/call': {
        calls += 1;
        await until(() => push !== undefined);
        setTimeout(() => push?.(answer(message.id)), 10);
        return new Response(null, { status: 202 });
      }
      default:
        return new Response(null, { status: 202 });
    }
  };
  return { fetch, calls: (): number => calls };
}

// ─── R19 the default stays compatibility; explicit strict never falls back ──

/**
 * Keeps its call's marker on the FIRST call, then rebuilds the params without
 * `_meta`: the connection initialized and proved the match, then lost it.
 */
class LaterRebuildingClient extends QuickClient {
  #calls = 0;

  override callTool(...[params, schema, options]: CallToolArgs) {
    this.#calls += 1;
    if (this.#calls === 1) return super.callTool(params, schema, options);
    return super.callTool({ name: params.name, arguments: params.arguments }, schema, options);
  }
}

/** The real SDK client, noting the method of every request it asks of the server. */
function notingClient(asked: string[]): typeof Client {
  return class NotingClient extends Client {
    override request<T extends Parameters<Client['request']>[1]>(
      request: Parameters<Client['request']>[0],
      resultSchema: T,
      options?: Parameters<Client['request']>[2],
    ) {
      asked.push(request.method);
      return super.request(request, resultSchema, options);
    }
  };
}

/** Each connection an explicit `'app-authorized'` refuses, and the reason it gives. */
const UNSUPPORTED = [
  [
    "an SDK whose connect replaces the transport's handler",
    ReplacingClient,
    StreamableHTTPClientTransport,
    'answers-unobserved',
  ],
  [
    'an SDK that rebuilds the params without `_meta`',
    RebuildingClient,
    StreamableHTTPClientTransport,
    'request-unmatched',
  ],
  [
    'a transport whose requests cannot be watched',
    QuickClient,
    SealedTransport,
    'requests-unwatched',
  ],
] as const;

/** Strict, with every repeat this suite can provoke declared for the one tool. */
const STRICT_REPEATING: McpReplayOptions = {
  policy: STRICT,
  tools: { search_tickets: { on: ['throttle', 'network'] } },
};

describe('app-authorized replay — R19 the default stays compatibility; explicit strict never falls back', () => {
  it('the reader: no `replay`, and a declaration without `policy`, are compatibility; a written policy is kept', () => {
    expect(replayDeclarationOf(undefined, 'test')).toBe(COMPATIBILITY);
    expect(replayDeclarationOf({ tools: { search_tickets: {} } }, 'test').policy).toBe(
      'compatibility',
    );
    expect(replayDeclarationOf({ policy: 'compatibility' }, 'test').policy).toBe('compatibility');
    expect(replayDeclarationOf(STRICT_REPEATING, 'test').policy).toBe(STRICT);
  });

  describe.each(UNSUPPORTED)('%s', (_label, SdkClient, Transport, reason) => {
    it.each([
      ['no `replay`', undefined],
      ['a declaration without `policy`', { tools: { search_tickets: { on: ['network'] } } }],
      ["`policy: 'compatibility'`", { policy: 'compatibility' }],
    ] as const)('%s: the call is sent and answered, never refused', async (_named, replay) => {
      const endpoint = server(({ id }) => answered(id));
      const client = await overWith(endpoint, SdkClient, replay, Transport);
      try {
        expect(await outcomeOf(client)).toBe('ticket-42');
        expect(endpoint.calls()).toBe(1);
      } finally {
        await client.close();
      }
    });

    it(`explicit 'app-authorized', repeats declared: every call is refused before sending (\`${reason}\`), never sent as compatibility`, async () => {
      const endpoint = server(({ id }) => answered(id));
      const client = await overWith(endpoint, SdkClient, STRICT_REPEATING, Transport);
      try {
        for (let call = 1; call <= 2; call += 1) {
          const failure = await outcomeOf(client);
          expect(failure, `call ${call}`).toBeInstanceOf(McpReplayUnavailableError);
          expect(failure).toMatchObject({ reason, sent: false, tool: 'search_tickets' });
        }
        expect(endpoint.calls(), 'no tool request reached the server').toBe(0);
      } finally {
        await client.close();
      }
    });
  });

  it('the match lost after initialization, and after a matched call: refused (`request-unmatched`), never sent as compatibility, never sent again', async () => {
    const endpoint = server(({ id }) => answered(id));
    const client = await overWith(endpoint, LaterRebuildingClient, STRICT_REPEATING);
    try {
      expect(await outcomeOf(client), 'the first call is matched and answered').toBe('ticket-42');
      for (let call = 2; call <= 3; call += 1) {
        const failure = await outcomeOf(client);
        expect(failure, `call ${call}`).toBeInstanceOf(McpReplayUnavailableError);
        expect(failure).toMatchObject({
          reason: 'request-unmatched',
          sent: false,
          tool: 'search_tickets',
        });
      }
      expect(endpoint.calls(), 'only the matched request reached the server').toBe(1);
    } finally {
      await client.close();
    }
    // With no policy written, the same SDK sends every call, matched or not.
    const lenient = server(({ id }) => answered(id));
    const compatible = await overWith(lenient, LaterRebuildingClient, undefined);
    try {
      for (let call = 1; call <= 3; call += 1) {
        expect(await outcomeOf(compatible), `call ${call}`).toBe('ticket-42');
      }
      expect(lenient.calls()).toBe(3);
    } finally {
      await compatible.close();
    }
  });

  it(
    'a real stdio pipe: strict connects and lists the tools, then refuses each tool invocation before its request is sent (`requests-unwatched`); with no policy, or compatibility, the tool is called',
    async () => {
      const entry = await bundleEntry(
        'test/mcp/fixtures/stdioServerEntry.ts',
        'stdio-server-entry-replay.cjs',
      );
      const open = (asked: string[], replay?: McpReplayOptions): Promise<McpClient> =>
        mcpClient({
          name: 'support-desk',
          sdk: { Client: notingClient(asked) } as unknown as McpSdk,
          transport: {
            transport: 'stdio',
            command: process.execPath,
            args: [entry],
            cwd: REPO_ROOT,
          },
          ...(replay !== undefined && { replay }),
        });

      for (const replay of [undefined, { policy: 'compatibility' } as const]) {
        const asked: string[] = [];
        const client = await open(asked, replay);
        try {
          const [echo] = await client.tools();
          expect(await (echo as Tool).execute({ text: 'round trip' }, BARE)).toBe(
            'echo: round trip',
          );
          expect(asked.filter((method) => method === 'tools/call')).toHaveLength(1);
        } finally {
          await client.close();
        }
      }

      const asked: string[] = [];
      const strict = await open(asked, { policy: STRICT });
      try {
        const tools = await strict.tools();
        expect(tools.map((t) => t.schema.name)).toEqual(['echo', 'delete_account']);
        const failure = await (tools[0] as Tool).execute({ text: 'round trip' }, BARE).then(
          () => undefined,
          (error: unknown) => error,
        );
        expect(failure).toBeInstanceOf(McpReplayUnavailableError);
        expect(failure).toMatchObject({
          reason: 'requests-unwatched',
          sent: false,
          server: 'support-desk',
          tool: 'echo',
        });
        // `sent: false` speaks of that tool request alone: the connection
        // initialized and listed its tools before it.
        expect(asked).toContain('initialize');
        expect(asked).toContain('tools/list');
        expect(asked, 'no tools/call was sent').not.toContain('tools/call');
      } finally {
        await strict.close();
      }
    },
    REAL_TRANSPORT_TIMEOUT,
  );
});

// ─── R9 the declaration, read once ───────────────────────────────────

describe('app-authorized replay — R9 the declaration is read when the client is built', () => {
  const at = (replay: unknown): Promise<McpClient> =>
    mcpClient({
      name: 'tickets',
      transport: { transport: 'http', url: URL_, fetch: server(() => throttled()).fetch },
      replay: replay as McpReplayOptions,
    });

  it.each([
    [
      'a misspelled field',
      { tools: { search_tickets: { chnages: true } } },
      /\.tools\["search_tickets"\]/,
    ],
    [
      'an unknown policy',
      { policy: 'strict' },
      /\.policy must be 'app-authorized' or 'compatibility'/,
    ],
    ['an unknown kind', { tools: { search_tickets: { on: ['server'] } } }, /\.on must be an array/],
    [
      'a non-boolean `changes`',
      { tools: { search_tickets: { changes: 'yes' } } },
      /\.changes must be a boolean/,
    ],
    ['an empty argument name', { deduplicates: { argument: '' } }, /\.deduplicates\.argument/],
    [
      'an unknown top-level field',
      { retryOnTimeout: true },
      /`replay` must be an object with only/,
    ],
  ])('%s is refused by name, before anything connects', async (_label, replay, message) => {
    await expect(at(replay)).rejects.toThrow(message);
  });

  it('a value is never echoed back in a refusal', async () => {
    await expect(at({ policy: 'SECRET-POLICY-VALUE' })).rejects.not.toThrow(/SECRET/);
  });

  it("the `connection` arm refuses it: that client's transport is not ours", async () => {
    const connection = { listTools: vi.fn(), callTool: vi.fn(), close: vi.fn() };
    await expect(
      mcpClient({
        name: 'tickets',
        connection,
        replay: { policy: STRICT },
      } as unknown as Parameters<typeof mcpClient>[0]),
    ).rejects.toThrow(/`connection` and `replay` cannot travel together/);
  });

  it('dev mode names an entry for a tool the server does not list — once', async () => {
    enableDevMode();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const client = await clientOver(
      server(() => throttled()),
      {
        tools: { serch_tickets: { changes: true } },
      },
    );
    try {
      await client.tools();
      await client.refresh();
      const named = warn.mock.calls
        .map((c) => String(c[0]))
        .filter((m) => m.includes('replay.tools'));
      expect(named).toHaveLength(1);
      expect(named[0]).toContain('"serch_tickets"');
    } finally {
      await client.close();
    }
  });
});

// ─── R10 the rule and the knowledge, as tables ───────────────────────

describe('app-authorized replay — R10 the permission rule, as a table', () => {
  const declared = replayDeclarationOf(
    {
      policy: STRICT,
      tools: {
        read: { on: ['throttle', 'network'] },
        write: { on: ['throttle'], changes: true },
      },
      deduplicates: { argument: 'key' },
    },
    'test',
  );
  const compat = replayDeclarationOf({ tools: { write: { changes: true } } }, 'test');
  const tool = (name: string, keyCarried = false): ReplayTarget => ({
    kind: 'tool',
    name,
    keyCarried,
  });
  const THROTTLE: MetFailure = { kind: 'throttle' };
  const NETWORK: MetFailure = { kind: 'network' };
  const BUSY: MetFailure = { kind: 'session-busy', assumes: 'refused-before-execution' };
  const ADAPTER = { by: 'adapter', assumes: 'refused-before-execution' } as const;

  it.each([
    [
      'strict, declared 429',
      declared,
      tool('read'),
      THROTTLE,
      { by: 'declaration', on: 'throttle' },
    ],
    [
      'strict, declared network',
      declared,
      tool('read'),
      NETWORK,
      { by: 'declaration', on: 'network' },
    ],
    ['strict, undeclared tool 429', declared, tool('other'), THROTTLE, 'not-permitted'],
    ['strict, undeclared network', declared, tool('other'), NETWORK, 'not-retryable'],
    ["strict, the adapter's refusal", declared, tool('other'), BUSY, ADAPTER],
    ['strict, changes, no key', declared, tool('write'), THROTTLE, 'changes-without-key'],
    [
      'strict, changes, key',
      declared,
      tool('write', true),
      THROTTLE,
      { by: 'declaration', on: 'throttle', deduplicated: true },
    ],
    [
      "strict, changes, key, the adapter's refusal",
      declared,
      tool('write', true),
      BUSY,
      { ...ADAPTER, deduplicated: true },
    ],
    [
      'compat, any 429',
      COMPATIBILITY,
      tool('other'),
      THROTTLE,
      { by: 'compatibility', assumes: 'refused-before-execution' },
    ],
    ['compat, network', COMPATIBILITY, tool('other'), NETWORK, 'not-retryable'],
    [
      'compat, changes, no dedup declared',
      compat,
      tool('write', true),
      THROTTLE,
      'changes-without-key',
    ],
    ["compat, changes, the adapter's refusal", compat, tool('write'), BUSY, 'changes-without-key'],
    ['protocol request, 429', declared, { kind: 'protocol' }, THROTTLE, 'repeat'],
    ['protocol request, network', declared, { kind: 'protocol' }, NETWORK, 'not-retryable'],
  ] as const)('%s', (_label, declaration, target, failure, expected) => {
    const decision = permit(declaration, target, failure);
    if (expected === 'repeat') {
      expect(decision).toEqual({ repeat: true });
    } else if (typeof expected === 'string') {
      expect(decision).toEqual({ repeat: false, declined: expected });
    } else {
      expect(decision).toEqual({ repeat: true, permission: expected });
    }
  });
});

describe('app-authorized replay — R10 what is known of a series, as a property', () => {
  const EFFECTS: readonly ToolRequestEffect[] = ['none', 'unknown', 'applied'];

  /** Every sequence of up to four attempts' effects. */
  function* sequences(length: number): Generator<ToolRequestEffect[]> {
    if (length === 0) {
      yield [];
      return;
    }
    for (const head of EFFECTS) for (const rest of sequences(length - 1)) yield [head, ...rest];
  }

  it('uncertainty survives; evidence that something ran is never erased; `none` needs every attempt', () => {
    for (let length = 0; length <= 4; length++) {
      for (const sequence of sequences(length)) {
        const knowledge = new SeriesKnowledge();
        for (const effect of sequence) knowledge.note(effect);
        const expected: ToolRequestEffect = sequence.includes('unknown')
          ? 'unknown'
          : sequence.includes('applied')
          ? 'applied'
          : 'none';
        expect(knowledge.effect, sequence.join(' → ') || '(none sent)').toBe(expected);
      }
    }
  });
});

describe('app-authorized replay — R10 the record door holds the new facts to their words', () => {
  const row = (extra: Record<string, unknown>): unknown => ({
    attempts: [{ attempt: 1, outcome: 'refused', reason: 'retryable', waitMs: 1, ...extra }],
    omitted: 0,
    end: { outcome: 'answered', reason: 'answered', status: 200, attempts: 2, effect: 'unknown' },
  });

  it('a well-formed permission, effect and duration pass', () => {
    const served = servedRequestEvidence(
      row({
        effect: 'unknown',
        permission: { by: 'compatibility', assumes: 'refused-before-execution' },
        durationMs: 12,
      }),
    );
    expect((served?.attempts[0] as ToolRequestAttempt).permission).toEqual({
      by: 'compatibility',
      assumes: 'refused-before-execution',
    });
  });

  it.each([
    ['a detail beside the wrong `by`', { permission: { by: 'adapter', on: 'throttle' } }],
    ['a declaration with no kind', { permission: { by: 'declaration' } }],
    ['compatibility with no assumption', { permission: { by: 'compatibility' } }],
    ['a word outside the set', { permission: { by: 'model' } }],
    ['an effect outside the set', { effect: 'probably-fine' }],
    ['a guarantee field — no reply is recorded as proof', { effect: 'none', guarantee: 'x' }],
    ['an adapter repeat that does not say what it assumes', { permission: { by: 'adapter' } }],
    [
      'a flag that is not `true`',
      { permission: { by: 'adapter', assumes: 'refused-before-execution', deduplicated: 'yes' } },
    ],
    [
      'an extra field',
      { permission: { by: 'adapter', assumes: 'refused-before-execution', key: 'SECRET' } },
    ],
  ])('%s is refused whole', (_label, extra) => {
    expect(servedRequestEvidence(row(extra))).toBeUndefined();
  });
});
