import {
  adaId,
  GithubFeedFixtures,
  guestId,
  ownedId,
} from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { ActivityRecords } from '#src/github-feed/services/activity-records/activity-records.ts';

export class Connections {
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

export const failingSince = '2026-11-24T08:00:00.000Z';

export class CheckedConnections {
  static read(overrides: Partial<ConnectionRecords> = {}): ConnectionRecords {
    const connection = Connections.read(overrides);
    return {
      ...connection,
      records: {
        ...connection.records,
        checks: connection.records.checks.map((check) =>
          check.state === 'failure'
            ? { ...check, failingSince: failingSince }
            : check,
        ),
      },
    };
  }

  static older(): ConnectionRecords {
    return CheckedConnections.read({
      lastSyncedAt: '2026-11-26T11:00:00.000Z',
    });
  }

  /** A later read through a guest connection, which found a newer head that passes. */
  static newer(): ConnectionRecords {
    const connection = CheckedConnections.read({
      connectionId: guestId,
      kind: 'guest',
      lastSyncedAt: '2026-11-26T12:00:00.000Z',
    });
    return {
      ...connection,
      records: {
        ...connection.records,
        repositories: connection.records.repositories.map((repository) => ({
          ...repository,
          defaultBranchHeadSha: 'newer-head',
          defaultBranchState: 'success' as const,
        })),
      },
    };
  }
}
