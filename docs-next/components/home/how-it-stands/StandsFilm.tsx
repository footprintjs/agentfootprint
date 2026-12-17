'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { FilmStage } from '../stand/FilmStage';
import { ANSWER_CHECKS, RULE, RUN_LABEL, STANDING_WORDS, WHO, answerResult, captions } from './copy';
import { RAIL, STAND_CHAPTERS, T, type StandChapter } from './timeline';
import type { StandData } from './types';

const load = () => import('./boot').then(({ bootStandFilm }) => bootStandFilm);

/** Who decides at a stop, whether it is on, and the API, quietly. */
function Who({ id }: { readonly id: StandChapter }) {
  const who = WHO[id];
  if (!who) return null;
  return (
    <p className="st-who">
      <i>decides: {who.decides}</i>
      <i>{who.on}</i>
      <code>{who.api}</code>
    </p>
  );
}

/** Where an answer's claims are compared, who decides, and what happens next: one real run per stop. */
export function StandsFilm({ data }: { readonly data: StandData }) {
  const labels = useMemo(() => ({ data }), [data]);
  const caps = captions(data);
  const extra = (id: StandChapter) => {
    if (id === 'answer') {
      return (
        <ul className="st-checks">
          {ANSWER_CHECKS.map((check) => (
            <li key={check.name}>
              <b>{check.name}</b> <i>{check.mode}</i> <span>{answerResult(check, data)}</span>
              <code>{check.api}</code>
            </li>
          ))}
        </ul>
      );
    }
    if (id === 'standing') {
      return (
        <ul className="st-rule">
          {RULE.map((rung) => (
            <li key={rung.standing}>
              <i data-standing={rung.standing}>{STANDING_WORDS[rung.standing]}</i> <span>{rung.when}</span>
              <small>{RUN_LABEL[rung.run]}</small>
            </li>
          ))}
        </ul>
      );
    }
    if (id === 'ledger') {
      return (
        <p className="st-who">
          <i>checked-pass · checked-fail · not-applicable · unreachable</i>
          <code>agentfootprint.integrity.disposition</code>
        </p>
      );
    }
    if (id === 'limits') {
      return (
        <div className="sf-actions">
          <Link className="v2-button v2-button-primary" href="/how-we-debug" prefetch={false}>
            How we debug <span aria-hidden="true">→</span>
          </Link>
          <Link className="v2-button v2-button-quiet" href="/how-it-works" prefetch={false}>
            How it works
          </Link>
          <Link className="v2-button v2-button-quiet" href="#stand" prefetch={false}>
            Every check
          </Link>
        </div>
      );
    }
    return <Who id={id} />;
  };
  return (
    <FilmStage
      id="stands-film"
      className="hw-film st-film"
      label="Where an answer's claims are compared, as a film"
      labels={labels}
      load={load}
      stops={RAIL}
      end={T.end}
      skip={{ href: '#st-runs', label: 'Skip', more: 'to every run, as text' }}
      hero={
        <>
          <p className="sf-kicker">
            <span aria-hidden="true" /> How it stands
          </p>
          <h1>
            The model can say anything. <em>An answer stands on what the record holds.</em>
          </h1>
          <p className="sf-lede">
            Checks sit at three places: when the model calls a tool, when a result comes back, and when it gives the
            answer. Each stop is a real run of a small weather agent with a scripted model. Scroll to see where each
            claim is compared, who decides (code, a person, your app), and what happens next.
          </p>
          <p className="st-def">Honest, here, means a claim stays within its evidence. It does not mean the claim is true.</p>
          <div className="sf-actions">
            <button type="button" className="v2-button v2-button-primary" data-film-play data-play-idle="Play the checks">
              <span data-play-label>Play the checks</span>
            </button>
            <Link className="v2-button v2-button-quiet" href="#st-runs" prefetch={false}>
              Read every run <span aria-hidden="true">↓</span>
            </Link>
          </div>
          <p className="sf-hint" aria-hidden="true">
            <span className="sf-steps">
              <i />
              <i />
            </span>
            Scroll to see the checks
          </p>
        </>
      }
      line={
        <p className="sf-line hw-line" aria-hidden="true">
          <span data-lit="shape rule person">Calling a tool.</span> <span data-lit="result">Reading a result.</span>{' '}
          <span data-lit="answer standing ledger limits">Giving the answer.</span>
        </p>
      }
      caps={STAND_CHAPTERS.map((id, i) => ({ id, letter: String(i + 1), h: caps[id].h, s: caps[id].s, extra: extra(id) }))}
    />
  );
}
