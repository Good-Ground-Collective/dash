import { describe, expect, it } from 'vitest';
import { FeedRows } from '#lib/github-feed/feed-rows.ts';
import { SampleFeed } from './support/sample-feed.ts';

describe('FeedRows.reviewRequest', () => {
  it('links to the pull request and names its author', () => {
    expect(FeedRows.reviewRequest(SampleFeed.pull())).toEqual({
      id: 'PR_1',
      href: 'https://github.com/acme-labs/api/pull/42',
      title: 'Add rate limits',
      context: 'acme-labs/api #42',
      detail: 'by grace',
      person: {
        name: 'grace',
        avatarUrl: 'https://avatars.githubusercontent.com/grace?s=40',
      },
      updatedAt: new Date('2026-11-27T10:00:00Z'),
      badges: [],
    });
  });

  it('marks a draft and leaves out a missing author', () => {
    const row = FeedRows.reviewRequest(
      SampleFeed.pull({ draft: true, author: null }),
    );

    expect(row.detail).toBeNull();
    expect(row.person).toBeNull();
    expect(row.badges).toEqual([{ label: 'Draft', tone: 'neutral' }]);
  });
});

describe('FeedRows.reviewRequestWithChecks', () => {
  it('adds the checks state after the draft badge', () => {
    const row = FeedRows.reviewRequestWithChecks(
      SampleFeed.pull({
        draft: true,
        checks: { state: 'pending', success: 1, failure: 0, pending: 2 },
      }),
    );

    expect(row.badges).toEqual([
      { label: 'Draft', tone: 'neutral' },
      { label: 'Checks running', tone: 'warn' },
    ]);
  });

  it('leaves badges alone when the head has no checks', () => {
    expect(FeedRows.reviewRequestWithChecks(SampleFeed.pull()).badges).toEqual(
      [],
    );
  });
});

describe('FeedRows.reviewQueueRequest', () => {
  const placement = { group: 'needsHuman', reason: 'Checks failing' } as const;

  it('adds the bot and size chips after the checks chip, with the reason', () => {
    const row = FeedRows.reviewQueueRequest(
      SampleFeed.pull({
        checks: { state: 'success', success: 2, failure: 0, pending: 0 },
        size: { additions: 3, deletions: 1, changedFiles: 1 },
        botReview: {
          state: 'approved',
          submittedAt: new Date('2026-11-27T09:00:00Z'),
          current: true,
        },
      }),
      placement,
    );

    expect(row.badges.map((badge) => badge.label)).toEqual([
      'Checks pass',
      'Bot approved',
      'XS · 1 file',
    ]);
    expect(row.reason).toBe('Checks failing');
  });

  it('keeps the failing-checks action and leaves out chips it has no data for', () => {
    const row = FeedRows.reviewQueueRequest(
      SampleFeed.pull({
        draft: true,
        checks: { state: 'failure', success: 0, failure: 1, pending: 0 },
      }),
      { group: 'waitingOnAuthor', reason: null },
    );

    expect(row.badges.map((badge) => badge.label)).toEqual([
      'Draft',
      '1 check failing',
    ]);
    expect(row.badges[1]?.action).toBeDefined();
    expect(row.reason).toBeNull();
  });
});

describe('FeedRows.myPullRequest', () => {
  it('shows review state, conflicts and checks in that order', () => {
    const row = FeedRows.myPullRequest(
      SampleFeed.myPull({
        draft: true,
        reviewDecision: 'changes_requested',
        mergeable: 'conflicting',
        checks: { state: 'failure', success: 3, failure: 2, pending: 0 },
      }),
    );

    expect(row.badges.map(({ label, tone }) => ({ label, tone }))).toEqual([
      { label: 'Draft', tone: 'neutral' },
      { label: 'Changes requested', tone: 'bad' },
      { label: 'Conflicts', tone: 'bad' },
      { label: '2 checks failing', tone: 'bad' },
    ]);
  });

  it('shows nothing extra for a pull request without review rules or checks', () => {
    expect(FeedRows.myPullRequest(SampleFeed.myPull()).badges).toEqual([]);
  });

  it.each([
    ['approved', 'Approved', 'ok'],
    ['review_required', 'Review required', 'warn'],
  ] as const)('reads %s as “%s”', (decision, label, tone) => {
    const row = FeedRows.myPullRequest(
      SampleFeed.myPull({ reviewDecision: decision }),
    );

    expect(row.badges).toEqual([{ label, tone }]);
  });
});

describe('FeedRows.checks', () => {
  it.each([
    [{ state: 'success', success: 4, failure: 0, pending: 0 }, 'Checks pass'],
    [
      { state: 'pending', success: 1, failure: 0, pending: 2 },
      'Checks running',
    ],
    [
      { state: 'failure', success: 1, failure: 1, pending: 0 },
      '1 check failing',
    ],
    [
      { state: 'failure', success: 0, failure: 0, pending: 0 },
      '1 check failing',
    ],
  ] as const)('reads %o as “%s”', (checks, label) => {
    expect(FeedRows.checks({ checks, checksUnreadable: false })?.label).toBe(
      label,
    );
  });

  it('is null when the head has no checks', () => {
    expect(
      FeedRows.checks({ checks: null, checksUnreadable: false }),
    ).toBeNull();
  });

  it('says the checks are unreadable, not passing or none, when GitHub refused them', () => {
    expect(FeedRows.checks({ checks: null, checksUnreadable: true })).toEqual({
      label: 'Checks unreadable',
      tone: 'neutral',
    });
  });
});

describe('FeedRows.assignedIssue', () => {
  it('links to the issue and names its author', () => {
    const row = FeedRows.assignedIssue(SampleFeed.issue());

    expect(row.href).toBe('https://github.com/acme-labs/web/issues/7');
    expect(row.context).toBe('acme-labs/web #7');
    expect(row.detail).toBe('by linus');
  });

  it('names an author with no photo, so the row shows their initials', () => {
    const row = FeedRows.assignedIssue(
      SampleFeed.issue({ authorAvatarUrl: null }),
    );

    expect(row.person).toEqual({ name: 'linus', avatarUrl: null });
  });
});

describe('FeedRows.pullChecks', () => {
  const failing = {
    state: 'failure',
    success: 3,
    failure: 1,
    pending: 0,
  } as const;

  it('lets only an open pull request’s failing-checks pill open its checks', () => {
    const pillOf = (pull: ReturnType<typeof SampleFeed.myPull>) =>
      FeedRows.pullChecks(pull);

    expect(
      pillOf(SampleFeed.myPull({ checks: failing }))?.action,
    ).toBeDefined();
    expect(
      pillOf(SampleFeed.myPull({ checks: failing, state: 'merged' }))?.action,
    ).toBeUndefined();
    expect(
      pillOf(
        SampleFeed.myPull({
          checks: { state: 'pending', success: 1, failure: 0, pending: 1 },
        }),
      )?.action,
    ).toBeUndefined();
  });

  it('opens the pill of a review request too, though the feed names none of its checks', () => {
    const row = FeedRows.reviewRequestWithChecks(
      SampleFeed.pull({ checks: failing }),
    );

    expect(row.badges.at(-1)?.action?.checks).toHaveLength(1);
  });
});
