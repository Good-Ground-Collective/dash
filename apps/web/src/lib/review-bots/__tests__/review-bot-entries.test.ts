import { describe, expect, it } from 'vitest';
import { ReviewBotEntries } from '#lib/review-bots/review-bot-entries.ts';

describe('ReviewBotEntries', () => {
  it('adds a login as Mission Control keeps it, last in the list', () => {
    expect(
      ReviewBotEntries.adding({
        logins: ['acme-review-bot'],
        input: '  Octo-Review-Bot[bot] ',
      }),
    ).toEqual({
      outcome: 'added',
      logins: ['acme-review-bot', 'octo-review-bot'],
    });
  });

  it('adds nothing for a blank input or a login already listed', () => {
    expect(ReviewBotEntries.adding({ logins: [], input: '  [bot]' })).toEqual({
      outcome: 'blank',
    });
    expect(
      ReviewBotEntries.adding({
        logins: ['acme-review-bot'],
        input: 'ACME-review-bot[bot]',
      }),
    ).toEqual({ outcome: 'listed', login: 'acme-review-bot' });
  });

  it('removes one login and keeps the others in order', () => {
    expect(
      ReviewBotEntries.removing({
        logins: ['a-bot', 'b-bot', 'c-bot'],
        login: 'b-bot',
      }),
    ).toEqual(['a-bot', 'c-bot']);
  });

  it('names how each kind of connection was made', () => {
    expect(ReviewBotEntries.kindLabel('owned')).toBe('GitHub App');
    expect(ReviewBotEntries.kindLabel('guest')).toBe('Guest token');
  });

  it('says whose list it is', () => {
    expect(ReviewBotEntries.provenance({ saved: false, count: 1 })).toMatch(
      /default/u,
    );
    expect(ReviewBotEntries.provenance({ saved: true, count: 0 })).toMatch(
      /No review bots/u,
    );
    expect(ReviewBotEntries.provenance({ saved: true, count: 2 })).toMatch(
      /show as bot verdicts/u,
    );
  });
});

describe('ReviewBotEntries.failure', () => {
  it.each([
    [400, /does not allow that as a login/u],
    [404, /no longer yours/u],
    [500, /could not be saved/u],
    [null, /could not be saved/u],
  ])('words a refusal with status %s', (status, wording) => {
    expect(ReviewBotEntries.failure(status)).toMatch(wording);
  });
});
