import { guestId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import type { ConnectionRecords } from '#src/github-feed/repositories/github-records/github-record-reader.ts';
import { AssembledConnections } from '#src/github-feed/services/github-feed-assembly/__tests__/support/assembled-connections.ts';

export const failingSince = '2026-11-24T08:00:00.000Z';

export class CheckedConnections {
  static read(overrides: Partial<ConnectionRecords> = {}): ConnectionRecords {
    const connection = AssembledConnections.read(overrides);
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
