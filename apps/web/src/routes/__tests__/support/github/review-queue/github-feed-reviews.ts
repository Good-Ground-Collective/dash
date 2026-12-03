interface ReviewedPull {
  size: { additions: number; deletions: number; changedFiles: number };
  botReview: {
    state: 'approved' | 'changes_requested' | 'commented';
    submittedAt: string;
    current: boolean;
  } | null;
}

/** The size and the review bot's verdict of each stubbed review request, varied so the review queue has every case to show. */
export class GithubFeedReviews {
  static of(number: number): Partial<ReviewedPull> {
    const reviewed: Partial<Record<number, ReviewedPull>> =
      GithubFeedReviews.verdicts();
    return reviewed[number] ?? {};
  }

  private static ago(minutes: number): string {
    return new Date(Date.now() - minutes * 60_000).toISOString();
  }

  private static verdicts() {
    return {
      412: {
        size: { additions: 42, deletions: 8, changedFiles: 3 },
        botReview: {
          state: 'approved',
          submittedAt: GithubFeedReviews.ago(8),
          current: true,
        },
      },
      88: {
        size: { additions: 310, deletions: 190, changedFiles: 14 },
        botReview: {
          state: 'changes_requested',
          submittedAt: GithubFeedReviews.ago(80),
          current: true,
        },
      },
      31: {
        size: { additions: 2, deletions: 2, changedFiles: 1 },
        botReview: null,
      },
      405: {
        size: { additions: 0, deletions: 640, changedFiles: 9 },
        botReview: {
          state: 'commented',
          submittedAt: GithubFeedReviews.ago(1400),
          current: false,
        },
      },
    } satisfies Record<number, ReviewedPull>;
  }
}
