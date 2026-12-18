/**
 * The standing the check gives, as the foot of the record's header: the word, its plain reasons, the fields the plan
 * named and what each check decided, which checks could run on this record (only those the run counts as run), and
 * the code it is stored as. Every value comes from the run; the colours are the site's (`data-standing`).
 */
import { REASON_PLAIN, STANDING_WORDS, plainReason, plainStanding } from '../copy';
import type { HowRun } from '../types';
import { FILM_WORDS } from './labels';
import './standing.css';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text?: string) => {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export function standingFoot(run: HowRun): HTMLElement {
  const foot = el('div', 'hw-verdict');
  const head = el('p', 'hw-verdict-head');
  const word = el('span', 'hw-standing', STANDING_WORDS[run.standing] ?? run.standing);
  word.dataset.standing = run.standing;
  head.append(el('span', 'hw-verdict-title', FILM_WORDS.check), word);
  foot.append(head);

  const reasons = el('ul', 'hw-verdict-reasons');
  for (const reason of run.reasons.length ? run.reasons.map((r) => plainReason(r.reason, run)) : [plainStanding(run)]) reasons.append(el('li', '', reason));
  foot.append(reasons);

  /* with checking on, each field the plan named and what its check decided */
  const fields = run.plan?.fields ?? [];
  if (fields.length) {
    const list = el('p', 'hw-verdict-fields');
    list.append(el('span', 'hw-verdict-label', `${FILM_WORDS.fields}:`));
    for (const f of fields) {
      const pass = f.decision === 'checked-pass';
      const one = el('span', 'hw-verdict-field');
      one.dataset.mark = pass ? 'pass' : 'fail';
      one.append(el('b', '', pass ? '✓' : '✕'), ` ${f.key} · ${REASON_PLAIN[f.reason] ?? f.reason}`);
      list.append(one);
    }
    foot.append(list);
  }

  const ran = run.checks.filter((c) => c.ran > 0);
  const ranLine = ran.length
    ? `${FILM_WORDS.ran}: ${ran.map((c) => `${c.check} ${c.ran} of ${c.of}`).join(' · ')}`
    : `${FILM_WORDS.noneRan} (0 of ${run.checks.reduce((n, c) => n + c.of, 0)})`;
  const small = el('p', 'hw-verdict-ran', ranLine);
  small.append(' · ', el('code', '', `standing: ${run.standing}`));
  if (run.withheld && run.liveStanding === null) small.append(` · ${FILM_WORDS.savedRecording}`);
  foot.append(small);
  return foot;
}
