import { describe, expect, it } from 'vitest';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import type { FoundPull } from '#lib/pull-view/pull-view-types.ts';
import { PullView } from '#lib/pull-view/pull-view.ts';

const now = new Date('2026-11-27T12:00:00Z');

class Views {
  static of(found: FoundPull): PullView {
    return new PullView({
      found,
      now,
      live: { status: 'failed', message: 'not read' },
      linkedTickets: [],
    });
  }

  static review(overrides: Parameters<typeof SampleFeed.pull>[0] = {}) {
    return Views.of({
      source: 'review',
      pull: SampleFeed.pull(overrides),
    });
  }
}

describe('PullView', () => {
  it('names the pull request, where it lives, who opened it and how long ago', () => {
    const view = Views.review();

    expect(view.title).toBe('Add rate limits');
    expect(view.context).toBe('acme-labs/api #42');
    expect(view.author).toEqual({
      name: 'grace',
      avatarUrl: SampleFeed.avatarOf('grace'),
    });
    expect(view.opened).toBe('last week');
    expect(view.githubUrl).toBe('https://github.com/acme-labs/api/pull/42');
    expect(view.checksUrl).toBe(
      'https://github.com/acme-labs/api/pull/42/checks',
    );
  });

  it('has no author for a pull request GitHub gives none', () => {
    expect(Views.review({ author: null }).author).toBeNull();
  });

  it('shows a review request’s chips, with the checks, bot verdict and size', () => {
    const view = Views.review({
      draft: true,
      checks: { state: 'pending', success: 1, failure: 0, pending: 2 },
      botReview: {
        state: 'approved',
        submittedAt: new Date('2026-11-27T09:00:00Z'),
        current: true,
      },
      size: { additions: 3, deletions: 1, changedFiles: 1 },
    });

    expect(view.badges.map((badge) => badge.label)).toEqual([
      'Draft',
      'Checks running',
      'Bot approved',
      'XS · 1 file',
    ]);
  });
});

describe('PullView placement in the review queue', () => {
  it('places a review request in its group with the reason', () => {
    const view = Views.review({
      checks: { state: 'failure', success: 3, failure: 1, pending: 0 },
    });

    expect(view.placement).toEqual({
      group: 'Needs a human',
      reason: 'Checks failing',
    });
  });

  it('places nothing for a pull request that is not a review request', () => {
    expect(
      Views.of({ source: 'mine', pull: SampleFeed.myPull() }).placement,
    ).toBeNull();
    expect(
      Views.of({ source: 'merged', pull: SampleFeed.pull() }).placement,
    ).toBeNull();
  });
});

describe('PullView openness', () => {
  it('is open for the person’s pull requests and review requests, and not once merged', () => {
    expect(Views.of({ source: 'mine', pull: SampleFeed.myPull() }).isOpen).toBe(
      true,
    );
    expect(Views.of({ source: 'review', pull: SampleFeed.pull() }).isOpen).toBe(
      true,
    );
    expect(Views.of({ source: 'merged', pull: SampleFeed.pull() }).isOpen).toBe(
      false,
    );
  });
});

describe('PullView chips by where it was found', () => {
  it('shows the person’s own pull request with its review state and size', () => {
    const view = Views.of({
      source: 'mine',
      pull: SampleFeed.myPull({
        reviewDecision: 'approved',
        size: { additions: 300, deletions: 10, changedFiles: 4 },
      }),
    });

    expect(view.badges.map((badge) => badge.label)).toEqual([
      'Approved',
      'M · 4 files',
    ]);
  });

  it('marks a merged pull request merged, with its checks', () => {
    const view = Views.of({
      source: 'merged',
      pull: SampleFeed.pull({
        state: 'merged',
        checks: { state: 'success', success: 4, failure: 0, pending: 0 },
      }),
    });

    expect(view.badges.map((badge) => badge.label)).toEqual([
      'Merged',
      'Checks pass',
    ]);
  });
});

describe('PullView checks summary and failing checks', () => {
  it('sums up the checks and opens the failing ones, naming them on the person’s own pull request', () => {
    const view = Views.of({
      source: 'mine',
      pull: SampleFeed.myPull({
        checks: { state: 'failure', success: 3, failure: 1, pending: 0 },
        failingChecks: [
          {
            name: 'test',
            kind: 'check_run',
            app: 'github-actions',
            url: null,
            description: null,
            jobId: null,
          },
        ],
      }),
    });

    expect(view.checks.headline).toBe('1 check failing');
    expect(view.checks.counts).toEqual([
      { label: 'Passing', value: 3 },
      { label: 'Failing', value: 1 },
      { label: 'Running', value: 0 },
    ]);
    expect(view.checks.failing?.checks.map((check) => check.name)).toEqual([
      'test',
    ]);
  });

  it('opens one stand-in check for a failing review request, which carries no per-check detail', () => {
    const view = Views.review({
      checks: { state: 'failure', success: 0, failure: 2, pending: 0 },
    });

    expect(view.checks.failing?.checks).toHaveLength(1);
    expect(view.checks.failing?.checks[0]?.href).toBe(view.checksUrl);
  });

  it('offers no failing checks when none fail, and says when there are no checks', () => {
    const none = Views.review({ checks: null });
    const passing = Views.review({
      checks: { state: 'success', success: 2, failure: 0, pending: 0 },
    });

    expect(none.checks).toEqual({
      headline: 'No checks reported',
      counts: [],
      failing: null,
    });
    expect(passing.checks.failing).toBeNull();
  });

  it('says the checks cannot be read, not that there are none, when GitHub refused them', () => {
    const view = Views.review({ checks: null, checksUnreadable: true });

    expect(view.checks).toEqual({
      headline: "Checks can't be read with this token",
      counts: [],
      failing: null,
    });
    expect(view.badges.map((badge) => badge.label)).toContain(
      'Checks unreadable',
    );
  });
});

describe('PullView live details', () => {
  it('has no conversation or reviewers, and says why, when the live read failed', () => {
    const view = Views.review();

    expect(view.description).toBeNull();
    expect(view.conversation).toBeNull();
    expect(view.reviewers).toBeNull();
    expect(view.liveFailure).toBe('not read');
  });

  it('words the conversation and reviewers from the live details', () => {
    const view = new PullView({
      found: { source: 'review', pull: SampleFeed.pull() },
      now,
      live: {
        status: 'loaded',
        details: {
          id: 'PR_1',
          connectionKind: 'guest',
          description: { body: 'Fixes it', bodyHtml: '<p>Fixes it</p>' },
          comments: [],
          reviews: [],
          reviewers: [],
          requestedReviewers: [{ kind: 'team', name: 'acme-labs/platform' }],
          closingIssues: [],
          ticketLinks: { links: [], hasRules: false },
          truncated: true,
        },
      },
      linkedTickets: [],
    });

    expect(view.liveFailure).toBeNull();
    expect(view.description).toEqual({
      pullId: 'PR_1',
      bodyHtml: '<p>Fixes it</p>',
    });
    expect(view.conversation).toEqual({ entries: [], truncated: true });
    expect(view.reviewers?.map((reviewer) => reviewer.name)).toEqual([
      'acme-labs/platform',
    ]);
  });
});
