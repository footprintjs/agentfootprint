import { copyJson } from '../../../lib/boundedJson.js';
import { assessmentDataFrom } from './compose.js';
import type { AnswerAssessment } from './types.js';

function own(row: unknown, key: string): unknown {
  return row && typeof row === 'object'
    ? Object.getOwnPropertyDescriptor(row, key)?.value
    : undefined;
}

const CONFIGURED = 'agentfootprint.agent.run_configured';
const START = 'agentfootprint.agent.turn_start';
const END = 'agentfootprint.agent.turn_end';

/** Bind the turn to its own run, never to the executor's snapshot id.
 * A legacy recording can have a single unmarked terminal. Never guess
 * between two owners or infer ownership from a truncated event suffix. */
function recordedLabel(state: Readonly<Record<string, unknown>>, events: unknown): unknown {
  if (events === undefined) return own(state, 'answerAssessment');
  if (!Array.isArray(events)) return;
  const size = events.length;
  if (size > 4096) return;
  if (size === 0) return own(state, 'answerAssessment');
  // null is a legacy opening without a run id. undefined means no opening.
  let owner: string | null | undefined;
  let terminal: { event: unknown; run: string | null; root: boolean } | undefined;
  for (let i = 0; i < size; i++) {
    const event = own(events, String(i));
    const type = own(event, 'type');
    if (type !== CONFIGURED && type !== START && type !== END) continue;
    const meta = own(event, 'meta');
    const root = own(meta, 'rootTurn');
    if (root !== undefined && root !== true) return;
    if (own(meta, 'mountedTurn') === true) {
      if (root) return;
      continue;
    }
    const id = own(meta, 'runId');
    if (id !== undefined && (typeof id !== 'string' || !id)) return;
    const run = id ?? null;
    if (type !== END) {
      if (terminal || (owner !== undefined && owner !== run)) return;
      owner = run;
      continue;
    }
    if (owner !== undefined && run !== owner) continue;
    if (terminal) {
      if (terminal.run !== run || terminal.root === (root === true)) return;
      if (terminal.root) continue;
    }
    terminal = { event, run, root: root === true };
  }
  return own(own(terminal?.event, 'payload'), 'answerAssessment');
}

/** A recorded label is historical evidence only. Never feed it to STAND.
 * Use only the terminal assessment of this turn, with no search backwards
 * for an older label when the last event has none. */
export function withOriginal(
  current: AnswerAssessment,
  state: Readonly<Record<string, unknown>>,
  events: unknown,
): AnswerAssessment {
  if (current.keptOut?.length) return current;
  try {
    const raw = recordedLabel(state, events);
    if (!raw) return current;
    const prior = assessmentDataFrom(copyJson(raw, 65536, false));
    if (!prior) return current;
    const { assessment, standing, ruleVersion = 1 } = prior;
    if (
      current.ruleVersion === ruleVersion &&
      current.standing === standing &&
      current.assessment === assessment
    )
      return current;
    return { ...current, original: { assessment, standing, ruleVersion } };
  } catch {
    return current;
  }
}
