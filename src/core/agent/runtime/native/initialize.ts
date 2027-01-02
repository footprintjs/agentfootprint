type AgentConstructorInputs = Parameters<typeof configureAgent> extends [
  unknown,
  unknown,
  ...infer Inputs,
]
  ? Inputs
  : never;
import { isFlowchartMemory } from '../../../../memory/flowchart/definition.js';
import { declareSetup } from '../../../outerRun.js';
import { modelSources } from '../integrity/owner.js';
import { configuredModel } from '../../runManifest.js';
import { ValidationPrecheck } from '../../stages/validationCandidate.js';
import { openServedRun } from '../../../../answer-validation/verification/fields/live.js';
import { configureAgent } from '../configuration/configure.js';
import { hostedTurns } from '../../hostTurn.js';
import { refuseMountedWrapper, replacedTurnMethods } from '../../aroundTurn/index.js';
import { componentResources } from '../../componentResources.js';
import { capturePauseOwnership, abandonStoredPause } from '../../pauseOwnership.js';
import { entityId } from '../../../entityId.js';
import { registerRunnerLive, runnerLive } from '../../../runnerLive.js';
import { agentComponentObservers } from '../../componentObservers.js';
import { bindScopeComputation, captureLateEmitter } from '../../../../redaction/runRedaction.js';
import { createAgentRunValues } from '../../runValues.js';

import { registerServingConversation } from '../../servingConversation.js';

import { TOOL_TEARDOWN_STAGE_ID } from '../../run/eventStageIds.js';
import type { AgentContext } from '../contracts.js';
import { checkerGoverns } from '../../../../provider-contract/types.js';
import { projectSkillListingHistory } from '../../../../security/skillListingHistory.js';

export function initializeAgent(
  this: Pick<
    AgentContext,
    | 'beginIntegrityLedger'
    | 'buildChart'
    | 'checkpointFor'
    | 'configuration'
    | 'native'
    | 'ownTurnMethods'
    | 'resumeOwned'
    | 'runOwned'
    | 'runner'
    | 'toolSessions'
  >,
  ...args: AgentConstructorInputs
) {
  // Which conversation this instance's self-explain evidence belongs to —
  // held in a module registry, not on the class, so it is not public API
  // (`agent/servingConversation.ts`).
  registerServingConversation(this.runner, () => {
    const selected = this.native.runExecution().selected();
    const conversation = selected?.value.servingConversation;
    return {
      conversation,
      runId: selected?.context.runId ?? 'pending',
      ...(conversation?.startsWith('hosted:') === true && { oneShot: true }),
    };
  });
  configureAgent(this.configuration, this.runner, ...args);
  declareSetup(this.runner, {
    agent: true,
    custom: this.configuration.memories.some(isFlowchartMemory),
    model: () => configuredModel(modelSources(this.configuration)),
  });

  // Build the chart once. Private executable tool catalogs and their domain
  // handlers are initialized in the actual native component, shared with
  // its internal charts and isolated from other mounts and admissions.
  this.native.initChart(() => this.buildChart(), {
    runnerId: this.runner.id,
    compositionPath: [`Agent:${this.runner.id}`],
    initialize: () => {
      const values = createAgentRunValues({
        window: this.configuration.windowStrategy !== undefined,
        answerLayer: this.configuration.answerLayerOption !== undefined,
        sourceNotConsulted: this.configuration.answerLayerOption?.sourceNotConsulted === true,
      });
      this.beginIntegrityLedger(values);
      return values;
    },
    options: {
      readTracking: this.configuration.readTracking,
      writeTracking: this.configuration.writeTracking,
      commitValues: this.configuration.commitValues,
      writeProvenance: this.configuration.writeProvenance,
      ...this.configuration.argumentHandoffs,
    },
    componentSetup: (component, value, entry) => {
      const served =
        entry && entry.kind !== 'resume'
          ? openServedRun(this.configuration.answerValidationConfig)
          : undefined;
      if (served) component.onFinalize(() => served.close());
      const { reliabilityConfig, answerValidationConfig, evidenceGate } = this.configuration;
      if (reliabilityConfig && answerValidationConfig && !evidenceGate?.timeClaim) {
        const precheck = new ValidationPrecheck(answerValidationConfig.limits.maxCandidateBytes);
        value.validationPrecheck = precheck;
        // A failed or aborted call can settle without ever reaching Route.
        component.onFinalize(() => precheck.reset());
      }
      value.resources = componentResources(component, () => this.toolSessions());
      // The latest native view can outlive this leg. Retire both the reader and its pinned bytes.
      if (this.configuration.runConfigFn)
        component.onFinalize(() => {
          delete value.currentTurnData;
        });
      if (entry?.kind === 'resume') value.resources.expectAnswer();
      // A component has its own closure even when sibling agents share
      // a display name or runner. No opening event means no child handle.
      let mountedStart: string | undefined;
      const observers = agentComponentObservers(component, value, entry, {
        causal: this.configuration.memories.some((memory) => memory.type === 'causal'),
        window: this.configuration.windowStrategy !== undefined,
      });
      return {
        recorder: observers.recorder,
        bindScope: (scope) => {
          // No entry: mounted in a run this agent did not start. Refused as its
          // first stage opens, where the mounting run's recorders hear the name.
          if (entry === undefined) refuseMountedWrapper(this.configuration.aroundTurnPort);
          const run = this.native.runExecution().forScope(scope);
          served?.bind(scope as object, () => {
            const policy = run.value.redaction;
            return (
              run.own &&
              !run.retired &&
              policy?.coverage.state === 'declared-none' &&
              !policy.serving.active() &&
              policy.privateFields() === undefined
            );
          });
          value.resources?.bindReporter((status) =>
            captureLateEmitter(scope as object, TOOL_TEARDOWN_STAGE_ID)?.(
              'agentfootprint.tools.resource_restore',
              status,
            ),
          );
          bindScopeComputation(scope, {
            owner: component,
            ownsTurn: run.own,
            mountedTurn(type, stageId) {
              if (type === 'agentfootprint.agent.turn_start') mountedStart = stageId;
              if (type === 'agentfootprint.agent.turn_end') mountedStart = undefined;
              if (type === 'agentfootprint.agent.route_decided' && mountedStart)
                return entityId(run.context.runId, 'agent', 0, mountedStart);
              return;
            },
            retired: () => run.retired,
            emit: observers.emit,
          });
        },
      };
    },
  });
  const live = runnerLive(this.runner);
  if (live === undefined) throw new TypeError('Agent live taps were not initialized');
  const checker = this.configuration.permissionChecker;
  registerRunnerLive(this.runner, {
    ...live,
    skillListingView: (history, identity) =>
      checkerGoverns(checker, 'skill_read')
        ? projectSkillListingHistory(history, checker, identity)
        : Promise.resolve(history),
    turn: hostedTurns(this.native.runExecution(), {
      run: (run, input, options) => this.runOwned(run, input, options),
      resume: (run, checkpoint, input, options) =>
        this.resumeOwned(run, checkpoint, input, options),
      prepareResume: (checkpoint) => this.native.noteResumeTakenUp(checkpoint),
      checkpoint: (run) => this.checkpointFor(run),
      observe: (listener) => this.runner.on('*', listener),
      replaced: () => replacedTurnMethods(this.runner, this.ownTurnMethods),
    }),
    pause: {
      capture: (outcome) =>
        capturePauseOwnership(this.native.runExecution().selected()?.value, outcome),
      abandon: (checkpoint) =>
        this.native
          .runExecution()
          .withRun(() => abandonStoredPause(checkpoint, () => this.toolSessions())),
    },
  });
}
