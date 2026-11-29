import { describe, expect, it } from 'vitest';
import { CiView } from '#lib/github-feed/ci-view.ts';
import { CiSamples, now } from './support/ci-samples.ts';
import { SampleFeed } from './support/sample-feed.ts';

describe('CiPanels notes', () => {
  it('says the commit has more checks than Dash could list when the read was cut short', () => {
    const view = new CiView({
      feed: SampleFeed.feed({
        defaultBranches: [
          SampleFeed.defaultBranch({
            checksTruncated: true,
            checks: [
              SampleFeed.check({
                name: 'build',
                watched: true,
                watchSource: 'rule',
              }),
            ],
          }),
        ],
      }),
      now,
    });

    expect(view.panel('repo:acme-labs/api')?.note).toMatch(
      /The commit has more checks than Dash could list\.$/u,
    );
  });

  it('names the checks GitHub did not name on the all-checks row of a pull request', () => {
    const view = new CiView({
      feed: SampleFeed.feed({
        myPullRequests: [CiSamples.failingPull({ failingChecks: [] })],
      }),
      now,
    });
    const panel = view.panel('pull:PR_FAIL');

    expect(panel?.groups[0]?.rows.map((row) => row.title)).toEqual([
      'All checks on the pull request',
    ]);
    expect(panel?.groups[0]?.rows[0]?.detail).toBe(
      'GitHub named none of the failing checks.',
    );
    expect(panel?.empty).toBeNull();
  });
});

const mixedAccounts = SampleFeed.feed({
  connections: [
    SampleFeed.connection(),
    SampleFeed.connection({ id: 'c-night', accountLogin: 'night-shift' }),
  ],
  defaultBranches: [
    CiSamples.branch('acme-labs/web', 'failing', [
      CiSamples.watchedFailing('Deploy to Staging'),
      SampleFeed.check({ name: 'Lighthouse', state: 'failure' }),
    ]),
    CiSamples.branch(
      'night-shift/ops',
      'failing',
      [CiSamples.watchedFailing('Deploy to Staging')],
      ['c-night'],
    ),
    CiSamples.branch(
      'night-shift/jobs',
      'pending',
      [
        SampleFeed.check({
          name: 'nightly',
          state: 'pending',
          watched: true,
          watchSource: 'rule',
        }),
      ],
      ['c-night'],
    ),
    CiSamples.branch(
      'night-shift/docs',
      'none',
      [SampleFeed.check({ name: 'lint', state: 'failure' })],
      ['c-night'],
    ),
    CiSamples.branch(
      'shared/lib',
      'failing',
      [CiSamples.watchedFailing('build')],
      ['c-acme', 'c-night'],
    ),
  ],
  myPullRequests: [CiSamples.failingPull()],
});

describe('CiView account filter', () => {
  const acmeOnly = new CiView({
    feed: mixedAccounts,
    connectionIds: ['c-acme'],
    now,
  });

  it('leaves out another account’s branches from the count, tiles, squares and needs-a-look lines', () => {
    expect(acmeOnly.tabCount).toBe(3);
    expect(acmeOnly.tiles.map((tile) => tile.count)).toEqual([2, 1, 0, 1]);
    expect(acmeOnly.squares.map((square) => square.repository)).toEqual([
      'acme-labs/web',
      'shared/lib',
    ]);
    expect(acmeOnly.needsLook.map((line) => line.title)).toEqual([
      'acme-labs/web · main',
      'shared/lib · main',
      'acme-labs/api#141',
    ]);
  });

  it('lists in each panel only the rows its tile counts', () => {
    for (const tile of acmeOnly.tiles) {
      expect(acmeOnly.panel(tile.panel)?.groups[0]?.rows).toHaveLength(
        tile.count,
      );
    }
    expect(acmeOnly.panel('repo:night-shift/ops')).toBeNull();
  });

  it('keeps the other account’s running and unwatched branches out too', () => {
    const nightOnly = new CiView({
      feed: mixedAccounts,
      connectionIds: ['c-night'],
      now,
    });

    expect(nightOnly.tiles.map((tile) => tile.count)).toEqual([2, 0, 1, 1]);
    expect(acmeOnly.tiles[2]?.count).toBe(0);
    expect(nightOnly.squares.map((square) => square.repository)).toEqual([
      'night-shift/ops',
      'shared/lib',
      'night-shift/jobs',
      'night-shift/docs',
    ]);
  });

  it('shows a repository two connections read when either one is in view', () => {
    for (const id of ['c-acme', 'c-night']) {
      const view = new CiView({
        feed: mixedAccounts,
        connectionIds: [id],
        now,
      });

      expect(view.panel('repo:shared/lib')).not.toBeNull();
    }
  });

  it('shows every branch with no filter', () => {
    const all = new CiView({ feed: mixedAccounts, now });

    expect(all.squares).toHaveLength(5);
  });
});

describe('CiPanels pull request checks', () => {
  it('carries the pull request’s head branch to each failing check, Actions or not', () => {
    const view = new CiView({
      feed: SampleFeed.feed({ myPullRequests: [CiSamples.failingPull()] }),
      now,
    });
    const rows = view.panel('pull:PR_FAIL')?.groups[0]?.rows;

    expect(rows?.flatMap((row) => row.failingCheck?.branch ?? [])).toEqual([
      'feature/heartbeats',
      'feature/heartbeats',
    ]);
  });
});
