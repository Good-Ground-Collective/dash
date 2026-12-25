import { describe, expect, it } from 'vitest';

import {
  adaId,
  GithubFeedFixtures,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';

class Reads {
  static read(overrides: Partial<ConnectionRecords> = {}): ConnectionRecords {
    return {
      connectionId: ownedId,
      kind: 'owned',
      accountLogin: 'acme',
      accountKind: 'organization',
      connectedBy: adaId,
      viewerLogin: 'ada',
      lastSyncedAt: '2026-11-26T12:00:00.000Z',
      lastError: null,
      truncated: false,
      defaultBranchNotice: null,
      records: ActivityRecords.from({
        activity: GithubFeedFixtures.activity(),
        viewerLogin: 'ada',
      }),
      ...overrides,
    };
  }
}

class UnreadableConnections {
  static read(overrides: Partial<ConnectionRecords> = {}): ConnectionRecords {
    const connection = Reads.read(overrides);
    return {
      ...connection,
      records: {
        ...connection.records,
        repositories: connection.records.repositories.map((repository) => ({
          ...repository,
          defaultBranchState: null,
          defaultBranchUnreadableReason:
            'GitHub refused to show this repository to your token.',
        })),
      },
    };
  }
}

describe('UnreadableRepositories', () => {
  it('lists a repository a connection could not read, with the reason and the connection', () => {
    const feed = GithubFeedAssembly.assemble(
      [UnreadableConnections.read({ connectionId: guestId, kind: 'guest' })],
      { readerUserId: adaId, readerLogin: 'ada' },
    );

    expect(feed.unreadableRepositories).toEqual([
      {
        repository: {
          fullName: 'acme/app',
          url: 'https://github.com/acme/app',
        },
        connectionIds: [guestId],
        reason: 'GitHub refused to show this repository to your token.',
      },
    ]);
  });

  it('leaves out a repository another connection read in full', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        Reads.read(),
        UnreadableConnections.read({ connectionId: guestId, kind: 'guest' }),
      ],
      { readerUserId: adaId, readerLogin: 'ada' },
    );

    expect(feed.unreadableRepositories).toEqual([]);
  });

  it('lists nothing when every repository was read', () => {
    expect(
      GithubFeedAssembly.assemble([Reads.read()], {
        readerUserId: adaId,
        readerLogin: 'ada',
      }).unreadableRepositories,
    ).toEqual([]);
  });

  it('carries what a connection says about how far its read reached', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        Reads.read({
          connectionId: guestId,
          kind: 'guest',
          defaultBranchNotice:
            'Dash reads at most 30 repositories per sync for acme; 4 more matched your watch rules.',
        }),
      ],
      { readerUserId: adaId, readerLogin: 'ada' },
    );

    expect(feed.connections[0]?.defaultBranchNotice).toContain('4 more');
  });
});
