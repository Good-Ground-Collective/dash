export interface StubMention {
  id: string;
  /** The provider's id the Needs you item of the same mention carries. */
  externalId: string;
  provider: string;
  author: string;
  excerpt: string;
  url: string;
  subject: string;
  mentionedAt: string;
  override: 'show' | 'hide' | null;
  classifierShows: boolean;
  verdict: {
    outcome: 'classified' | 'unclassified';
    fallbackReason: 'budget_reached' | null;
    actionableProbability: number | null;
    urgency: number | null;
    model: string | null;
    decidedAt: string;
  };
}

/** The mentions the stub holds when a test starts. */
export class StubMentions {
  static initial(): StubMention[] {
    return [
      {
        id: 'c0000000-0000-4000-8000-000000000001',
        externalId: 'IC_urgent',
        provider: 'github',
        author: 'Grace Example',
        excerpt: 'Could you review the cart change before Friday?',
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-1',
        subject: 'acme-widgets/storefront#3 Fix the cart',
        mentionedAt: '2026-12-01T16:00:00.000Z',
        override: null,
        classifierShows: true,
        verdict: StubMentions.judged(0.93, 4),
      },
      {
        id: 'c0000000-0000-4000-8000-000000000002',
        externalId: 'IC_thanks',
        provider: 'github',
        author: 'Grace Example',
        excerpt: 'Thanks @ada-example, that fixed it!',
        url: 'https://github.com/acme-widgets/storefront/issues/3#issuecomment-2',
        subject: 'acme-widgets/storefront#3 Fix the cart',
        mentionedAt: '2026-12-01T15:00:00.000Z',
        override: null,
        classifierShows: false,
        verdict: StubMentions.judged(0.08, 1),
      },
      {
        id: 'c0000000-0000-4000-8000-000000000003',
        externalId: 'DL-10-comment-1',
        provider: 'jira',
        author: 'Grace Example',
        excerpt: 'FYI the deploy window moved to Thursday.',
        url: 'https://example.atlassian.net/browse/DL-10?focusedCommentId=1',
        subject: 'DL-10 Synthetic task',
        mentionedAt: '2026-12-01T14:00:00.000Z',
        override: null,
        classifierShows: false,
        verdict: StubMentions.judged(0.31, 2),
      },
    ];
  }

  private static judged(
    actionableProbability: number,
    urgency: number,
  ): StubMention['verdict'] {
    return {
      outcome: 'classified',
      fallbackReason: null,
      actionableProbability,
      urgency,
      model: 'gpt-6-luna',
      decidedAt: '2026-12-01T16:05:00.000Z',
    };
  }
}
