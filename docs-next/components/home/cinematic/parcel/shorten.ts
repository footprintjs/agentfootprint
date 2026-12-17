/**
 * How a message is shortened to fit a tag. Pure string work, no drawing, so it is tested on its own. The rule: a cut is
 * never silent. Whatever is left out, the shown text ends in "…".
 */

/** How many characters a tag line holds, and how many lines a message gets. */
export const PER_LINE = 30;
export const LINES = 2;

/** Cuts `text` to `most` characters, the last one an ellipsis. */
export const cut = (text: string, most: number) => (text.length > most ? `${text.slice(0, most - 1)}…` : text);

/** The message in at most `LINES` lines of `PER_LINE` characters: by words where it has them, else cut where it must. */
export function linesOf(message: string): string[] {
  const words = message.replace(/\s+/g, ' ').trim();
  const lines: string[] = [];
  let rest = words;
  while (rest && lines.length < LINES) {
    if (rest.length <= PER_LINE) {
      lines.push(rest);
      rest = '';
      break;
    }
    const space = rest.lastIndexOf(' ', PER_LINE);
    const at = space > PER_LINE / 2 ? space : PER_LINE;
    lines.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) lines[LINES - 1] = cut(`${lines[LINES - 1] ?? ''}${lines[LINES - 1] ? ' ' : ''}${rest}`, PER_LINE);
  return lines;
}

/**
 * Whether what a tag shows of `message` is less than the message: the tag's lines left something out, or the text it
 * was handed had been cut already (it ends in "…"). A tag says so with its mark.
 */
export const shortened = (message: string) => linesOf(message).at(-1)?.endsWith('…') ?? false;
