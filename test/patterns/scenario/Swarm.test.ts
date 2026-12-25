/**
 * Swarm pattern — 5 scenario tests.
 * Origin: OpenAI Swarm (2024). Specialist routing — each agent has a
 * narrow role; an LLM or consumer-supplied router decides hand-offs.
 */

import { describe, it, expect } from 'vitest';
import { flowChart } from 'footprintjs';
import { swarm } from '../../../src/patterns/Swarm.js';
import { LLMCall } from '../../../src/core/LLMCall.js';
import { RunnerBase } from '../../../src/core/RunnerBase.js';
import { MockProvider } from '../../../src/adapters/llm/MockProvider.js';
import type { LLMProvider, LLMResponse } from '../../../src/provider-contract/types.js';

function tagged(tag: string): LLMProvider {
  return {
    name: tag,
    complete: async (req): Promise<LLMResponse> => {
      const last = [...req.messages].reverse().find((m) => m.role === 'user');
      return {
        content: `${tag}(${last?.content ?? ''})`,
        toolCalls: [],
        usage: { input: 10, output: 5 },
        stopReason: 'stop',
      };
    },
  };
}

/** A router that hands on whatever `answer` returns, a decision or not. */
class RouterStep extends RunnerBase<{ message: string }, never> {
  readonly id = 'router';
  readonly name = 'router';
  constructor(answer: () => unknown) {
    super();
    this.initChart(() => flowChart('Route', (() => answer()) as never, 'route').build(), {
      runnerId: this.id,
      compositionPath: [this.name],
      initialize: () => ({}),
    });
  }
  async run(): Promise<never> {
    throw new Error('RouterStep: mounted only');
  }
  async resume(): Promise<never> {
    throw new Error('RouterStep: no pause');
  }
}

describe('Swarm', () => {
  it('routes to the chosen agent based on the router return value', async () => {
    const billing = LLMCall.create({ provider: tagged('billing'), model: 'm' })
      .system('')
      .build();
    const tech = LLMCall.create({ provider: tagged('tech'), model: 'm' })
      .system('')
      .build();

    const runner = swarm({
      agents: [
        { id: 'billing', runner: billing },
        { id: 'tech', runner: tech },
      ],
      route: (input) => {
        if (input.message.includes('bill')) return 'billing';
        if (input.message.includes('error')) return 'tech';
        return undefined;
      },
    });

    const out = await runner.run({ message: 'I got a bill' });
    expect(out).toMatch(/billing/);
  });

  it('hands off across agents in a Loop until route returns undefined', async () => {
    // A tiny 2-agent swarm where each agent's response triggers a
    // handoff once, then emits a halt marker.
    let turn = 0;
    const agentA = LLMCall.create({
      provider: {
        name: 'A',
        complete: async (): Promise<LLMResponse> => ({
          content: `A-turn-${++turn}`,
          toolCalls: [],
          usage: { input: 10, output: 5 },
          stopReason: 'stop',
        }),
      },
      model: 'm',
    })
      .system('')
      .build();
    const agentB = LLMCall.create({
      provider: {
        name: 'B',
        complete: async (): Promise<LLMResponse> => ({
          content: 'B-done',
          toolCalls: [],
          usage: { input: 10, output: 5 },
          stopReason: 'stop',
        }),
      },
      model: 'm',
    })
      .system('')
      .build();

    const runner = swarm({
      agents: [
        { id: 'A', runner: agentA },
        { id: 'B', runner: agentB },
      ],
      route: (input) => {
        // First turn: start at A. Then hand off to B. Then halt.
        if (input.message.startsWith('A-turn')) return 'B';
        if (input.message === 'B-done') return undefined;
        return 'A';
      },
    });

    let handoffs = 0;
    runner.on('agentfootprint.composition.iteration_start', () => handoffs++);
    const out = await runner.run({ message: 'start' });
    expect(out).toBe('B-done');
    expect(handoffs).toBeGreaterThanOrEqual(2); // at least A → B, then halt iter
  });

  it('rejects an agent roster smaller than 2', () => {
    expect(() =>
      swarm({
        agents: [
          {
            id: 'only',
            runner: LLMCall.create({ provider: new MockProvider(), model: 'm' }).system('').build(),
          },
        ],
        route: () => 'only',
      }),
    ).toThrow(/must have >= 2 agents/);
  });

  it('rejects agent id "done" (reserved for halt branch)', () => {
    const r = LLMCall.create({ provider: new MockProvider(), model: 'm' }).system('').build();
    expect(() =>
      swarm({
        agents: [
          { id: 'done', runner: r },
          { id: 'a', runner: r },
        ],
        route: () => 'a',
      }),
    ).toThrow(/"done" is reserved/);
  });

  it('maxHandoffs bounds runaway routing', async () => {
    const a = LLMCall.create({ provider: tagged('A'), model: 'm' })
      .system('')
      .build();
    const b = LLMCall.create({ provider: tagged('B'), model: 'm' })
      .system('')
      .build();

    // Route ping-pongs between A and B forever.
    let flip = true;
    const runner = swarm({
      agents: [
        { id: 'A', runner: a },
        { id: 'B', runner: b },
      ],
      route: () => {
        flip = !flip;
        return flip ? 'A' : 'B';
      },
      maxHandoffs: 4,
    });

    let iterations = 0;
    runner.on('agentfootprint.composition.iteration_start', () => iterations++);
    await runner.run({ message: 'start' });
    // Loop budget caps handoffs at 4 even though routing would continue forever.
    expect(iterations).toBe(4);
  });

  it('stops at a router answer that is not a decision, never on the one before', async () => {
    const asked: string[] = [];
    const answers: readonly unknown[] = [{ agentId: 'desk', message: 'first' }, 'not a decision'];
    let round = 0;
    const step = new RouterStep(() => answers[round++]);
    const desk = LLMCall.create({
      provider: {
        name: 'desk',
        complete: async (req): Promise<LLMResponse> => {
          asked.push(String(req.messages.at(-1)?.content));
          return {
            content: 'desk answer',
            toolCalls: [],
            usage: { input: 1, output: 1 },
            stopReason: 'stop',
          };
        },
      },
      model: 'm',
    })
      .system('')
      .build();
    const runner = swarm({
      agents: [
        { id: 'desk', runner: desk },
        { id: 'spare', runner: desk },
      ],
      router: { step },
      maxHandoffs: 3,
    });

    await expect(runner.run({ message: 'hello' })).rejects.toThrow(
      'Swarm: router must return a RoutingDecision object',
    );
    expect(asked).toEqual(['first']);
  });
});
