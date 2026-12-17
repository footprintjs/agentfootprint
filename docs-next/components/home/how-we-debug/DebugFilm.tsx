'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { FilmStage } from '../stand/FilmStage';
import { GAP_PLAIN, MORE, READ_OF, captions } from './copy';
import { DEBUG_CHAPTERS, RAIL, T } from './timeline';
import type { DebugWalk, Read } from './types';

const load = () => import('./boot').then(({ bootDebugFilm }) => bootDebugFilm);

/** The read a stop made, quietly: that it only reads, and the call itself. */
function ReadLabel({ read }: { readonly read: Read }) {
  return (
    <p className="db-read">
      <i>pure read</i> <code>{read.call}</code>
    </p>
  );
}

/** One wrong answer, walked back to its cause, one read of the saved recording at a time. */
export function DebugFilm({ walk }: { readonly walk: DebugWalk }) {
  const labels = useMemo(() => ({ data: walk }), [walk]);
  const caps = captions(walk);
  const extra = (id: (typeof DEBUG_CHAPTERS)[number]) => {
    const read = READ_OF[id];
    if (id === 'saw') {
      return (
        <>
          <p className="db-gaps-title">What this cannot prove</p>
          <ul className="db-gaps">
            {walk.saw.gaps.map((gap) => (
              <li key={gap.gap}>{GAP_PLAIN[gap.gap] ?? gap.gap}</li>
            ))}
          </ul>
          <ReadLabel read={walk.saw} />
        </>
      );
    }
    if (read) return <ReadLabel read={walk[read]} />;
    if (id === 'more') {
      return (
        <ul className="db-more">
          {MORE.map((more) => (
            <li key={more.name}>
              <Link href={more.href} prefetch={false}>
                <code>{more.name}</code>
              </Link>
              {more.marks.map((mark) => (
                <i key={mark}>{mark}</i>
              ))}
            </li>
          ))}
        </ul>
      );
    }
    if (id === 'limits') {
      return (
        <div className="sf-actions">
          <Link className="v2-button v2-button-primary" href="/how-it-works" prefetch={false}>
            How it works <span aria-hidden="true">→</span>
          </Link>
          <Link className="v2-button v2-button-quiet" href="/how-it-stands" prefetch={false}>
            How it stands
          </Link>
          <Link className="v2-button v2-button-quiet" href="/docs/debug/debug" prefetch={false}>
            Docs
          </Link>
        </div>
      );
    }
    return null;
  };
  return (
    <FilmStage
      id="debug-film"
      className="hw-film db-film"
      label="How a wrong answer is walked back to its cause, as a film"
      labels={labels}
      load={load}
      stops={RAIL}
      end={T.end}
      skip={{ href: '#db-reads', label: 'Skip', more: 'to every read, as text' }}
      hero={
        <>
          <p className="sf-kicker">
            <span aria-hidden="true" /> How we debug
          </p>
          <h1>
            Walk a wrong answer back to its cause. <em>Every step only reads the recording.</em>
          </h1>
          <p className="sf-lede">
            One agent run, saved. The tool has a planted bug and the model is scripted. Scroll: each stop asks the
            saved recording one question with one of the library’s read tools, and shows its answer in plain words.
          </p>
          <div className="sf-actions">
            <button type="button" className="v2-button v2-button-primary" data-film-play data-play-idle="Play the walk back">
              <span data-play-label>Play the walk back</span>
            </button>
            <Link className="v2-button v2-button-quiet" href="#db-reads" prefetch={false}>
              Read every answer <span aria-hidden="true">↓</span>
            </Link>
          </div>
          <p className="sf-hint" aria-hidden="true">
            <span className="sf-steps">
              <i />
              <i />
            </span>
            Scroll to walk back
          </p>
        </>
      }
      line={
        <p className="sf-line hw-line" aria-hidden="true">
          <span data-lit="wrong">A wrong answer.</span>{' '}
          <span data-lit="who saw born tool explain">Read the recording back.</span>{' '}
          <span data-lit="more limits">Run again only when you must.</span>
        </p>
      }
      caps={DEBUG_CHAPTERS.map((id, i) => ({ id, letter: String(i + 1), h: caps[id].h, s: caps[id].s, extra: extra(id) }))}
    />
  );
}
