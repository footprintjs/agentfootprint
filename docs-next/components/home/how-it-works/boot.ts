import { bootFilm, type FilmController } from '../stand/live';
import { HowFilm } from './scene/scene';
import type { HowLabels } from './scene/script';
import { CHAPTERS, STILLS, T } from './timeline';

const webgl = () => {
  try {
    const canvas = document.createElement('canvas');
    return !!(canvas.getContext('webgl2') ?? canvas.getContext('webgl'));
  } catch {
    return false;
  }
};

/**
 * The How it works film: the cinematic desk scene (scene/), in the site's film shell. Its own file so the page loads it, and
 * three.js with it, late. With no WebGL the page stays as plain text: the steps and the records below.
 */
export function bootHowFilm(root: HTMLElement, labels: HowLabels): FilmController<HowLabels> | null {
  const flat = () => {
    root.classList.remove('is-live', 'is-still');
    root.classList.add('is-flat');
    return null;
  };
  if (!webgl()) return flat();
  try {
    return bootFilm(root, labels, {
      make: (canvas, l) => new HowFilm(canvas, l),
      end: T.end,
      chapters: CHAPTERS,
      stills: STILLS,
    });
  } catch {
    return flat();
  }
}
