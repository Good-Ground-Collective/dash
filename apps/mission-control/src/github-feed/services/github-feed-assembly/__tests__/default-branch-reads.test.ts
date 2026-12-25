import { describe, expect, it } from 'vitest';

import {
  adaId,
  graceId,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { CheckedConnections } from '#src/github-feed/services/github-feed-assembly/__tests__/support/assembled-connections.ts';
import { GithubFeedAssembly } from '#src/github-feed/services/github-feed-assembly/github-feed-assembly.ts';

const asAda = { readerUserId: adaId };

class BranchReads {
  /** A colleague's connection, synced after Ada's, on a newer head. */
  static colleagues(): ConnectionRecords {
    return { ...CheckedConnections.newer(), connectedBy: graceId };
  }

  static unreadable(connection: ConnectionRecords): ConnectionRecords {
    return {
      ...connection,
      records: {
        ...connection.records,
        repositories: connection.records.repositories.map((repository) => ({
          ...repository,
          defaultBranchState: null,
          defaultBranchUnreadableReason: 'GitHub refused to show this.',
        })),
      },
    };
  }
}

describe('DefaultBranchReads of connections read by the same person', () => {
  it('shows a repository once when two connections read it', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        CheckedConnections.read(),
        CheckedConnections.read({ connectionId: guestId, kind: 'guest' }),
      ],
      asAda,
    );

    expect(feed.defaultBranches).toHaveLength(1);
  });

  describe('a repository read by two connections', () => {
    it.each([
      {
        order: 'older first',
        connections: () => [
          CheckedConnections.older(),
          CheckedConnections.newer(),
        ],
      },
      {
        order: 'newer first',
        connections: () => [
          CheckedConnections.newer(),
          CheckedConnections.older(),
        ],
      },
    ])(
      'shows the entry of the most recently synced connection ($order)',
      ({ connections }) => {
        const feed = GithubFeedAssembly.assemble(connections(), asAda);

        expect(feed.defaultBranches).toEqual([
          expect.objectContaining({ headSha: 'newer-head', state: 'success' }),
        ]);
      },
    );
  });

  it('carries whether the head has more checks than the read named', () => {
    const connection = CheckedConnections.read();
    const truncated = {
      ...connection,
      records: {
        ...connection.records,
        repositories: connection.records.repositories.map((repository) => ({
          ...repository,
          defaultBranchChecksTruncated: true,
        })),
      },
    };

    expect(
      GithubFeedAssembly.assemble([truncated], asAda).defaultBranches[0]
        ?.checksTruncated,
    ).toBe(true);
    expect(
      GithubFeedAssembly.assemble([connection], asAda).defaultBranches[0]
        ?.checksTruncated,
    ).toBe(false);
  });
});

describe('DefaultBranchReads of another person’s connection', () => {
  it('keeps the reader’s own copy over a later read by somebody else', () => {
    const feed = GithubFeedAssembly.assemble(
      [BranchReads.colleagues(), CheckedConnections.older()],
      asAda,
    );

    expect(feed.defaultBranches).toEqual([
      expect.objectContaining({
        headSha: 'main-head',
        connectionIds: [ownedId, guestId].toSorted(),
      }),
    ]);
  });

  it('keeps somebody else’s copy when only theirs could read the repository in full', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        BranchReads.unreadable(CheckedConnections.older()),
        BranchReads.colleagues(),
      ],
      asAda,
    );

    expect(feed.defaultBranches[0]?.headSha).toBe('newer-head');
    expect(feed.unreadableRepositories).toEqual([]);
  });

  it('keeps the reader’s own copy when nobody could read the repository in full', () => {
    const feed = GithubFeedAssembly.assemble(
      [
        BranchReads.unreadable(BranchReads.colleagues()),
        BranchReads.unreadable(CheckedConnections.older()),
      ],
      asAda,
    );

    expect(feed.defaultBranches[0]?.headSha).toBe('main-head');
  });
});
