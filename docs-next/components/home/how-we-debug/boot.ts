import { bootFilm, type FilmController } from '../stand/live';
import { DebugFloor } from './scene/scene';
import type { DebugLabels } from './scene/script';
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
 * The How we debug film: the clay floor (scene/, on the pieces in ../clay/), in the site's film shell. Its own file so
 * the page loads it, and three.js with it, late. With no WebGL the page stays as plain text: the steps and the reads below.
 */
export function bootDebugFilm(root: HTMLElement, labels: DebugLabels): FilmController<DebugLabels> | null {
  const flat = () => {
    root.classList.remove('is-live', 'is-still');
    root.classList.add('is-flat');
    return null;
  };
  if (!webgl()) return flat();
  try {
    return bootFilm(root, labels, {
      make: (canvas, l) => new DebugFloor(canvas, l),
      end: T.end,
      chapters: CHAPTERS,
      stills: STILLS,
    });
  } catch {
    return flat();
  }
}
