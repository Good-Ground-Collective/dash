import { describe, expect, it } from 'vitest';
import { CiView } from '#lib/github-feed/ci-view.ts';
import { GithubFeedView } from '#lib/github-feed/feed-view.ts';
import { CiSamples, now, threeDaysAgo } from './support/ci-samples.ts';
import { SampleFeed } from './support/sample-feed.ts';

const feed = SampleFeed.feed({
  defaultBranches: [
    CiSamples.branch('acme-labs/web', 'failing', [
      CiSamples.watchedFailing('Deploy to Staging'),
      SampleFeed.check({ name: 'codecov/patch', state: 'success' }),
      SampleFeed.check({
        name: 'Lighthouse',
        state: 'failure',
        failingSince: threeDaysAgo,
      }),
    ]),
    CiSamples.branch('acme-labs/api', 'passing', [
      SampleFeed.check({ name: 'build', watched: true, watchSource: 'rule' }),
    ]),
    CiSamples.branch('night-shift/ops', 'pending', [
      SampleFeed.check({
        name: 'Deploy to Staging',
        state: 'pending',
        watched: true,
        watchSource: 'rule',
      }),
    ]),
    CiSamples.branch('acme-labs/docs', 'none', [
      SampleFeed.check({ name: 'lint', state: 'failure' }),
    ]),
  ],
  myPullRequests: [
    CiSamples.failingPull(),
    SampleFeed.myPull({ id: 'PR_OK', checks: null }),
    SampleFeed.myPull({
      id: 'PR_CLOSED',
      state: 'merged',
      checks: { state: 'failure', success: 0, failure: 1, pending: 0 },
    }),
  ],
});

describe('CiView tiles', () => {
  const tiles = new CiView({ feed, now }).tiles;

  it('counts watched failures and the default branches they sit on', () => {
    expect(tiles[0]).toMatchObject({
      key: 'watched',
      count: 1,
      detail: 'on 1 default branch',
      panel: 'tile:watched',
    });
  });

  it('counts open pull requests with failing checks against all open ones', () => {
    expect(tiles[1]).toMatchObject({
      key: 'pulls',
      count: 1,
      detail: 'of 2 open',
    });
  });

  it('counts watched checks still running', () => {
    expect(tiles[2]).toMatchObject({ key: 'running', count: 1 });
  });

  it('counts failing checks nobody watches', () => {
    expect(tiles[3]).toMatchObject({ key: 'unwatched', count: 2 });
  });

  it('has a panel with as many rows as its count', () => {
    const ci = new CiView({ feed, now });

    for (const tile of ci.tiles) {
      const rows = ci.panel(tile.panel)?.groups[0]?.rows;
      expect(rows).toHaveLength(tile.count);
    }
  });

  it('is calm when nothing fails', () => {
    const quiet = new CiView({ feed: SampleFeed.feed(), now }).tiles;

    expect(quiet.map((tile) => tile.count)).toEqual([0, 0, 0, 0]);
    expect(quiet[0]).toMatchObject({
      tone: 'neutral',
      detail: 'on 0 default branches',
    });
  });
});

describe('CiView squares', () => {
  const squares = new CiView({ feed, now }).squares;

  it('puts failing first, then running, passing and nothing watched', () => {
    expect(squares.map((square) => [square.repository, square.state])).toEqual([
      ['acme-labs/web', 'failing'],
      ['night-shift/ops', 'running'],
      ['acme-labs/api', 'passing'],
      ['acme-labs/docs', 'unwatched'],
    ]);
  });

  it('names each square by its repository and what is happening on it', () => {
    expect(squares.map((square) => square.name)).toEqual([
      'acme-labs/web: Deploy to Staging failing',
      'night-shift/ops: Deploy to Staging running',
      'acme-labs/api: passing',
      'acme-labs/docs: nothing watched',
    ]);
  });

  it('opens the repository’s checks', () => {
    expect(squares[0]?.panel).toBe('repo:acme-labs/web');
  });
});

describe('CiView tab count', () => {
  it('adds watched failures to your pull requests with failing checks', () => {
    expect(new CiView({ feed, now }).tabCount).toBe(2);
  });

  it('follows the account filter for pull requests', () => {
    const view = new GithubFeedView({
      feed: SampleFeed.feed({
        connections: [
          SampleFeed.connection(),
          SampleFeed.connection({ id: 'c-night', accountLogin: 'night-shift' }),
        ],
        myPullRequests: [
          CiSamples.failingPull(),
          CiSamples.failingPull({ id: 'PR_NIGHT', connectionIds: ['c-night'] }),
        ],
      }),
      account: 'night-shift',
    });

    expect(view.tabs.find((tab) => tab.key === 'ci')?.count).toBe(1);
  });
});

describe('CiView panels', () => {
  const ci = new CiView({ feed, now });

  it('lists a repository’s watched checks before the rest', () => {
    const panel = ci.panel('repo:acme-labs/web');

    expect(panel?.groups.map((group) => group.heading)).toEqual([
      'Watched',
      'Not watched',
    ]);
    expect(panel?.groups[0]?.rows.map((row) => row.title)).toEqual([
      'Deploy to Staging',
    ]);
    expect(panel?.groups[1]?.rows.map((row) => row.title)).toEqual([
      'codecov/patch',
      'Lighthouse',
    ]);
    expect(panel?.meta).toBe('main · def456 · 3 checks · 1 watched');
  });

  it('says how long a failing check has failed', () => {
    const rows = ci.panel('tile:unwatched')?.groups[0]?.rows;

    expect(rows?.map((row) => row.detail)).toEqual([
      'failing for 3 days',
      'failing',
    ]);
  });

  it('links a check to GitHub, to the commit’s checks when it has no page of its own', () => {
    const rows = ci.panel('tile:unwatched')?.groups[0]?.rows;

    expect(rows?.[1]?.href).toBe(
      'https://github.com/acme-labs/docs/commit/def456/checks',
    );
  });

  it('gives each failing pull request one row with its checks page', () => {
    const row = ci.panel('tile:pulls')?.groups[0]?.rows[0];

    expect(row).toMatchObject({
      title: 'Ingest heartbeats',
      context: 'acme-labs/api#141',
      detail: 'test, review · 2 of 9 failing',
      href: 'https://github.com/acme-labs/api/pull/141/checks',
    });
  });

  it('is null for something the feed no longer holds', () => {
    expect(ci.panel('repo:gone/away')).toBeNull();
    expect(ci.panel('tile:nothing')).toBeNull();
    expect(ci.panel('else')).toBeNull();
  });
});

describe('CiView needs a look', () => {
  it('lists watched default-branch failures, then failing pull requests', () => {
    expect(new CiView({ feed, now }).needsLook).toEqual([
      {
        id: 'repo:acme-labs/web',
        title: 'acme-labs/web · main',
        detail: 'Deploy to Staging',
        failingChecks: {
          checks: [
            {
              name: 'Deploy to Staging',
              description: null,
              repository: 'acme-labs/web',
              branch: 'main',
              headSha: 'def456',
              href: 'https://github.com/acme-labs/web/commit/def456/checks',
              jobId: null,
            },
          ],
          repoPanel: 'repo:acme-labs/web',
        },
      },
      expect.objectContaining({
        id: 'PR_FAIL',
        title: 'acme-labs/api#141',
        detail: '2 of 9 failing',
      }),
    ]);
  });
});

describe('CiView releases today', () => {
  const releases = SampleFeed.feed({
    releases: [
      SampleFeed.release({
        id: 'early',
        publishedAt: new Date('2026-11-27T07:00:00Z'),
      }),
      SampleFeed.release({
        id: 'late',
        publishedAt: new Date('2026-11-27T20:00:00Z'),
      }),
      SampleFeed.release({
        id: 'yesterday',
        publishedAt: new Date('2026-11-26T20:00:00Z'),
      }),
    ],
  });
  const evening = new Date('2026-11-27T23:30:00Z');

  it('keeps the releases from the viewer’s calendar day, newest first', () => {
    const ci = new CiView({ feed: releases, now: evening, timeZone: 'UTC' });

    expect(ci.releasesToday.map((row) => row.id)).toEqual(['late', 'early']);
  });

  it('reads the day in the viewer’s time zone, not a rolling 24 hours', () => {
    const ci = new CiView({
      feed: releases,
      now: evening,
      timeZone: 'America/Los_Angeles',
    });

    expect(ci.releasesToday.map((row) => row.id)).toEqual(['late']);
  });

  it('falls back to UTC for a time zone it does not know', () => {
    const ci = new CiView({
      feed: releases,
      now: evening,
      timeZone: 'Nowhere/Land',
    });

    expect(ci.releasesToday.map((row) => row.id)).toEqual(['late', 'early']);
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
    {
      ...CiSamples.branch('acme-labs/docs', 'failing', [
        SampleFeed.check({ name: 'lint', state: 'success' }),
      ]),
      checksTruncated: true,
    },
  ],
});

describe('CiView a repository with several watched failures', () => {
  const several = new CiView({ feed: severalFeed, now });
  const squareOf = (repository: string) =>
    several.squares.find((square) => square.repository === repository);
  const lineOf = (repository: string) =>
    several.needsLook.find((line) => line.id === `repo:${repository}`);

  it('opens every watched failure from its square, keeping the repository’s panel as the full list', () => {
    const square = squareOf('acme-labs/web');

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
    const line = lineOf('acme-labs/web');

    expect(line?.detail).toBe('Deploy to Production, Deploy to Staging');
    expect(line?.failingChecks.checks).toHaveLength(2);
  });

  it('still opens the one watched failure of a repository whose other failure is not watched', () => {
    expect(squareOf('acme-labs/api')?.failingChecks?.checks).toHaveLength(1);
    expect(lineOf('acme-labs/api')?.failingChecks.checks).toHaveLength(1);
  });

  it('opens the repository’s panel from a failing square that has no watched failure to show', () => {
    const square = squareOf('acme-labs/docs');

    expect(square?.failingChecks).toBeUndefined();
    expect(square?.panel).toBe('repo:acme-labs/docs');
    expect(lineOf('acme-labs/docs')).toBeUndefined();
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
