import { describe, expect, it } from 'vitest';
import type { GithubFeedPullRequest } from '#lib/api/github-feed-contracts.ts';
import { GithubFeedView } from '#lib/github-feed/feed-view.ts';
import { ReviewRequestGroups } from '#lib/review-queue/review-request-groups.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';

const failing = {
  state: 'failure',
  success: 0,
  failure: 2,
  pending: 0,
} as const;
const pending = {
  state: 'pending',
  success: 0,
  failure: 0,
  pending: 1,
} as const;
const passing = {
  state: 'success',
  success: 3,
  failure: 0,
  pending: 0,
} as const;

class Bot {
  static review(
    state: 'approved' | 'changes_requested' | 'commented',
    current = true,
  ): GithubFeedPullRequest['botReview'] {
    return { state, submittedAt: new Date('2026-11-27T09:00:00Z'), current };
  }
}

describe('ReviewRequestGroups.placementOf waiting on the author', () => {
  it('puts a draft on the author, with no reason, ahead of every other rule', () => {
    const pull = SampleFeed.pull({
      draft: true,
      checks: failing,
      botReview: Bot.review('approved'),
    });

    expect(ReviewRequestGroups.placementOf(pull)).toEqual({
      group: 'waitingOnAuthor',
      reason: null,
    });
  });

  it('puts current bot changes requested on the author, even with failing checks', () => {
    const pull = SampleFeed.pull({
      checks: failing,
      botReview: Bot.review('changes_requested'),
    });

    expect(ReviewRequestGroups.placementOf(pull)).toEqual({
      group: 'waitingOnAuthor',
      reason: null,
    });
  });
});

describe('ReviewRequestGroups.placementOf needing a human', () => {
  it('needs a human when changes were requested on an older push', () => {
    const pull = SampleFeed.pull({
      botReview: Bot.review('changes_requested', false),
    });

    expect(ReviewRequestGroups.placementOf(pull)).toEqual({
      group: 'needsHuman',
      reason: 'Bot review is for an older push',
    });
  });

  it('needs a human when checks fail, by state or by failure count', () => {
    const byState = SampleFeed.pull({
      checks: { ...failing, failure: 0 },
      botReview: Bot.review('approved'),
    });
    const byCount = SampleFeed.pull({
      checks: { ...pending, failure: 1 },
      botReview: Bot.review('approved'),
    });

    for (const pull of [byState, byCount]) {
      expect(ReviewRequestGroups.placementOf(pull)).toEqual({
        group: 'needsHuman',
        reason: 'Checks failing',
      });
    }
  });

  it('gives failing checks the reason when there is also no bot review', () => {
    const pull = SampleFeed.pull({ checks: failing, botReview: null });

    expect(ReviewRequestGroups.placementOf(pull).reason).toBe('Checks failing');
  });

  it('needs a human when an approval is for an older push', () => {
    const pull = SampleFeed.pull({ botReview: Bot.review('approved', false) });

    expect(ReviewRequestGroups.placementOf(pull)).toEqual({
      group: 'needsHuman',
      reason: 'Bot review is for an older push',
    });
  });

  it('needs a human when the bot has not reviewed', () => {
    expect(
      ReviewRequestGroups.placementOf(SampleFeed.pull({ botReview: null })),
    ).toEqual({ group: 'needsHuman', reason: 'No bot review yet' });
  });

  it('needs a human when the bot only commented on the current push', () => {
    const pull = SampleFeed.pull({ botReview: Bot.review('commented') });

    expect(ReviewRequestGroups.placementOf(pull)).toEqual({
      group: 'needsHuman',
      reason: 'Bot left comments, no verdict',
    });
  });
});

describe('ReviewRequestGroups.placementOf bot approved', () => {
  it('is bot approved with passing, running or no checks, whatever the review decision', () => {
    for (const checks of [passing, pending, null]) {
      const pull = SampleFeed.pull({
        checks,
        botReview: Bot.review('approved'),
        reviewDecision: 'changes_requested',
      });

      expect(ReviewRequestGroups.placementOf(pull)).toEqual({
        group: 'botApproved',
        reason: null,
      });
    }
  });
});

const now = new Date('2026-11-27T12:00:00Z');

describe('ReviewRequestGroups.split', () => {
  it('keeps the given order within each group', () => {
    const groups = ReviewRequestGroups.split(
      [
        SampleFeed.pull({ id: 'a-human' }),
        SampleFeed.pull({ id: 'a-draft', draft: true }),
        SampleFeed.pull({
          id: 'b-approved',
          botReview: Bot.review('approved'),
        }),
        SampleFeed.pull({ id: 'b-human', checks: failing }),
        SampleFeed.pull({
          id: 'c-approved',
          botReview: Bot.review('approved'),
        }),
      ],
      now,
    );
    const ids = (pulls: { id: string }[]): string[] =>
      pulls.map((pull) => pull.id);

    expect({
      needsHuman: ids(groups.needsHuman),
      botApproved: ids(groups.botApproved),
      waitingOnAuthor: ids(groups.waitingOnAuthor),
    }).toEqual({
      needsHuman: ['a-human', 'b-human'],
      botApproved: ['b-approved', 'c-approved'],
      waitingOnAuthor: ['a-draft'],
    });
  });
});

describe('ReviewRequestGroups.split snoozing', () => {
  it('sets aside the requests whose snooze ends after now', () => {
    const groups = ReviewRequestGroups.split(
      [
        SampleFeed.asked({ id: 'awake' }),
        SampleFeed.asked({
          id: 'asleep',
          snoozedUntil: new Date('2026-11-27T12:00:01Z'),
        }),
      ],
      now,
    );

    expect(groups.snoozed.map((pull) => pull.id)).toEqual(['asleep']);
    expect(groups.needsHuman.map((pull) => pull.id)).toEqual(['awake']);
  });

  it('counts a snooze that ends at or before now as awake', () => {
    const groups = ReviewRequestGroups.split(
      [
        SampleFeed.asked({ id: 'at', snoozedUntil: now }),
        SampleFeed.asked({
          id: 'past',
          snoozedUntil: new Date('2026-11-27T11:00:00Z'),
        }),
      ],
      now,
    );

    expect(groups.snoozed).toEqual([]);
    expect(groups.needsHuman.map((pull) => pull.id)).toEqual(['at', 'past']);
  });

  it('wakes a request as the clock passes its snooze', () => {
    const pulls = [
      SampleFeed.asked({
        id: 'asleep',
        snoozedUntil: new Date('2026-11-27T12:30:00Z'),
      }),
    ];

    expect(ReviewRequestGroups.split(pulls, now).snoozed).toHaveLength(1);
    expect(
      ReviewRequestGroups.split(pulls, new Date('2026-11-27T12:30:00Z'))
        .snoozed,
    ).toHaveLength(0);
  });
});

describe('ReviewRequestGroups.botChip', () => {
  it('labels each verdict and an outdated review, and has none without a review', () => {
    const chip = (botReview: GithubFeedPullRequest['botReview']) =>
      ReviewRequestGroups.botChip(SampleFeed.pull({ botReview }));

    expect(chip(Bot.review('approved'))).toEqual({
      label: 'Bot approved',
      tone: 'ok',
    });
    expect(chip(Bot.review('changes_requested'))).toEqual({
      label: 'Bot asked for changes',
      tone: 'bad',
    });
    expect(chip(Bot.review('commented'))).toEqual({
      label: 'Bot commented',
      tone: 'neutral',
    });
    expect(chip(Bot.review('approved', false))).toEqual({
      label: 'Bot review outdated',
      tone: 'warn',
    });
    expect(chip(null)).toBeNull();
  });
});

describe('ReviewRequestGroups.sizeChip', () => {
  const label = (additions: number, deletions: number, changedFiles = 4) =>
    ReviewRequestGroups.sizeChip(
      SampleFeed.pull({ size: { additions, deletions, changedFiles } }),
    )?.label;

  it('buckets changed lines at each edge', () => {
    expect(label(5, 5)).toBe('XS · 4 files');
    expect(label(6, 5)).toBe('S · 4 files');
    expect(label(50, 50)).toBe('S · 4 files');
    expect(label(51, 50)).toBe('M · 4 files');
    expect(label(300, 100)).toBe('M · 4 files');
    expect(label(300, 101)).toBe('L · 4 files');
    expect(label(600, 400)).toBe('L · 4 files');
    expect(label(600, 401)).toBe('XL · 4 files');
  });

  it('says “1 file” in the singular and is neutral', () => {
    const chip = ReviewRequestGroups.sizeChip(
      SampleFeed.pull({
        size: { additions: 1, deletions: 0, changedFiles: 1 },
      }),
    );

    expect(chip).toEqual({ label: 'XS · 1 file', tone: 'neutral' });
  });

  it('has no chip when the size is unknown', () => {
    expect(
      ReviewRequestGroups.sizeChip(SampleFeed.pull({ size: null })),
    ).toBeNull();
  });
});

describe('the review tab built from ReviewRequestGroups', () => {
  const view = (reviewRequests: GithubFeedPullRequest[]): GithubFeedView =>
    new GithubFeedView({
      feed: SampleFeed.feed({
        reviewRequests: reviewRequests.map((pull) => ({
          ...pull,
          snoozedUntil: null,
        })),
      }),
    });
  const at = (day: string): Date => new Date(`2026-11-${day}`);

  it('shows the groups in order, oldest first within each, with the count of every request', () => {
    const approved = Bot.review('approved');
    const tab = view([
      SampleFeed.pull({ id: 'draft', draft: true, createdAt: at('05') }),
      SampleFeed.pull({ id: 'new', botReview: approved, createdAt: at('20') }),
      SampleFeed.pull({ id: 'late', createdAt: at('12') }),
      SampleFeed.pull({ id: 'old', botReview: approved, createdAt: at('02') }),
      SampleFeed.pull({ id: 'early', createdAt: at('10') }),
    ]);

    expect(
      tab.groups.map((group) => [group.title, group.rows.map((r) => r.id)]),
    ).toEqual([
      ['Needs a human', ['early', 'late']],
      ['Bot approved / skim', ['old', 'new']],
      ['Waiting on author', ['draft']],
    ]);
    expect(tab.groups[0]?.rows[0]?.reason).toBe('No bot review yet');
    expect(tab.tabs[0]?.count).toBe(5);
  });

  it('hides empty groups, or shows one empty card when all are', () => {
    const approved = SampleFeed.pull({ botReview: Bot.review('approved') });

    expect(view([approved]).groups.map((group) => group.title)).toEqual([
      'Bot approved / skim',
    ]);
    expect(view([]).groups).toEqual([
      {
        key: 'reviewRequests',
        title: 'Review requests',
        empty: 'Nothing is waiting on your review.',
        rows: [],
      },
    ]);
    expect(view([]).tabs[0]?.count).toBe(0);
  });
});
