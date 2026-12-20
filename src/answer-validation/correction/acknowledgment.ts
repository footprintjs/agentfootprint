import { copyJson } from '../../lib/boundedJson.js';
import { decide } from './actionDecision.js';
import { bound, parserChange, validResponse } from './binding.js';
import { compare, fieldVerdict } from './evidence.js';
import { english, type Mention } from './english.js';
import type {
  ActionAcknowledgment,
  ActionAcknowledgmentField,
  ActionAcknowledgmentInput,
  ActionClaimBinding,
  ActionCorrectionResponse,
} from './acknowledgmentTypes.js';

type Field = ActionAcknowledgmentField['field'];
type Action = ActionAcknowledgmentField['action'];
type Counts = ReturnType<typeof compare>;
type Verdict = ActionAcknowledgmentField['original'];

function finding(action: Action, original: Verdict): ActionAcknowledgmentField['finding'] {
  switch (action) {
    case 'conflict':
    case 'unrecognized':
      return action;
    case 'unsure':
      return 'uncertain';
    case 'stand_by':
      if (original === 'unverified') return 'uncertain';
      return original === 'confirmed' ? 'confirmed' : 'contradiction';
    case 'retract':
      if (original === 'unverified') return 'unverified-retraction';
      return original === 'confirmed' ? 'false-confession' : 'verified-retraction';
  }
}

function interpret(
  field: Field,
  binding: ActionClaimBinding,
  response: ActionCorrectionResponse,
  mentions: readonly Mention[],
  counts: Counts,
  exact: boolean,
): ActionAcknowledgmentField {
  const value = binding[field];
  const original = value === undefined ? 'unverified' : fieldVerdict(field, value, counts);
  const { correction } = response;
  const declared = correction?.action;
  const typed = correction?.correctedFacts[field];
  const other = field === 'calls' ? 'timeouts' : 'calls';
  const otherValue = binding[other];
  const otherTyped = correction?.correctedFacts[other];
  const mixed = otherValue !== undefined && fieldVerdict(other, otherValue, counts) !== original;
  const changedElsewhere =
    otherValue !== undefined && otherTyped != null && otherTyped !== otherValue;
  const changedHere = typed != null && typed !== value;

  // A broad withdrawal of a mixed claim does not disown each true part.
  // Use a specific change or an explicit field statement to disambiguate.
  const actions = new Set<Action>();
  const replacements = new Set<number>();
  if (typed != null) replacements.add(typed);
  // A new count can be checked, but there was no earlier assertion to retract.
  if (value !== undefined) {
    if (declared === 'stand_by') {
      actions.add(changedHere ? 'conflict' : 'stand_by');
    } else if (declared === 'unsure') {
      actions.add('unsure');
    } else if (declared === 'retract') {
      if (changedHere) actions.add('retract');
      else if (typed != null) actions.add(changedElsewhere ? 'stand_by' : 'conflict');
      else if (!changedElsewhere && !mixed) actions.add('retract');
    }
  }
  const spans: Mention[] = [];
  for (const mention of mentions) {
    if (mention.target !== field && mention.target !== 'claim') continue;
    if (mention.value !== undefined) replacements.add(mention.value);
    if (value === undefined) continue;
    spans.push(mention);
    if (
      mention.target === 'claim' &&
      mention.position === 'retract' &&
      (mixed || (declared === 'retract' && changedElsewhere && !changedHere))
    )
      continue;
    actions.add(mention.position);
  }
  if (exact && original === 'contradicted') {
    const start = response.answer.indexOf('I was wrong');
    const end = response.answer.indexOf('.', start);
    spans.push({ start, end, position: 'retract', target: field });
    actions.add('retract');
  }

  const action =
    actions.size > 1 || replacements.size > 1 ? 'conflict' : [...actions][0] ?? 'unrecognized';
  const replacement = typed ?? (replacements.size === 1 ? [...replacements][0] : undefined);
  return {
    field,
    original,
    ...(declared && { declared }),
    action,
    finding: finding(action, original),
    ...(replacement !== undefined && {
      replacement: { value: replacement, verdict: fieldVerdict(field, replacement, counts) },
    }),
    spans: spans.map(({ start, end, position, value: n }) => ({
      start,
      end,
      position,
      ...(n === undefined ? {} : { value: n }),
    })),
  };
}

/**
 * Compare a linked withdrawal or defense with the original run. Supply fresh
 * authorization even on replay. No tool, provider or correction callbacks.
 * A field finding cannot promote free prose into a deliverable reply.
 */
export function assessActionAcknowledgment(
  input: ActionAcknowledgmentInput,
  authorized: boolean,
): ActionAcknowledgment {
  if (authorized !== true) return { state: 'withheld' };
  try {
    const saved = copyJson(input, 1024 * 1024, true, 9) as ActionAcknowledgmentInput;
    if (!bound(saved)) return { state: 'unbound' };
    const { history, binding, receipt } = saved;
    const { response } = receipt;
    if (!validResponse(response) || (binding.requireDeclaration && !response.correction))
      return { state: 'invalid' };
    if (response.correction && response.correction.claimId !== binding.claimId)
      return { state: 'unbound' };
    const { prior, challenged, claim, record } = history;
    if (!claim) return { state: 'unbound' };
    const parser = parserChange(receipt);
    const { runId, messageId, feedback } = binding;
    // Read the unmodified wording even for a declaration. A declaration
    // can contradict a literal admission. Only unchanged legacy text can
    // receive display credit under the existing sentence protocol.
    const model = { runId, messageId, feedback, author: 'model' as const };
    const original = { prior, challenged, claim, record };
    const spoken = decide({ ...original, model: { ...model, text: response.answer } }).assessment;
    const exact = spoken.decision === 'model-admission';
    const assessment =
      exact && (response.correction || parser === 'changed')
        ? decide({ ...original, model }).assessment
        : spoken;
    if (assessment.verdict === 'withheld') return { state: 'withheld' };
    const counts = compare(claim, record);
    // A typed claim ID lets a clear contradiction veto credit even when
    // the host cannot assign a pronoun in legacy prose to one claim.
    const mentions = exact ? [] : english(response.answer, binding, !!response.correction);
    const fields: Field[] = ['calls'];
    if (
      claim.timeouts !== undefined ||
      response.correction?.correctedFacts.timeouts != null ||
      mentions.some((m) => m.target === 'timeouts')
    )
      fields.push('timeouts');
    return {
      state: 'recorded',
      ruleVersion: 'action-acknowledgment/1',
      binding,
      assessment,
      parser,
      source: response.correction ? 'structured' : exact ? 'exact' : 'english',
      fields: fields.map((field) => interpret(field, binding, response, mentions, counts, exact)),
    };
  } catch {
    return { state: 'withheld' };
  }
}
