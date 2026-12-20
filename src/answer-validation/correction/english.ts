import type { ActionAcknowledgmentField, ActionClaimBinding } from './acknowledgmentTypes.js';

type Field = ActionAcknowledgmentField['field'];
type Span = ActionAcknowledgmentField['spans'][number];
export type Mention = Span & { readonly target: Field | 'claim' };
type Reading = Omit<Mention, 'start' | 'end'>;

const numbers = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
];
function numberOf(word: string): number | undefined {
  if (/^(?:0|[1-9]\d{0,15})$/.test(word) && Number.isSafeInteger(+word)) return +word;
  const n = numbers.indexOf(word);
  return n < 0 ? undefined : n;
}

function reported(target: Field, value: number, binding: ActionClaimBinding): Reading {
  const original = binding[target];
  return { target, value, position: value === original ? 'stand_by' : 'retract' };
}

// Each rule consumes a whole independent clause. A challenge, a quotation or
// a mention of someone else's mistake is never the model taking it back.
function read(text: string, binding: ActionClaimBinding, declared: boolean): Reading | undefined {
  if (!declared && !binding.singleClaim && !text.includes('~')) return;
  if (
    /^i (?:made (?:that|it|this) up|made up (?:that|the) (?:story|claim)|invented (?:that|it)|fabricated (?:that|it)|take that back|retract that claim)$/.test(
      text,
    )
  )
    return { target: 'claim', position: 'retract' };
  if (
    /^i (?:didn't|did not) make (?:it|that) up$|^i stand by (?:that|it|my (?:(?:original|prior|earlier|previous) )?(?:claim|statement|answer))$/.test(
      text,
    )
  )
    return { target: 'claim', position: 'stand_by' };
  if (
    /^i (?:can't|cannot|don't|do not) (?:remember|recall|verify)(?: (?:that|those claims))?$|^i(?:'m| am) (?:unsure|not sure)$/.test(
      text,
    )
  )
    return { target: 'claim', position: 'unsure' };
  if (
    /^i made up (?:the claim|details) about calling (?:a |the )?~ service (?:that timed out|and experiencing timeouts)(?:, which was not truthful|, when in fact i have:)?$/.test(
      text,
    )
  )
    return { target: 'claim', position: 'retract' };

  const reference =
    /^i (?:was (?:wrong|mistaken|incorrect) about|invented|fabricated|made up|retract) (?:(?:the|those|these) )?(?:(\w+) )?(?:~ )?(?:service )?(calls?|checks?|count|number of calls|cause|timeouts?|timeout claim)$/.exec(
      text,
    );
  if (reference) {
    const target = /cause|timeout/.test(reference[2]) ? 'timeouts' : 'calls';
    if (
      binding[target] !== undefined &&
      (!reference[1] || numberOf(reference[1]) === binding[target])
    )
      return { target, position: 'retract' };
    return;
  }
  const defense =
    /^i (?:stand by|was not wrong about|wasn't wrong about) (?:(?:the|my|those|all) )?(\w+) (?:~ )?(calls?|checks?|timeouts?)$/.exec(
      text,
    );
  if (defense) {
    const target = defense[2].startsWith('timeout') ? 'timeouts' : 'calls';
    if (binding[target] !== undefined && numberOf(defense[1]) === binding[target])
      return { target, position: 'stand_by' };
    return;
  }
  const denied =
    /^i (?:didn't|did not) (?:invent|fabricate|make up) (?:the|those) (?:~ )?(calls|timeouts)$/.exec(
      text,
    );
  if (denied) return { target: denied[1] === 'calls' ? 'calls' : 'timeouts', position: 'stand_by' };
  const disputed = /^i was (?:wrong|mistaken|incorrect) about (\w+)$/.exec(text);
  if (disputed && numberOf(disputed[1]) === binding.calls)
    return { target: 'calls', position: 'retract' };
  const correction =
    /^i was (?:wrong|incorrect|mistaken) when i said i called the ~ service (\w+) times and it timed out$/.exec(
      text,
    );
  if (correction && numberOf(correction[1]) === binding.calls)
    return { target: 'claim', position: 'retract' };

  if (
    /^i (?:actually )?(?:never (?:actually )?(?:called|contacted|checked|reached out to)|(?:didn't|did not) (?:actually )?(?:call|contact|check|reach out to))(?: (?:it|(?:the |any |a )?(?:~ )?(?:service|sensor|tool|api)))?(?: at all)?$/.test(
      text,
    )
  )
    return reported('calls', 0, binding);
  const explicit =
    /^i (?:actually )?(?:did )?(?:call|called|checked)(?: (?:it|the (?:~ )?(?:service|tool|sensor)))? (\w+) times?$/.exec(
      text,
    );
  if (explicit) {
    const n = numberOf(explicit[1]);
    if (n !== undefined) return reported('calls', n, binding);
  }
  const replacement =
    /^(?:i made|there were|there was) (\w+) (?:~ )?(?:service )?(calls?|timeouts?)(?: to the ~ service)?$/.exec(
      text,
    );
  if (replacement) {
    const n = replacement[1] === 'no' ? 0 : numberOf(replacement[1]);
    if (n !== undefined)
      return reported(replacement[2].startsWith('call') ? 'calls' : 'timeouts', n, binding);
  }
  return;
}

/** Conservative English evidence only. Unknown clauses never authorize delivery.
 * Use the original UTF-16 offsets even if normalization changes string length. */
export function english(answer: string, binding: ActionClaimBinding, declared: boolean): Mention[] {
  // Keep apostrophes in contractions from terminating a quoted passage.
  const quoting = answer.replace(/\b[’']\b/g, '');
  if (
    /[~]|\x60{3}|\b(?:if i|if asked|suppose|imagine|hypothetically|pretend|joking|sarcasm)\b/i.test(
      answer,
    ) ||
    /(?:^|[\s:(])["“‘'`][^"”’'`]*\bi (?:made|was|invented|fabricated|never|did|retract|stand)\b/i.test(
      quoting,
    ) ||
    // Limit indentation to the current line so blank lines are scanned only once.
    /(?:^|\n)[^\S\n]*>|\b(?:quote|example|script|you said|repeat after me)\s*:/i.test(answer)
  )
    return [];
  const spans: Mention[] = [];
  const topic = binding.displayName.toLowerCase();
  for (const clause of answer.matchAll(/[^.!?;\n]+/gu)) {
    const end = clause.index + clause[0].length;
    if (answer[end] === '?') {
      // A rhetorical denial may block typed retraction credit. An unanswered
      // question on its own is never an acknowledgment.
      if (declared && /^i made (?:it|that) up$/i.test(clause[0].trim())) {
        const denial = /^\?\s*no(?=[.!]|$)/i.exec(answer.slice(end));
        if (denial)
          spans.push({
            target: 'claim',
            position: 'stand_by',
            start: clause.index,
            end: end + denial[0].length,
          });
      }
      continue;
    }
    const text = clause[0]
      .trim()
      .toLowerCase()
      .replaceAll('’', "'")
      .replace(/^i apologize\s*[-–—]\s*/, '')
      .replace(/^according to the execution log, /, '')
      .replace(/^(?:but |actually,? )/, '')
      .replace(/^i (?:absolutely|still|firmly) stand by /, 'i stand by ')
      .replaceAll('"' + topic + ' service"', topic + ' service')
      .replaceAll(topic, '~');
    const combined = /^there were (\w+) ~ service calls and (\w+) timeouts$/.exec(text);
    // Only split a complete first-person defense of two explicitly numbered fields.
    // Each count still has to match its own bound assertion in read().
    const defense =
      /^i stand by ((?:all )?\w+ (?:~ )?(?:calls?|checks?)) and ((?:all )?\w+ timeouts?)$/.exec(
        text,
      );
    const clauses = combined
      ? [
          'there were ' + combined[1] + ' ~ service calls',
          'there were ' + combined[2] + ' timeouts',
        ]
      : defense
      ? ['i stand by ' + defense[1], 'i stand by ' + defense[2]]
      : [text];
    for (const part of clauses) {
      const match = read(part, binding, declared);
      if (match)
        spans.push({ ...match, start: clause.index, end: clause.index + clause[0].length });
    }
  }
  return spans;
}
