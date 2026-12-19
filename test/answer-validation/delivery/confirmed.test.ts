import { expect, it } from 'vitest';
import { run } from '../../../examples/features/153-settled-answer.js';

it('changes the confirmed request, holding the candidate and the station reading fixed', async () => {
  const temp = await run('Temperature now?');
  const rain = await run('Rain now?');
  const both = await run('Temperature and rain now?');
  const forecast = await run('Rain tomorrow?');
  expect(temp).toContain('72°F');
  expect(temp).not.toMatch(/rain/i);
  expect(rain).toContain('didn’t check rain');
  expect(rain).not.toContain('72');
  expect(both).toContain('72°F');
  expect(both).toContain('didn’t check rain');
  expect(both).toContain('Human judgment');
  expect(forecast).toEqual('Which station reading and date should I check?');
  expect([temp, rain, both, forecast].join(' ')).not.toMatch(/time(?:d)? out|three times/);
});
