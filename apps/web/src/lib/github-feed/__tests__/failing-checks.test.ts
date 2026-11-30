import { describe, expect, it } from 'vitest';
import { CiView } from '#lib/github-feed/ci-view.ts';
import { FeedRows } from '#lib/github-feed/feed-rows.ts';
import { CiSamples, now } from './support/ci-samples.ts';
import { SampleFeed } from './support/sample-feed.ts';

describe('the checks a failing-checks pill opens', () => {
  it('lets only an open pull request’s failing-checks pill open its checks', () => {
    const failing = {
      state: 'failure',
      success: 3,
      failure: 1,
      pending: 0,
    } as const;
    const pillOf = (pull: ReturnType<typeof SampleFeed.myPull>) =>
      FeedRows.myPullRequest(pull).badges[0];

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

  it('opens every named failing check of the pull request, on its branch', () => {
    const action = FeedRows.pullChecks(
      CiSamples.failingPull({ headRef: 'feature/heartbeats' }),
    )?.action;

    expect(action?.checks.map((check) => check.name)).toEqual([
      'test',
      'review',
    ]);
    expect(action?.checks[0]).toMatchObject({
      repository: 'acme-labs/api',
      branch: 'feature/heartbeats',
    });
    expect(action?.repoPanel).toBeNull();
  });

  it('opens one stand-in check when GitHub named none, or the feed has none', () => {
    const named = FeedRows.pullChecks(
      CiSamples.failingPull({ failingChecks: [] }),
    )?.action;
    const review = FeedRows.reviewRequestWithChecks(
      SampleFeed.pull({
        checks: { state: 'failure', success: 0, failure: 1, pending: 0 },
      }),
    ).badges.at(-1)?.action;

    for (const action of [named, review]) {
      expect(action?.checks).toHaveLength(1);
      expect(action?.checks[0]).toMatchObject({
        name: 'Failing checks',
        jobId: null,
        href: expect.stringMatching(/\/checks$/u),
      });
    }
  });
});

const severalFeed = SampleFeed.feed({
  defaultBranches: [
    CiSamples.branch('acme-labs/web', 'failing', [
      CiSamples.watchedFailing('Deploy to Production'),
      CiSamples.watchedFailing('Deploy to Staging'),
    ]),
    CiSamples.branch('acme-labs/api', 'failing', [
      CiSamples.watchedFailing('Deploy to Staging'),
      SampleFeed.check({ name: 'build', state: 'failure' }),
    ]),
  ],
});

describe('CiView a repository with several watched failures', () => {
  const several = new CiView({ feed: severalFeed, now });

  it('opens every watched failure from its square, keeping the repository’s panel as the full list', () => {
    const square = several.squares.find(
      ({ repository }) => repository === 'acme-labs/web',
    );

    expect(square).toMatchObject({
      name: 'acme-labs/web: Deploy to Production, Deploy to Staging failing',
      panel: 'repo:acme-labs/web',
    });
    expect(square?.failingChecks?.checks.map((check) => check.name)).toEqual([
      'Deploy to Production',
      'Deploy to Staging',
    ]);
    expect(square?.failingChecks?.repoPanel).toBe('repo:acme-labs/web');
  });

  it('opens every failure from its needs-a-look line, naming each', () => {
    const line = several.needsLook.find(
      ({ panel }) => panel === 'repo:acme-labs/web',
    );

    expect(line?.detail).toBe('Deploy to Production, Deploy to Staging');
    expect(line?.failingChecks.checks).toHaveLength(2);
  });

  it('still opens the one watched failure of a repository whose other failure is not watched', () => {
    const square = several.squares.find(
      ({ repository }) => repository === 'acme-labs/api',
    );
    const line = several.needsLook.find(
      ({ panel }) => panel === 'repo:acme-labs/api',
    );

    expect(square?.failingChecks?.checks.map((c) => c.name)).toEqual([
      'Deploy to Staging',
    ]);
    expect(line?.failingChecks.checks.map((c) => c.name)).toEqual([
      'Deploy to Staging',
    ]);
  });

  it('lists every failure in the repository’s panel, each with its own check to open', () => {
    const rows = several
      .panel('repo:acme-labs/web')
      ?.groups.flatMap((group) => group.rows);

    expect(rows?.map((row) => row.failingCheck?.name)).toEqual([
      'Deploy to Production',
      'Deploy to Staging',
    ]);
  });
});
