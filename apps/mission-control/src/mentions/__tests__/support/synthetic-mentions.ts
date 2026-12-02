import type { Mention } from '@dash/integrations-core';

export const now = new Date('2026-12-01T12:00:00.000Z');

export const ada = {
  userId: '00000000-0000-4000-8000-0000000000a1',
  login: 'ada-example',
  accountId: 'acct-ada',
} as const;

/** Invented mentions of Ada Example, by default a comment from Grace Example written an hour ago. */
export class SyntheticMentions {
  static github(overrides: Partial<Mention> = {}): Mention {
    return {
      provider: 'github',
      externalId: 'IC_default',
      url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
      kind: 'comment',
      author: {
        handle: 'grace-example',
        name: 'grace-example',
        accountType: 'User',
      },
      text: 'Could @ada-example take a look at this?',
      mentions: [{ handle: ada.login, quoted: false }],
      subject: 'acme-widgets/storefront#3 Fix the cart',
      createdAt: '2026-12-01T11:00:00.000Z',
      ...overrides,
    };
  }

  static jira(overrides: Partial<Mention> = {}): Mention {
    return {
      provider: 'jira',
      externalId: 'example.atlassian.net/comment/1',
      url: 'https://example.atlassian.net/browse/DL-10?focusedCommentId=1',
      kind: 'comment',
      author: {
        handle: 'acct-grace',
        name: 'Grace Example',
        accountType: 'atlassian',
      },
      text: '@Ada Example is this ready?',
      mentions: [{ handle: ada.accountId, quoted: false }],
      subject: 'DL-10 Synthetic task',
      createdAt: '2026-12-01T11:00:00.000Z',
      ...overrides,
    };
  }
}
