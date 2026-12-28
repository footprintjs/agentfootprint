/**
 * pausedSignInLink — the link of a sign-in question goes to the caller, and to nobody who only watches the run.
 *
 * Whoever holds the authorization URL can finish the sign-in (`identity/consent.ts`). A stage asks its question by
 * returning it, and the engine reports what the stage returned to every recorder (`onPause`), to those of
 * `runner.attach()` as well, before the caller gets the pause. So the question leaves the stage WITHOUT its link. The
 * link stays here, in memory beside the run, and the runner puts it back on the pause that it returns.
 *
 *  1. The stage asks ({@link withholdLink}, from `toolCalls/execution/credentialAdmission.ts`).
 *  2. The runner returns the pause ({@link giveLinksBack}, from `RunnerBase.ts` · `detectPause`). The caller, a host and
 *     a saved checkpoint get the question as they always did.
 *  3. Members that asked together wait in one checkpoint, and each has its link there. A resume answers one of them and
 *     the engine reports the next one, so the links are taken off again on the way in ({@link KeptLinks.takeOff}).
 *
 * An app can run an agent's chart with an executor of its own, or as a tool (`flowchartAsTool`). No runner returns that
 * pause, so nobody could put the link back: there the question keeps it. Who watches that executor is up to the app.
 *
 * `signInErrorLink.ts` does the same for the error of a missing sign-in.
 */
import type { FlowchartCheckpoint, RunEntry } from 'footprintjs';
import { CONSENT_PAUSE_KEY, CONSENT_URL_WITHHELD } from '../identity/consent.js';
import { withCheckpointData } from '../redaction/privateCaller.js';

/** The links of one run, each under the text that stands in the question instead. */
type Links = Map<string, string>;

/** The runs in flight that a runner follows, by run id. A flow and all its members have one. */
const runs = new Map<string, Links>();

/** Follows one run, from the moment the engine names it until it is over. */
export interface KeptLinks {
  /** The entry for the engine: the checkpoint of a resume without its links. The one given is not changed. */
  takeOff(entry: RunEntry): RunEntry;
  /** The engine named the run. */
  begin(runId: string): void;
  /** The run is over, and its pause was returned. */
  end(): void;
}

export function keepSignInLinks(): KeptLinks {
  const links: Links = new Map();
  let named: string | undefined;
  return {
    takeOff: (entry) =>
      entry.kind === 'resume' && entry.mode === 'fresh'
        ? { ...entry, checkpoint: eachQuestion(entry.checkpoint, (link) => putAway(links, link)) }
        : entry,
    begin(runId) {
      named = runId;
      runs.set(runId, links);
    },
    end() {
      if (named !== undefined) runs.delete(named);
    },
  };
}

/** The question as its stage returns it. It is unchanged when no runner follows the run. */
export function withholdLink<Question>(runId: string, question: Question): Question {
  const links = runs.get(runId);
  return links === undefined ? question : withLink(question, (link) => putAway(links, link));
}

/** The pause as the caller gets it: every open question with its link. */
export function giveLinksBack(runId: string, checkpoint: FlowchartCheckpoint): FlowchartCheckpoint {
  const links = runs.get(runId);
  if (links === undefined || links.size === 0) return checkpoint;
  return eachQuestion(checkpoint, (text) => links.get(text) ?? text);
}

/** Two members can ask for one service at the same time, so each link has a text of its own. */
function putAway(links: Links, link: string): string {
  const text = `${CONSENT_URL_WITHHELD} (${links.size + 1})`;
  links.set(text, link);
  return text;
}

type Change = (link: string) => string;

/**
 * Every question a checkpoint holds: the one that is asked, and those of the members that wait behind it. Without a
 * link it is the same checkpoint. A resume can be given anything, so this reads plain own data, runs no accessor, and
 * leaves every other shape to the engine, which refuses it.
 */
function eachQuestion(checkpoint: FlowchartCheckpoint, change: Change): FlowchartCheckpoint {
  const asked = withItsLink(checkpoint, change);
  const waiting = ownValue(asked, 'pendingPauses');
  if (!Array.isArray(waiting)) return asked;
  const changed = waiting.map((one: unknown) => withItsLink(one, change));
  return changed.every((one, index) => one === waiting[index])
    ? asked
    : withCheckpointData(asked, { pendingPauses: changed });
}

/** A checkpoint, or one member's part of it, with the link of its question changed. */
function withItsLink<Pause>(pause: Pause, change: Change): Pause {
  const question = ownValue(pause, 'pauseData');
  const changed = withLink(question, change);
  return changed === question
    ? pause
    : (withCheckpointData(pause as object, { pauseData: changed }) as Pause);
}

/** `question` with its link changed. Any other question is returned as it is. */
function withLink<Question>(question: Question, change: Change): Question {
  const consent = ownValue(question, CONSENT_PAUSE_KEY);
  const link = ownValue(consent, 'authorizationUrl');
  if (typeof link !== 'string') return question;
  return withCheckpointData(question as object, {
    [CONSENT_PAUSE_KEY]: withCheckpointData(consent as object, { authorizationUrl: change(link) }),
  }) as Question;
}

function ownValue(record: unknown, key: string): unknown {
  return record !== null && typeof record === 'object'
    ? Object.getOwnPropertyDescriptor(record, key)?.value
    : undefined;
}
