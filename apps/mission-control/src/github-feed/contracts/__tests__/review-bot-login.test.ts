import { describe, expect, it } from 'vitest';

import {
  normalizedLoginSchema,
  reviewBotLoginsSchema,
} from '#src/github-feed/contracts/review-bot-login.ts';

describe('normalizedLoginSchema', () => {
  it.each([
    ['acme-review-bot', 'acme-review-bot'],
    ['Acme-Review-Bot[bot]', 'acme-review-bot'],
    ['  octo-bot[bot] ', 'octo-bot'],
  ])('reads %j as %j', (login, normalized) => {
    expect(normalizedLoginSchema.parse(login)).toBe(normalized);
  });
});

describe('reviewBotLoginsSchema', () => {
  it('normalises each login and drops repeats, keeping the order given', () => {
    expect(
      reviewBotLoginsSchema.parse([
        'Octo-Bot',
        'acme-bot[bot]',
        'octo-bot[bot]',
      ]),
    ).toEqual(['octo-bot', 'acme-bot']);
  });

  it.each([[''], ['[bot]'], ['has space'], ['-leading'], ['trailing-']])(
    'refuses %j, which GitHub could not have as a login',
    (login) => {
      expect(reviewBotLoginsSchema.safeParse([login]).success).toBe(false);
    },
  );
});
