import type { FlowChartBuilder, TypedScope } from 'footprintjs';
import { isFlowchartMemory } from '../../memory/flowchart/definition.js';
import { commitTurn, turnStores } from '../../memory/flowchart/writeClock.js';
import type { AgentState } from './types.js';
import { unwrapMemoryFlowChart } from '../../memory/define.js';
import { mountDefinitionWrite } from '../../memory/wire/mountMemoryPipeline.js';
import type { AgentChartDeps } from './chartContract.js';

/** Persist the accepted messages through the configured native write subflows. */
export function mountAgentMemoryWrites(
  builder: FlowChartBuilder,
  deps: Pick<AgentChartDeps, 'memories' | 'causalEvidenceSource'>,
): FlowChartBuilder {
  for (const m of deps.memories) {
    if (m.write) {
      builder = mountDefinitionWrite(
        builder,
        {
          pipeline: {
            read: unwrapMemoryFlowChart(m.read) as never,
            write: unwrapMemoryFlowChart(m.write) as never,
          },
          identityKey: 'runIdentity',
          turnNumberKey: 'turnNumber',
          contextTokensKey: 'contextTokensRemaining',
          newMessagesKey: 'newMessages',
          writeSubflowId: `sf-memory-write-${m.id}`,
          ...(m.corpus !== undefined && { identityOverride: m.corpus }),
          // Evidence bridge (#5): only CAUSAL pipelines consume run evidence.
          ...(m.type === 'causal' &&
            deps.causalEvidenceSource && { evidenceSource: deps.causalEvidenceSource }),
        },
        isFlowchartMemory(m),
      );
    }
  }
  const stores = turnStores(deps.memories);
  if (stores.length === 0) return builder;
  return builder.addFunction(
    'Commit memory turn',
    (scope: TypedScope<AgentState>) => commitTurn(stores, scope),
    'commit-memory-turn',
    'Advance stored turn metadata only after the memory writers completed',
  );
}
