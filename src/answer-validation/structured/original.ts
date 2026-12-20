import { copyJson } from '../../lib/boundedJson.js';
import { sameDecimalValue } from '../../lib/decimal.js';
import { utf8Length } from '../../lib/utf8.js';

// Inspect only valid JSON. Count object members outside strings before and
// after decoding. Any duplicate (including escaped spellings) loses a member.
// A lossy number or an ambiguous input can never establish "unchanged".
export function originalJson(json: string, value: unknown, limit: number): unknown {
  if (json.length > limit || utf8Length(json) > limit) return;
  try {
    const copy = copyJson(value, limit, true);
    let members = 0;
    for (let i = 0; i < json.length; i++) {
      if (json[i] === '"') {
        while (++i < json.length && json[i] !== '"') if (json[i] === '\\') i++;
      } else if (json[i] === ':') members++;
      else if (json[i] === '-' || (json[i] >= '0' && json[i] <= '9')) {
        const start = i;
        while (i + 1 < json.length && /[0-9eE.+-]/u.test(json[i + 1])) i++;
        const token = json.slice(start, i + 1);
        const number = Number(token);
        if (
          (Number.isInteger(number) && !Number.isSafeInteger(number)) ||
          !sameDecimalValue(token, String(number))
        )
          return;
      }
    }
    const count = (item: unknown): void => {
      if (!item || typeof item !== 'object') return;
      if (!Array.isArray(item)) members -= Object.keys(item).length;
      for (const child of Object.values(item)) count(child);
    };
    count(copy);
    return members === 0 ? copy : undefined;
  } catch {
    return;
  }
}
