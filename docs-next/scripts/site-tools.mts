/**
 * The tools the site's recorded agents register beside weather. The scripted models never call them; they are there
 * so a record shows that every registered tool is offered on each call.
 *
 * How it works registers weather and `SEARCH` only. How we debug and How it stands register all of `OTHER_TOOLS`.
 */
export const SEARCH = { name: 'search', description: 'Search the web', key: 'query' } as const;

export const OTHER_TOOLS = [
  SEARCH,
  { name: 'files', description: 'Read a file', key: 'path' },
  { name: 'calendar', description: 'List calendar events for a day', key: 'day' },
  { name: 'notes', description: 'Read saved notes', key: 'topic' },
] as const;
