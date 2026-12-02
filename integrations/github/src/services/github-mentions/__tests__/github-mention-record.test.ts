import { mentionSchema } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import { GithubMentionRecord } from '#src/services/github-mentions/github-mention-record.ts';

describe('GithubMentionRecord.mentionsIn', () => {
  it('finds each login a text names, lowercased, once', () => {
    expect(
      GithubMentionRecord.mentionsIn(
        'Hi @Ada-Example and @grace-example, can @ada-example look?',
      ),
    ).toEqual([
      { handle: 'ada-example', quoted: false },
      { handle: 'grace-example', quoted: false },
    ]);
  });

  it('marks a login named only in a quoted line as quoted', () => {
    expect(
      GithubMentionRecord.mentionsIn(
        '> @ada-example said this before\nI agree with the above',
      ),
    ).toEqual([{ handle: 'ada-example', quoted: true }]);
  });

  it('keeps both ways a login is named when it is quoted and named afresh', () => {
    expect(
      GithubMentionRecord.mentionsIn(
        '> @ada-example said this before\n@ada-example what do you think?',
      ),
    ).toEqual([
      { handle: 'ada-example', quoted: true },
      { handle: 'ada-example', quoted: false },
    ]);
  });

  it.each([
    ['an email address', 'write to ada@example.com'],
    ['a team', 'ping @acme-widgets/storefront'],
    ['inline code', 'run `@ada-example` as a decorator'],
    ['a login that ends in a hyphen', 'see @ada-'],
  ])('does not take %s for a person', (_name, text) => {
    expect(GithubMentionRecord.mentionsIn(text)).toEqual([]);
  });
});

describe('GithubMentionRecord.from', () => {
  it('builds a record in the shape every provider shares', () => {
    const record = GithubMentionRecord.from({
      externalId: 'IC_1',
      url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
      kind: 'comment',
      author: {
        handle: 'grace-example',
        name: 'grace-example',
        accountType: 'User',
      },
      body: 'Could @ada-example take a look?',
      subject: 'acme-widgets/storefront#3 Fix the cart',
      createdAt: '2026-12-01T09:00:00Z',
    });

    expect(mentionSchema.parse(record)).toMatchObject({
      provider: 'github',
      text: 'Could @ada-example take a look?',
      mentions: [{ handle: 'ada-example', quoted: false }],
    });
  });

  it('reads a missing body as no text', () => {
    const record = GithubMentionRecord.from({
      externalId: 'PRR_1',
      url: 'https://github.com/acme-widgets/storefront/pull/3#pullrequestreview-1',
      kind: 'review',
      author: {
        handle: 'grace-example',
        name: 'grace-example',
        accountType: 'User',
      },
      body: null,
      subject: 'acme-widgets/storefront#3 Fix the cart',
      createdAt: '2026-12-01T09:00:00Z',
    });

    expect(record).toMatchObject({ text: '', mentions: [] });
  });
});
