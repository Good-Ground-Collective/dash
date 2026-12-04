import type { GithubFeed } from '#lib/api/github-feed-contracts.ts';
import { SampleFeed } from '#lib/github-feed/__tests__/support/sample-feed.ts';
import {
  type RepositoryFilter,
  WatchedChecksView,
} from '#lib/watched-checks/watched-checks-view.ts';

/** A feed with an App connection and a guest connection of a made-up organization: one repo each read, and one the guest token could not read. */
export class GuestFeed {
  static readonly GUEST_ID = 'c-guest';
  static readonly NOTICE =
    'Dash reads at most 30 repositories per sync for quiet-harbor; 12 more matched your watch rules.';

  static feed(): GithubFeed {
    return SampleFeed.feed({
      connections: [
        SampleFeed.connection(),
        SampleFeed.connection({
          id: GuestFeed.GUEST_ID,
          accountLogin: 'quiet-harbor',
          kind: 'guest',
          defaultBranchNotice: GuestFeed.NOTICE,
        }),
      ],
      defaultBranches: [
        SampleFeed.defaultBranch({
          watchedState: 'passing',
          checks: [SampleFeed.check({ name: 'Deploy to Staging' })],
        }),
        SampleFeed.defaultBranch({
          repository: {
            fullName: 'quiet-harbor/gateway',
            url: 'https://github.com/quiet-harbor/gateway',
          },
          connectionIds: [GuestFeed.GUEST_ID],
          watchedState: 'failing',
          checks: [
            SampleFeed.check({
              name: 'Deploy to Staging',
              state: 'failure',
              watched: true,
              watchSource: 'rule',
            }),
          ],
        }),
      ],
      unreadableRepositories: [
        {
          repository: {
            fullName: 'quiet-harbor/ledger',
            url: 'https://github.com/quiet-harbor/ledger',
          },
          connectionIds: [GuestFeed.GUEST_ID],
          reason: 'GitHub refused to show this repository to your token.',
        },
      ],
    });
  }

  static view(filter: RepositoryFilter = 'all'): WatchedChecksView {
    return new WatchedChecksView({
      feed: GuestFeed.feed(),
      chosen: { rules: [], overrides: [] },
      filter,
    });
  }
}
