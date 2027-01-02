import type { FlowChartBuilder, TypedScope } from 'footprintjs';
import { isFlowchartMemory } from '../../memory/flowchart/definition.js';
import { readTurns, turnStores } from '../../memory/flowchart/writeClock.js';
import type { AgentState } from './types.js';
import { unwrapMemoryFlowChart } from '../../memory/define.js';
import {
  MEMORY_TIMING,
  memoryInjectionKey,
  memoryRecallOutcomesKey,
  retrievalEvidenceKey,
  type MemoryDefinition,
} from '../../memory/define.types.js';
import { mountDefinitionRead } from '../../memory/wire/mountMemoryPipeline.js';

const readId = (memory: MemoryDefinition) => `sf-memory-read-${memory.id}`;
const onIteration = (memory: MemoryDefinition) =>
  isFlowchartMemory(memory) && memory.timing === MEMORY_TIMING.EVERY_ITERATION;

/** Both chart shapes resolve stored turns before reading any memory. */
export function mountAgentMemoryReads(
  builder: FlowChartBuilder,
  memories: readonly MemoryDefinition[],
): FlowChartBuilder {
  const stores = turnStores(memories);
  if (stores.length > 0) {
    builder = builder.addFunction(
      'Read memory turn',
      (scope: TypedScope<AgentState>) => readTurns(stores, scope),
      'read-memory-turn',
      'Anchor this turn to the last completed flowchart writes',
    );
  }
  return mountReads(
    builder,
    memories.filter((memory) => !onIteration(memory)),
  );
}

/** Keep these on the outer chart, including in whole-pass mode, so each visit
 * sees fresh history and writes its own observable handover count. */
export function mountIterationReads(
  builder: FlowChartBuilder,
  memories: readonly MemoryDefinition[],
) {
  const repeat = memories.filter(onIteration);
  return {
    builder: mountReads(builder, repeat),
    target: repeat.length ? readId(repeat[0]) : undefined,
  };
}

function mountReads(builder: FlowChartBuilder, memories: readonly MemoryDefinition[]) {
  for (const memory of memories) {
    builder = mountDefinitionRead(
      builder,
      {
        pipeline: {
          read: unwrapMemoryFlowChart(memory.read) as never,
          ...(memory.write !== undefined && {
            write: unwrapMemoryFlowChart(memory.write) as never,
          }),
        },
        identityKey: 'runIdentity',
        turnNumberKey: 'turnNumber',
        contextTokensKey: 'contextTokensRemaining',
        injectionKey: memoryInjectionKey(memory.id),
        evidenceKey: retrievalEvidenceKey(memory.id),
        recallOutcomesKey: memoryRecallOutcomesKey(memory.id),
        readSubflowId: readId(memory),
        ...(memory.corpus !== undefined && { identityOverride: memory.corpus }),
      },
      isFlowchartMemory(memory) ? memory.id : undefined,
    );
  }
  return builder;
}
