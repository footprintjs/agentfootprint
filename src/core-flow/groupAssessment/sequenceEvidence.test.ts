import { FlowChartExecutor, flowChart, type EmitEvent, type FlowSubflowEvent } from 'footprintjs';
import type { SubflowResult } from 'footprintjs/advanced';
import { isCommitBundle } from 'foottrace';
import { beforeAll, describe, expect, it } from 'vitest';
import { sequenceAssessment } from './sequence.js';

const complete = { standing: 'known', coverage: 'complete' };
const incomplete = { standing: 'not-assessed', coverage: 'incomplete' };
const answerAssessment = { standing: 'known' };

async function recordMember() {
  const final = flowChart(
    'Assess answer',
    (scope) => scope.$setValue('answerAssessment', answerAssessment),
    'assess-answer',
  )
    .addFunction(
      'Prepare final',
      (scope) => scope.$emit('agentfootprint.agent.turn_end', { answerAssessment }),
      'prepare-final',
    )
    .build();
  const member = flowChart('Member', () => undefined, 'seed')
    .addSubFlowChartNext('final', final, 'Final')
    .build();
  const root = flowChart('Sequence', () => undefined, 'seed')
    .addSubFlowChartNext('step-member', member, 'Member')
    .build();
  const executor = new FlowChartExecutor(root);
  let terminal: EmitEvent | undefined;
  let finalExit: FlowSubflowEvent | undefined;
  let memberExit: FlowSubflowEvent | undefined;
  executor.attachCombinedRecorder({
    id: 'sequence-evidence-fixture',
    onEmit(event) {
      if (event.name === 'agentfootprint.agent.turn_end') terminal = event;
    },
    onSubflowExit(event) {
      if (event.subflowId === 'step-member/final') finalExit = event;
      if (event.subflowId === 'step-member') memberExit = event;
    },
  });
  await executor.run();

  const position = terminal?.sourcePosition;
  const memberContext = memberExit?.traversalContext;
  const finalKey = position?.drillPath[1];
  const snapshot = executor.getSnapshot({ redact: true });
  const finalResult = (finalKey === undefined ? undefined : snapshot.subflowResults?.[finalKey]) as
    | SubflowResult
    | undefined;
  const tree = finalResult?.treeContext;
  const address = tree?.logAddress;
  const history = tree?.history;
  const commit = position && history?.[position.committedThroughIdx];
  if (
    !terminal ||
    !position ||
    !finalExit ||
    !memberExit ||
    !memberContext ||
    !finalKey ||
    !finalResult ||
    !tree ||
    !address ||
    !history ||
    !isCommitBundle(commit)
  ) {
    throw new Error(
      'The synthetic run must retain the exact native terminal and assessment commit.',
    );
  }

  return {
    snapshot,
    terminal,
    finalExit,
    memberExit,
    memberContext,
    finalKey,
    finalResult,
    tree,
    address,
    history,
    commit,
    position,
  };
}

type Member = Awaited<ReturnType<typeof recordMember>>;

function withFinalTree(member: Member, treeContext: Member['tree']): Member {
  return {
    ...member,
    snapshot: {
      ...member.snapshot,
      subflowResults: {
        ...member.snapshot.subflowResults,
        [member.finalKey]: { ...member.finalResult, treeContext },
      },
    },
  };
}

function standingOf(member: Member) {
  const assessment = sequenceAssessment(['member'], false, {
    runId: () => member.snapshot.runId,
    authored: (event) => event === member.terminal,
    snapshot: () => member.snapshot,
  });
  assessment.recorder.onEmit?.(member.terminal);
  assessment.recorder.onSubflowExit?.(member.finalExit);
  assessment.recorder.onSubflowExit?.(member.memberExit);
  return assessment.summarize();
}

describe('Sequence assessment evidence binding', () => {
  let member: Member;
  beforeAll(async () => {
    member = await recordMember();
  });

  it('accepts the matching native event, exits and addressed commit', () => {
    expect(member.commit.stageId).toBe('step-member/final/assess-answer');
    expect(standingOf(member)).toEqual(complete);
  });

  it('leaves coverage incomplete when the addressed commit is absent', () => {
    const history = member.history.slice();
    delete history[member.position.committedThroughIdx];
    expect(standingOf(withFinalTree(member, { ...member.tree, history }))).toEqual(incomplete);
  });

  it('leaves coverage incomplete for a different log run ID', () => {
    const logAddress = { ...member.address, logRunId: 'different-log-run' };
    expect(standingOf(withFinalTree(member, { ...member.tree, logAddress }))).toEqual(incomplete);
  });

  it('leaves coverage incomplete for a different native drill path', () => {
    const logAddress = { ...member.address, drillPath: ['different-member', member.finalKey] };
    expect(standingOf(withFinalTree(member, { ...member.tree, logAddress }))).toEqual(incomplete);
  });

  it('leaves coverage incomplete for another member’s commit at the addressed index', () => {
    const history = member.history.slice();
    history[member.position.committedThroughIdx] = {
      ...member.commit,
      stageId: 'step-other/final/assess-answer',
    };
    expect(standingOf(withFinalTree(member, { ...member.tree, history }))).toEqual(incomplete);
  });

  it('leaves coverage incomplete when Final exits with a different standing', () => {
    const finalExit = {
      ...member.finalExit,
      outputState: { ...member.finalExit.outputState, answerAssessment: { standing: 'ask' } },
    };
    expect(standingOf({ ...member, finalExit })).toEqual(incomplete);
  });

  it('leaves coverage incomplete when the member exits at a different native mount', () => {
    const memberExit = {
      ...member.memberExit,
      traversalContext: { ...member.memberContext, runtimeStageId: 'different-member' },
    };
    expect(standingOf({ ...member, memberExit })).toEqual(incomplete);
  });
});
