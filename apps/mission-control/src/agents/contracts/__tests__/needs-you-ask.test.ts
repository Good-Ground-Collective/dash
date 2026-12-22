import { describe, expect, it } from 'vitest';

import { needsYouAskSchema } from '#src/agents/contracts/needs-you-ask.ts';

class NeedsYouAskFixture {
  static ask() {
    return {
      questionId: '6b1f6c1e-3b1c-4c33-9f1e-0c5f0c0a1b11',
      openedAt: '2026-05-01T10:00:00.000Z',
      context: 'Choosing a store for the new service.',
      blocking: true,
      questions: [
        {
          header: 'Database',
          question: 'Which database?',
          options: [{ label: 'Postgres' }, { label: 'SQLite' }],
        },
      ],
    };
  }

  static actions() {
    return [{ label: 'Open', url: 'https://example.com/a' }];
  }
}

describe('needsYouAskSchema', () => {
  it('keeps the actions an ask carries, unchanged', () => {
    const parsed = needsYouAskSchema.parse({
      ...NeedsYouAskFixture.ask(),
      actions: NeedsYouAskFixture.actions(),
    });

    expect(parsed.actions).toEqual(NeedsYouAskFixture.actions());
  });

  it('leaves actions out of an ask that has none', () => {
    const parsed = needsYouAskSchema.parse(NeedsYouAskFixture.ask());

    expect(parsed).not.toHaveProperty('actions');
  });
});
