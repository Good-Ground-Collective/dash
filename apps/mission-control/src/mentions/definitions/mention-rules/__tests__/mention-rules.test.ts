import type { Mention } from '@dash/integrations-core';
import { describe, expect, it } from 'vitest';

import {
  ada,
  now,
  SyntheticMentions,
} from '#src/mentions/__tests__/support/synthetic-mentions.ts';
import { mentionRules } from '#src/mentions/definitions/mention-rules/mention-rules.ts';

class Dropped {
  static by(mention: Mention, recipient: string): string[] {
    return mentionRules
      .filter((rule) =>
        rule.drops({ mention, recipient: { handle: recipient }, now }),
      )
      .map(({ id }) => id);
  }

  static github(overrides: Partial<Mention>): string[] {
    return Dropped.by(SyntheticMentions.github(overrides), ada.login);
  }

  static jira(overrides: Partial<Mention>): string[] {
    return Dropped.by(SyntheticMentions.jira(overrides), ada.accountId);
  }
}

class Authors {
  static of(
    handle: string,
    accountType: string | null,
    name = handle,
  ): Mention['author'] {
    return { handle, name, accountType };
  }
}

describe('mentionRules', () => {
  it('lists each rule once, each with a description', () => {
    expect(mentionRules.map(({ id }) => id)).toEqual([
      'bot-author',
      'jira-automation-author',
      'own-text',
      'review-request',
      'not-mentioned',
      'quoted-only',
      'older-than-seven-days',
    ]);
    expect(mentionRules.every(({ description }) => description !== '')).toBe(
      true,
    );
  });

  it('drops nothing that a person wrote to the person this week', () => {
    expect(Dropped.github({})).toEqual([]);
    expect(Dropped.jira({})).toEqual([]);
  });
});

describe('mentionRules bot-author', () => {
  it.each([
    ['an account of type Bot', Authors.of('some-app', 'Bot')],
    ['a login ending in [bot]', Authors.of('widget-sync[bot]', 'User')],
    ['Dependabot', Authors.of('dependabot', 'User')],
    ['Renovate', Authors.of('Renovate', 'User')],
    ['GitHub Actions', Authors.of('github-actions', null)],
    ['Dependabot as its bot account', Authors.of('dependabot[bot]', 'Bot')],
  ])('drops %s', (_name, who) => {
    expect(Dropped.github({ author: who })).toContain('bot-author');
  });

  it('keeps a person whose login only resembles a bot', () => {
    expect(
      Dropped.github({ author: Authors.of('renovate-fan', 'User') }),
    ).toEqual([]);
  });
});

describe('mentionRules jira-automation-author', () => {
  it.each([
    ['an app account', Authors.of('acct-app', 'app', 'Widget Sync')],
    [
      'Automation for Jira',
      Authors.of('acct-automation', 'atlassian', 'Automation for Jira'),
    ],
  ])('drops %s', (_name, who) => {
    expect(Dropped.jira({ author: who })).toContain('jira-automation-author');
  });

  it('keeps a portal customer, who is a person', () => {
    expect(
      Dropped.jira({ author: Authors.of('acct-customer', 'customer') }),
    ).toEqual([]);
  });
});

describe('mentionRules own-text', () => {
  it('drops what the person wrote themselves, without regard to case', () => {
    expect(
      Dropped.github({ author: Authors.of('Ada-Example', 'User') }),
    ).toContain('own-text');
    expect(
      Dropped.jira({ author: Authors.of('acct-ada', 'atlassian') }),
    ).toContain('own-text');
  });
});

describe('mentionRules review-request', () => {
  it('drops the notice that a review was requested', () => {
    expect(Dropped.github({ kind: 'review-request' })).toEqual([
      'review-request',
    ]);
  });
});

describe('mentionRules not-mentioned', () => {
  it('drops text that names only someone else', () => {
    expect(
      Dropped.github({
        mentions: [{ handle: 'someone-else', quoted: false }],
      }),
    ).toEqual(['not-mentioned', 'quoted-only']);
  });
});

describe('mentionRules quoted-only', () => {
  it('drops a mention that appears only in quoted text', () => {
    expect(
      Dropped.github({ mentions: [{ handle: ada.login, quoted: true }] }),
    ).toEqual(['quoted-only']);
  });

  it('keeps a mention that is also made outside the quote', () => {
    expect(
      Dropped.github({
        mentions: [
          { handle: ada.login, quoted: true },
          { handle: ada.login, quoted: false },
        ],
      }),
    ).toEqual([]);
  });
});

describe('mentionRules older-than-seven-days', () => {
  it('drops a mention written more than seven days ago', () => {
    expect(Dropped.github({ createdAt: '2026-11-24T11:59:59.000Z' })).toEqual([
      'older-than-seven-days',
    ]);
  });

  it('keeps one written exactly seven days ago', () => {
    expect(Dropped.github({ createdAt: '2026-11-24T12:00:00.000Z' })).toEqual(
      [],
    );
  });
});
