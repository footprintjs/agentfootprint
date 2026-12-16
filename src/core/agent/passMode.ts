import type { FlowchartCheckpoint } from 'footprintjs';
import { AGENT_CHECKPOINT_VERSION } from '../runCheckpointTypes.js';
import { withCheckpointData } from '../../redaction/privateCaller.js';
import { ownField, toolDomainStateOf } from './checkpointDomain.js';
import { restoredIdentityOf, sameIdentity } from './callerIdentity.js';

export const PASS_ID = 'sf-react-pass';
export const PASS_MODE = 'dynamic-whole-pass';

export function passModeFields(mode: string) {
  return mode === PASS_MODE ? ({ passMode: PASS_MODE } as const) : {};
}

function refuse(): never {
  throw new TypeError('ReAct checkpoint mode or native pass path is inconsistent.');
}

/** Old conversation carriers stay on old charts. A new mode must opt in at both ends. */
export function requirePassMode(state: object, mode: string) {
  const binding = Object.getOwnPropertyDescriptor(state, 'passMode');
  if (
    mode === PASS_MODE ? binding?.value !== PASS_MODE || !binding.enumerable : binding !== undefined
  )
    refuse();
}

/** The root owns caller and session admission. A native pause inside a pass has
 * newer conversation and tool state, before the pass output mapper has run.
 * Read just the direct Agent mount. No recursive lookup or old-leg result copy.
 * As with every raw Agent checkpoint the host owns authentic storage. */
export function activePass(checkpoint: FlowchartCheckpoint, mode: string) {
  const root = ownField(checkpoint, 'sharedState');
  if (!root || typeof root !== 'object') refuse();
  requirePassMode(root, mode);
  const path = ownField(checkpoint, 'subflowPath');
  const states = ownField(checkpoint, 'subflowStates');
  const hasMount = states !== undefined && states !== null && Object.hasOwn(states, PASS_ID);
  const stage = ownField(checkpoint, 'pausedStageId');
  if (mode !== PASS_MODE) {
    if (
      hasMount ||
      (Array.isArray(path) && ownField(path, '0') === PASS_ID) ||
      (typeof stage === 'string' && stage.startsWith(PASS_ID + '/'))
    )
      refuse();
    return;
  }
  if (
    !hasMount ||
    !Array.isArray(path) ||
    path.length !== 1 ||
    ownField(path, '0') !== PASS_ID ||
    ownField(checkpoint, 'agentCheckpointVersion') !== AGENT_CHECKPOINT_VERSION ||
    stage !== PASS_ID + '/tool-calls' ||
    ownField(checkpoint, 'invokerStageId') !== PASS_ID + '/sf-route'
  )
    refuse();
  const execution = ownField(checkpoint, 'pausedExecution');
  const runtime = execution && ownField(execution, 'runtimeStageId');
  if (typeof runtime !== 'string' || !/^sf-react-pass\/tool-calls#\d+$/.test(runtime)) refuse();
  const pass = toolDomainStateOf(checkpoint, PASS_ID);
  if (!pass || ownField(pass, 'passDisposition') !== 'repeat') refuse();
  requirePassMode(pass, mode);
  const before = restoredIdentityOf(root),
    after = restoredIdentityOf(pass);
  if (
    !before ||
    !after ||
    before === 'malformed' ||
    after === 'malformed' ||
    !sameIdentity(before, after) ||
    ownField(root, 'runSessionId') !== ownField(pass, 'runSessionId') ||
    ownField(root, 'runIdentitySource') !== ownField(pass, 'runIdentitySource') ||
    ownField(root, 'iteration') !== ownField(pass, 'beforePass_iteration')
  )
    refuse();
  return pass;
}

/** Apply an existing domain check/edit to one active pass, retaining the original root. */
export function updatePass(
  checkpoint: FlowchartCheckpoint,
  mode: string,
  change: (value: FlowchartCheckpoint) => FlowchartCheckpoint,
) {
  const state = activePass(checkpoint, mode);
  if (!state) return change(checkpoint);
  const states = checkpoint.subflowStates;
  if (!states) refuse();
  const updated = change(withCheckpointData(checkpoint, { sharedState: state })).sharedState;
  return updated === state
    ? checkpoint
    : withCheckpointData(checkpoint, {
        subflowStates: withCheckpointData(states, { [PASS_ID]: updated }),
      });
}
