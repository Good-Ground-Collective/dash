import { describe, expect, it } from 'vitest';
import type { PullDetails } from '#lib/api/pull-details/pull-details-contracts.ts';
import { PullConversation } from '#lib/pull-view/pull-conversation.ts';

const now = new Date('2026-11-27T12:00:00Z');

const noDetails: PullDetails = {
  id: 'PR_1',
  connectionKind: 'owned',
  comments: [],
  reviews: [],
  reviewers: [],
  requestedReviewers: [],
  closingIssues: [],
  truncated: false,
};

class Conversations {
  static of(overrides: Partial<PullDetails> = {}) {
    return new PullConversation({
      details: { ...noDetails, ...overrides },
      now,
    }).summary();
  }

  static person(login: string) {
    return { login, avatarUrl: null };
  }

  static comment(props: {
    login: string;
    body: string;
    bodyHtml?: string;
    at: string;
  }) {
    return {
      author: Conversations.person(props.login),
      body: props.body,
      bodyHtml: props.bodyHtml ?? '',
      createdAt: new Date(props.at),
      url: `https://example.test/acme-labs/api/pull/42#c-${props.login}`,
    };
  }

  static review(props: {
    login: string;
    state: PullDetails['reviews'][number]['state'];
    at: string | null;
  }) {
    return {
      author: Conversations.person(props.login),
      state: props.state,
      body: '',
      bodyHtml: '',
      submittedAt: props.at === null ? null : new Date(props.at),
      url: `https://example.test/acme-labs/api/pull/42#r-${props.login}`,
    };
  }
}

describe('PullConversation', () => {
  it('merges comments and reviews, oldest first, with each body as GitHub rendered it', () => {
    const { entries } = Conversations.of({
      comments: [
        Conversations.comment({
          login: 'ada',
          body: '**line one**\nline two',
          bodyHtml: '<p><strong>line one</strong><br>line two</p>',
          at: '2026-11-27T10:00:00Z',
        }),
        Conversations.comment({
          login: 'linus',
          body: 'first',
          at: '2026-11-26T10:00:00Z',
        }),
      ],
      reviews: [
        Conversations.review({
          login: 'grace',
          state: 'CHANGES_REQUESTED',
          at: '2026-11-27T09:00:00Z',
        }),
      ],
    });

    expect(entries.map((entry) => [entry.kind, entry.author.name])).toEqual([
      ['comment', 'linus'],
      ['review', 'grace'],
      ['comment', 'ada'],
    ]);
    expect(entries[1]).toMatchObject({
      stateLabel: 'Changes requested',
      tone: 'warn',
      when: '3 hours ago',
    });
    expect(entries[0]?.stateLabel).toBeNull();
    expect(entries[2]).toMatchObject({
      body: '**line one**\nline two',
      bodyHtml: '<p><strong>line one</strong><br>line two</p>',
    });
  });
});

describe('PullConversation review states', () => {
  it('labels each review state', () => {
    const states = [
      'APPROVED',
      'CHANGES_REQUESTED',
      'COMMENTED',
      'DISMISSED',
    ] as const;

    const { entries } = Conversations.of({
      reviews: states.map((state, index) =>
        Conversations.review({
          login: `reviewer-${String(index)}`,
          state,
          at: new Date(Date.UTC(2026, 10, 20, index)).toISOString(),
        }),
      ),
    });

    expect(entries.map((entry) => entry.stateLabel)).toEqual([
      'Approved',
      'Changes requested',
      'Commented',
      'Dismissed',
    ]);
  });
});

describe('PullConversation without a time', () => {
  it('puts a review GitHub gave no time first, with no time shown', () => {
    const { entries } = Conversations.of({
      comments: [
        Conversations.comment({
          login: 'ada',
          body: 'hi',
          at: '2026-11-27T10:00:00Z',
        }),
      ],
      reviews: [
        Conversations.review({ login: 'grace', state: 'APPROVED', at: null }),
      ],
    });

    expect(entries[0]).toMatchObject({ kind: 'review', at: null, when: null });
  });

  it('carries the truncated flag', () => {
    expect(Conversations.of({ truncated: true }).truncated).toBe(true);
    expect(Conversations.of().truncated).toBe(false);
  });
});
