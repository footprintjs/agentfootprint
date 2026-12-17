import { bootFilm } from '../stand/live';
import { HowFilm, type HowLabels } from './film';
import { CHAPTERS, STILLS, T } from './timeline';

/** The How it works film. Its own file so the page loads it, and the engine, late. */
export const bootHowFilm = (root: HTMLElement, labels: HowLabels) =>
  bootFilm(root, labels, {
    make: (canvas, l) => new HowFilm(canvas, l),
    end: T.end,
    chapters: CHAPTERS,
    stills: STILLS,
  });
