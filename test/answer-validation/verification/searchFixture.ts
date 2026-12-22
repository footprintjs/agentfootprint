import { expect } from 'vitest';
import {
  Agent,
  AnswerValidationError,
  coverage,
  defineTool,
  toolFieldVerification,
  type ToolFieldVerificationOptions,
  type ToolSearch,
  type CoverageDeclaration,
  type DeclaredPeriod,
} from '../../../src/index.js';
import { mock } from '../../../src/providers.js';
import { assessAnswer, recordRun } from '../../../src/observe.js';
import { answerDelivery } from '../../../src/doors/observe.js';

type Args = Record<string, unknown>;
type Body = Record<string, boolean | number | string>;
type Fields = ToolFieldVerificationOptions['fields'];
const A = { log: ['A'], cluster: 'cluster-7', week: '2026-W51' };
const both = { ...A, log: ['A', 'B'] };
const places = both.log;
const source = { mode: 'tool', name: 'audit' } as const;
const authority = {
  task: 'requests',
  revision: 'r1',
  source,
  allowed: (id?: string) => id === undefined || id === 'one',
  read: (occurrence: string) => ({ occurrence, revision: 'r1', values: {} }),
};
const search: ToolSearch = {
  source: { what: 'the audit logs', said: ['the audit logs'] },
  subject: { what: 'restart requests', said: ['restart', 'restarts'] },
  arguments: [
    { name: 'log', role: 'population' },
    { name: 'cluster', role: 'filter' },
    { name: 'week', role: 'filter' },
    { name: 'user', role: 'filter', whenOmitted: { any: true } },
  ],
  complete: 'within-arguments',
};

type Case = {
  body: Body;
  served: boolean;
  asked?: Args | string[];
  calls?: Args[];
  declared?: ToolSearch;
  gap?: string;
  exclusions?: Pick<CoverageDeclaration, 'notChecked' | 'cannotCover'>;
  period?: DeclaredPeriod;
  listed?: CoverageDeclaration & { period?: DeclaredPeriod };
  cut?: boolean;
  wire?: object;
  status?: 'partial' | 'pending' | 'absent';
  observe?: boolean;
  delivery?: 'strict' | 'review';
  fields?: Fields;
  target?: ToolFieldVerificationOptions['target'];
  redact?: boolean;
  unrelated?: boolean;
  stale?: boolean;
};

function requirements(body: Body, asked: Args | string[]): Fields {
  return Object.entries(body).map(([key, value]) =>
    typeof value === 'boolean'
      ? { key, kind: 'boolean', from: 'search', asked, nothingFound: false }
      : { key, kind: 'count', from: 'search', asked, nothingFound: 0 },
  );
}

async function verify(o: Case) {
  const { body, served, delivery, declared } = o;
  const fields = o.fields ?? requirements(body, o.asked ?? places);
  const plan = toolFieldVerification({
    ...authority,
    fields,
    ...(served && { projection: 'served' as const }),
    ...(o.target && { target: o.target }),
    read: (occurrence) => ({
      occurrence,
      revision: o.stale ? 'old' : 'r1',
      values: served ? {} : body,
    }),
  });
  const tools = (o.calls ?? [{}]).map((args, i) => ({
    name: 'audit',
    id: i ? 'two' : 'one',
    args,
  }));
  const properties =
    declared?.arguments.map(({ name, role }) => [
      name,
      name === 'log' || name === 'level' || role === 'population'
        ? { type: 'array', items: { type: 'string' } }
        : { type: name === 'page' ? 'number' : name === 'unit' ? 'object' : 'string' },
    ]) ?? [];
  const builder = Agent.create({
    model: 'offline',
    ...(o.redact && { redact: { keys: ['coverageDeclared'] } }),
    provider: mock({
      thinkingMs: 0,
      chunkDelayMs: 0,
      replies: [
        {
          toolCalls: [...tools, ...(o.unrelated ? [{ name: 'other', id: 'else', args: {} }] : [])],
        },
        { content: JSON.stringify(body) },
      ],
    }),
  }).tool(
    defineTool({
      name: 'audit',
      description: 'Read the audit logs',
      inputSchema: { type: 'object', properties: Object.fromEntries(properties) },
      ...(declared && { search: declared }),
      execute: () => {
        const content =
          o.wire ??
          (declared
            ? coverage(body, {
                checked: 'declared',
                ...(o.period && { period: o.period }),
                ...(o.gap && { notChecked: [o.gap] }),
                ...o.exclusions,
              })
            : o.listed
            ? coverage(body, o.listed)
            : o.cut
            ? { ...body, truncated: true }
            : body);
        return o.status ? { content, effects: [], status: o.status } : content;
      },
    }),
  );
  if (o.unrelated)
    builder.tool(
      defineTool({
        name: 'other',
        description: 'Independent record',
        inputSchema: { type: 'object', properties: {} },
        execute: () => coverage({ done: true }, { checked: ['C'], notChecked: ['D'] }),
      }),
    );
  const typed = builder.outputSchema({ parse: (value) => value });
  if (delivery)
    typed.claims({
      restarted: { entity: 'cluster-7', field: 'restarted' },
      restarts: { entity: 'cluster-7', field: 'restarts' },
    });
  const agent = typed
    .answerVerification({
      ...plan,
      base: {
        id: 'shape',
        version: '1',
        mode: o.observe ? 'observe' : 'enforce',
        validate: () => ({ checks: [{ id: 'object', disposition: 'checked-pass' }] }),
        ...(delivery && {
          agentChecks: ['claims'] as const,
          requestedFacts: {
            requestId: 'week',
            source: 'app' as const,
            items: fields.map(({ key, kind }) => ({
              field: key,
              origin: 'app' as const,
              tool: 'audit',
              checkId: key + ':' + (served ? 'served-' : 'tool-') + kind + '@1',
            })),
          },
        }),
      },
    })
    .answerLayer()
    .build();
  const recorder = recordRun(agent);
  const invoke = () => agent.run('Was a restart requested? How many across A and B?');
  try {
    let delivered = false;
    const reply = delivery
      ? await answerDelivery(agent, invoke, {
          mode: delivery,
          allowed: () => true,
          authorizeField: (field) => ({
            label: field === 'restarted' ? 'a restart' : 'the total',
            scoped: true,
          }),
        }).read()
      : undefined;
    if (!delivery) {
      try {
        await invoke();
        delivered = true;
      } catch (error) {
        expect(error).toBeInstanceOf(AnswerValidationError);
      }
    }
    const report = agent.answerValidation()!;
    const saved = JSON.parse(JSON.stringify(recorder.toRecording()));
    const assessment = assessAnswer(saved);
    if (!o.redact && delivered)
      expect(assessment.standing).toBe((await agent.assessment())?.standing);
    return { report, assessment, saved, delivered, reply };
  } finally {
    recorder.stop();
    await agent.shutdown();
  }
}

export { A, both, places, authority, search, verify, type Args, type Fields, type Case, type Body };
