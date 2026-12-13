import { agUiSerializer, type AgUiEvent, type AgUiTranslation } from '../../src/doors/ag-ui.js';
import { mock } from '../../src/doors/providers.js';
import type { AgentfootprintEvent, AgentfootprintEventMap } from '../../src/events.js';
import { Agent, Sequence } from '../../src/index.js';
import { isCliEntry, printResult, type ExampleMeta } from '../helpers/cli.js';

const routeName = 'agentfootprint.agent.route_decided';
type NativeRoute = AgentfootprintEventMap[typeof routeName];
type RouteEnvelope = Extract<AgUiEvent, { type: 'CUSTOM' }>;

export const meta: ExampleMeta = {
  id: 'deploy/ag-ui-route-correlation',
  title: 'Correlate native route events with AG-UI subagents',
  group: 'deploy',
  description: 'Join a route to its subagent in process, without opening an HTTP or SSE stream.',
  defaultInput: 'Check the record.',
  providerSlots: [],
  tags: ['deploy', 'ag-ui', 'observability'],
};

// #region correlate-native-route
export function observeRoutes(
  translation: Pick<AgUiTranslation, 'event'>,
  onRoute: (native: NativeRoute, envelope: RouteEnvelope) => void,
) {
  const open = new Map<string, string>();
  return (native: AgentfootprintEvent) => {
    // Feed the entire run. The serializer needs the turn opens and closes.
    const frames = translation.event(native);
    for (const frame of frames) {
      if (frame.type === 'SUBAGENT_STARTED') {
        // A restored open precedes the first native event and may have no address.
        const path = frame.metadata?.agentfootprint?.subflowPath;
        if (path) open.set(frame.subagentRunId, JSON.stringify(path));
      } else if (frame.type === 'SUBAGENT_FINISHED' || frame.type === 'SUBAGENT_ERROR') {
        open.delete(frame.subagentRunId);
      } else if (native.type === routeName && frame.type === 'CUSTOM' && frame.name === routeName) {
        // The nearest open ancestor alone cannot identify a missing child.
        const { subagentRunId, ...unattributed } = frame;
        const exact =
          subagentRunId !== undefined &&
          open.get(subagentRunId) === JSON.stringify(native.meta.subflowPath);
        onRoute(native, exact ? frame : unattributed);
      }
    }
    return frames;
  };
}
// #endregion correlate-native-route

export async function run(input: string) {
  const step = () => Agent.create({ provider: mock({ reply: 'Checked.' }), model: 'mock' }).build();
  const runner = Sequence.create().step('inspect', step()).step('confirm', step()).build();
  const translation = agUiSerializer({ threadId: 'example-thread', runId: 'example-run' });
  const starts: string[] = [];
  const routes: Array<{
    chosen: NativeRoute['payload']['chosen'];
    subagentRunId: string | undefined;
  }> = [];
  const observe = observeRoutes(translation, (native, envelope) => {
    routes.push({ chosen: native.payload.chosen, subagentRunId: envelope.subagentRunId });
  });
  const off = runner.on('*', (native) => {
    for (const frame of observe(native)) {
      if (frame.type === 'SUBAGENT_STARTED') starts.push(frame.subagentRunId);
    }
  });
  try {
    await runner.run(input);
    translation.settle({ kind: 'finished' });
    return { starts, routes };
  } finally {
    off();
  }
}

if (isCliEntry(import.meta.url)) {
  run(meta.defaultInput ?? '')
    .then(printResult)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
}
