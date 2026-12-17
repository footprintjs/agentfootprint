/**
 * The record's vocabulary, shared by both internals films (/how-it-works and /how-we-debug): who a line came from, the
 * framework's steps by the stage names the record uses, and values in plain words. One set of words, so the same line
 * reads the same on both pages. Every value comes from a page's generated data; only the words around it are here.
 */
import type { LineFrom } from './floor';

/** The small badge on a line: who it came from. */
export const BADGE: Record<LineFrom, string> = {
  person: 'you',
  model: 'model’s words',
  tool: 'tool',
  'tool-declaration': 'tool',
  framework: 'framework',
  app: 'your app',
  verifier: 'field check',
};

/** The framework's steps, by the stage names the record uses. */
export const STEP_WORDS: Record<string, string> = {
  seed: 'Start',
  context: 'Get ready',
  'call-llm': 'Ask the model',
  'tool-calls': 'Use the tool',
  'sf-route': 'Decide next',
  Final: 'Check',
};
/** `{"city":"SF","tempF":72}` → `SF, 72°F`. A declared absence → what it found. Anything else stays as it is. */
export function plainValues(text: string): string {
  try {
    const value = JSON.parse(text) as unknown;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const record = value as Record<string, unknown>;
      if (record.af_absent === true) return String(record.outcome ?? 'nothing found').replaceAll('_', ' ');
      return Object.entries(record).map(([k, v]) => (typeof v === 'number' && /F$/.test(k) ? `${v}°F` : String(v))).join(', ');
    }
  } catch {
    /* not JSON, or cut short by the record: a declared absence still says what it found */
    if (text.startsWith('{"af_absent":true')) return (/"outcome":"([^"]+)"/.exec(text)?.[1] ?? 'nothing found').replaceAll('_', ' ');
  }
  return text;
}
/** `weather({"city":"SF"})` → `weather (SF)`. */
export function plainCall(text: string): string {
  const open = text.indexOf('(');
  if (open < 0 || !text.endsWith(')')) return text;
  return `${text.slice(0, open)} (${plainValues(text.slice(open + 1, -1))})`;
}
