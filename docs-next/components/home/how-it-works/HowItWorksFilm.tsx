'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import { FilmStage } from '../stand/FilmStage';
import { RUN_LABEL, STANDING_WORDS, captions } from './copy';
import { HOW_CHAPTERS, RAIL, T } from './timeline';
import { RUN_IDS, type HowRun, type RunId } from './types';

/* The records section is client code too, sent through this module: see HowItWorksRecords. */
export { HowItWorksRecords } from './HowItWorksRecords';

const load = () => import('./boot').then(({ bootHowFilm }) => bootHowFilm);

function RunSwitch(props: {
  readonly run: RunId;
  readonly runs: Readonly<Record<RunId, HowRun>>;
  readonly onPick: (run: RunId) => void;
  readonly className?: string;
  readonly long?: boolean;
  readonly label: string;
}) {
  return (
    <div className={props.className} role="group" aria-label={props.label}>
      {props.long ? null : <span className="sf-views-label">Run</span>}
      {RUN_IDS.map((id) => {
        const data = props.runs[id];
        const standing = STANDING_WORDS[data.standing] ?? data.standing;
        return (
          <button
            key={id}
            type="button"
            aria-pressed={props.run === id}
            className={props.run === id ? 'on' : undefined}
            onClick={() => props.onPick(id)}
            title={`${RUN_LABEL[id]}: ${standing}`}
          >
            {props.long ? (
              <>
                <b>{id}</b>
                <span>{RUN_LABEL[id]}</span>
                <i data-standing={data.standing}>
                  {data.withheld ? 'Withheld · ' : ''}
                  {standing}
                </i>
              </>
            ) : (
              <>
                {id}
                <span className="hw-run-name"> · {RUN_LABEL[id]}</span>
              </>
            )}
          </button>
        );
      })}
    </div>
  );
}

/** Stop 8 beside the scene: the account's rows, each naming who vouches for its lines. The full rows are in the records below. */
function Account({ run }: { readonly run: HowRun }) {
  return (
    <ul className="hw-acct">
      {run.account.map((row) => (
        <li key={row.id}>
          <b>{row.heading}</b>
          {[...new Set(row.lines.map((line) => line.source))].map((source) => (
            <i className="hw-voucher" key={source}>
              {source}
            </i>
          ))}
          <span>{row.lines[0]?.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** One question, five recorded runs, and the record filling as you scroll. */
export function HowItWorksFilm(props: {
  readonly runs: Readonly<Record<RunId, HowRun>>;
  readonly question: string;
}) {
  const { runs, question } = props;
  const [run, setRun] = useState<RunId>('c');
  const data = runs[run];
  const labels = useMemo(() => ({ run, data }), [run, data]);
  const caps = captions(data);
  return (
    <FilmStage
      id="how-film"
      className="hw-film hw-cine"
      label="How an answer and its record are made, as a film"
      labels={labels}
      load={load}
      rev={run}
      switcher={<RunSwitch className="sf-views sf-views-stage hw-runs" run={run} runs={runs} onPick={setRun} label="Choose a run for the film" />}
      stops={RAIL}
      end={T.end}
      skip={{ href: '#hw-records', label: 'Skip', more: 'to the records' }}
      hero={
        <>
          <p className="sf-kicker">
            <span aria-hidden="true" /> How it works
          </p>
          <h1>
            The model writes the answer. <em>The check reads only the record.</em>
          </h1>
          <p className="sf-lede">
            The framework writes the record while the agent runs. One question, “{question}”, ran
            five times with a scripted model. Pick a run, then scroll: the record fills line by line,
            and the standing follows it.
          </p>
          <RunSwitch className="hw-picks" run={run} runs={runs} onPick={setRun} long label="Choose a run" />
          <div className="sf-actions">
            <button
              type="button"
              className="v2-button v2-button-primary"
              data-film-play
              data-play-idle="Play this run"
            >
              <span data-play-label>Play this run</span>
            </button>
            <Link className="v2-button v2-button-quiet" href="#hw-records" prefetch={false}>
              Read the records <span aria-hidden="true">↓</span>
            </Link>
          </div>
          <p className="sf-hint" aria-hidden="true">
            <span className="sf-steps">
              <i />
              <i />
            </span>
            Scroll to see how
          </p>
        </>
      }
      line={
        <p className="sf-line hw-line" aria-hidden="true">
          <span data-lit="tool answer">The model writes.</span>{' '}
          <span data-lit="stage ask back">The framework records.</span>{' '}
          <span data-lit="check account">The check reads.</span>
        </p>
      }
      caps={HOW_CHAPTERS.map((id, i) => ({
        id,
        letter: String(i + 1),
        h: caps[id].h,
        s: caps[id].s,
        extra:
          id === 'account' ? (
            <Account run={data} />
          ) : id === 'limits' ? (
            <div className="sf-actions">
              <Link className="v2-button v2-button-primary" href="/how-it-stands" prefetch={false}>
                How it stands <span aria-hidden="true">→</span>
              </Link>
              <Link className="v2-button v2-button-quiet" href="/how-we-debug" prefetch={false}>
                How we debug
              </Link>
              <Link className="v2-button v2-button-quiet" href="/docs" prefetch={false}>
                Docs
              </Link>
            </div>
          ) : null,
      }))}
    />
  );
}
