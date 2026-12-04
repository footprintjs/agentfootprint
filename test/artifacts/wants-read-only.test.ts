import { expect, it } from 'vitest';
import { resolveToolWants } from '../../src/artifacts/wants.js';

it.each([{}, { list: undefined }])(
  'preserves the refusal for a reader without listing (%j)',
  async (methods) => {
    const result = await resolveToolWants(
      { get: async () => null, ...methods },
      { conversationId: 'run' },
      'reader',
      { item: 'sample' },
      { item: 'missing' },
    );
    expect(result).toMatchObject({
      ok: false,
      refusals: [
        {
          reason: 'missing-or-expired',
          detail:
            "'item' = missing does not resolve in this run's scope — expired, swept, or never stored here.",
        },
      ],
    });
  },
);
