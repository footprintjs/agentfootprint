import type { FlowChartExecutor, RunOptions } from 'footprintjs';
import type { ChildGate } from 'footprintjs/child-continuation';
import { ownData } from '../lib/boundedJson.js';
import type { Tool, ToolExecutionContext } from '../tools/tools.js';
import { PauseRequest } from './pause.js';
import { loadChildContinuation } from './nestedToolEngine.js';

/**
 * The application owns this registration. Change `implementation` whenever the
 * chart, its approval projection or applicable tool policy changes.
 */
export interface NestedToolApproval {
  readonly implementation: string;
  readonly projectQuestion: (privatePauseData: unknown) => string | undefined;
}

type Registration = NestedToolApproval;
type Question = {
  readonly kind: 'nested-tool-approval';
  readonly requestId: string;
  readonly question: string;
};

export interface NestedToolWait {
  readonly version: 1;
  readonly occurrence: string;
  readonly implementation: string;
  readonly gate: ChildGate;
  readonly saved: string;
  readonly resultPolicy: string;
  readonly question: Question;
}
type Leg = {
  readonly occurrence: string;
  readonly resultPolicy: string;
  readonly resume?: { readonly wait: NestedToolWait; readonly answer: unknown };
};

const registrations = new WeakMap<Tool['execute'], Registration>();
const legs = new WeakMap<ToolExecutionContext, Leg>();
const waits = new WeakMap<PauseRequest, NestedToolWait>();
const MAX_QUESTION = 1024;
const MAX_SAVED = 2 * 1024 * 1024;

export function nestedToolUnavailable(): TypeError {
  return new TypeError('The nested tool approval is unavailable.');
}
function nonempty(value: unknown, limit: number): value is string {
  return typeof value === 'string' && value.length <= limit && value.trim().length > 0;
}

export function nestedToolRegistration(
  options: NestedToolApproval | undefined,
  wrapper: 'chart' | 'runbook',
): Registration | undefined {
  if (options === undefined) return undefined;
  const { implementation, projectQuestion } = options;
  if (!nonempty(implementation, 256) || typeof projectQuestion !== 'function')
    throw nestedToolUnavailable();
  return Object.freeze({ implementation: wrapper + ':' + implementation, projectQuestion });
}

export function registerNestedTool(tool: Tool, registration: Registration | undefined): void {
  if (registration !== undefined) registrations.set(tool.execute, registration);
}
export function registrationOf(tool: Tool): Registration | undefined {
  return registrations.get(tool.execute);
}
export function bindNestedToolLeg(context: ToolExecutionContext, leg: Leg): void {
  legs.set(context, leg);
}
export function isNestedToolResume(context: ToolExecutionContext): boolean {
  return legs.get(context)?.resume !== undefined;
}
export function nestedToolWaitOf(error: PauseRequest): NestedToolWait | undefined {
  return waits.get(error);
}

export function nestedInterruptQuestion(value: unknown): Question | undefined {
  if (value === null || typeof value !== 'object') return;
  const expects: unknown = Object.getOwnPropertyDescriptor(value, 'expects')?.value;
  if (
    expects === null ||
    typeof expects !== 'object' ||
    Object.getOwnPropertyDescriptor(expects, 'kind')?.value !== 'nested-tool-approval'
  )
    return;
  return nestedQuestionOf({
    kind: 'nested-tool-approval',
    requestId: Object.getOwnPropertyDescriptor(expects, 'requestId')?.value,
    question: Object.getOwnPropertyDescriptor(value, 'reason')?.value,
  });
}

function nestedQuestionOf(value: unknown): Question | undefined {
  if (value === null || typeof value !== 'object') return;
  if (Object.getOwnPropertyDescriptor(value, 'kind')?.value !== 'nested-tool-approval') return;
  const question = ownData(value, ['kind', 'requestId', 'question']);
  if (!nonempty(question.requestId, 36) || !nonempty(question.question, MAX_QUESTION))
    throw nestedToolUnavailable();
  return {
    kind: 'nested-tool-approval',
    requestId: question.requestId,
    question: question.question,
  };
}

/** Decode only the library carrier. The engine owns validation of its saved continuation. */
export function readNestedToolWait(value: unknown): NestedToolWait {
  const record = ownData(value, [
    'version',
    'occurrence',
    'implementation',
    'gate',
    'saved',
    'question',
    'resultPolicy',
  ]);
  const gate = ownData(record.gate, ['id', 'revision']);
  const question = nestedQuestionOf(record.question);
  if (
    record.version !== 1 ||
    !nonempty(record.occurrence, 80) ||
    !nonempty(record.implementation, 264) ||
    !nonempty(record.saved, MAX_SAVED) ||
    !nonempty(record.resultPolicy, 4096) ||
    !nonempty(gate.id, 256) ||
    typeof gate.revision !== 'number' ||
    !Number.isSafeInteger(gate.revision) ||
    gate.revision < 1 ||
    question === undefined
  )
    throw nestedToolUnavailable();
  return {
    version: 1,
    occurrence: record.occurrence,
    implementation: record.implementation,
    saved: record.saved,
    resultPolicy: record.resultPolicy,
    question,
    gate: { id: gate.id, revision: gate.revision },
  };
}

export function readNestedToolAnswer(question: Question, input: unknown): unknown {
  const answer = ownData(input, ['requestId', 'answer']);
  if (answer.requestId !== question.requestId || answer.answer === undefined)
    throw nestedToolUnavailable();
  return answer.answer;
}

/** Both wrappers keep their own result projection on the executor that actually finishes. */
export async function runNestedToolLeg(
  registration: Registration,
  ctx: ToolExecutionContext,
  executor: FlowChartExecutor,
  options: RunOptions,
): Promise<void> {
  const leg = legs.get(ctx);
  if (leg === undefined) throw nestedToolUnavailable();
  const { occurrence, resultPolicy, resume } = leg;
  const { implementation, projectQuestion } = registration;
  if (
    resume !== undefined &&
    (resume.wait.implementation !== implementation || resume.wait.occurrence !== occurrence)
  )
    throw nestedToolUnavailable();
  const createChildContinuation = await loadChildContinuation();
  if (createChildContinuation === undefined) throw nestedToolUnavailable();
  const child = createChildContinuation(
    { occurrence, implementation },
    (selected) => {
      ctx.signal?.throwIfAborted();
      return selected === implementation ? executor : undefined;
    },
    resume === undefined ? { kind: 'new' } : { kind: 'restore', saved: resume.wait.saved },
  );
  const outcome = await child.advance(
    resume === undefined
      ? { kind: 'start', options }
      : {
          kind: 'answer',
          gate: resume.wait.gate,
          answer: resume.answer,
          options: { env: options.env },
        },
  );
  if (outcome.kind === 'finished') return;
  if (outcome.kind !== 'waiting' || !nonempty(outcome.saved, MAX_SAVED))
    throw nestedToolUnavailable();

  const question = projectQuestion(outcome.pauseData);
  if (!nonempty(question, MAX_QUESTION)) throw nestedToolUnavailable();
  const offered: Question = {
    kind: 'nested-tool-approval',
    requestId: globalThis.crypto.randomUUID(),
    question,
  };
  const pause = new PauseRequest(offered);
  waits.set(pause, {
    version: 1,
    occurrence,
    implementation,
    saved: outcome.saved,
    resultPolicy,
    gate: outcome.gate,
    question: offered,
  });
  throw pause;
}
