import { describe, expect, it } from 'vitest';
import { ObjectiveSyncStatus } from '#lib/objectives/sync/objective-sync-status.ts';
import { SampleObjectives } from '#lib/objectives/__tests__/support/sample-objectives.ts';

const now = new Date('2026-11-27T12:00:00Z');

describe('ObjectiveSyncStatus', () => {
  it('words each connection’s last sync relative to now', () => {
    const status = new ObjectiveSyncStatus({
      connections: [SampleObjectives.connection()],
      now,
    });

    expect(status.sources).toEqual([
      {
        provider: 'github',
        label: 'GitHub',
        summary: 'GitHub · synced 5 minutes ago',
        connections: [
          {
            id: 'c-acme',
            login: 'acme-labs',
            synced: 'Synced 5 minutes ago',
            notice: null,
          },
        ],
      },
    ]);
  });
});

describe('ObjectiveSyncStatus, edge cases', () => {
  it('says a connection that has not finished its first read has not synced', () => {
    const status = new ObjectiveSyncStatus({
      connections: [
        SampleObjectives.connection({ lastSyncedAt: null, truncated: null }),
      ],
      now,
    });

    expect(status.sources[0]?.connections[0]?.synced).toBe('Not synced yet');
  });

  it('groups connections by provider in feed order and carries each last error', () => {
    const status = new ObjectiveSyncStatus({
      connections: [
        SampleObjectives.connection({ id: 'c1', accountLogin: 'acme' }),
        SampleObjectives.connection({
          id: 'c2',
          provider: 'jira',
          accountLogin: 'Ada Example',
          site: 'acme.atlassian.net',
          lastError: 'Jira rejected the token.',
        }),
        SampleObjectives.connection({ id: 'c3', accountLogin: 'grace' }),
      ],
      now,
    });

    expect(
      status.sources.map(({ label, connections }) => [
        label,
        connections.map(({ id }) => id),
      ]),
    ).toEqual([
      ['GitHub', ['c1', 'c3']],
      ['Jira', ['c2']],
    ]);
    expect(status.sources[1]?.connections[0]?.notice).toBe(
      'Jira rejected the token.',
    );
    expect(status.sources[1]?.connections[0]?.login).toBe('acme.atlassian.net');
  });

  it('is empty with no connections', () => {
    expect(new ObjectiveSyncStatus({ connections: [], now }).sources).toEqual(
      [],
    );
  });
});

describe('ObjectiveSyncStatus summaries', () => {
  it('summarises a source by its most recent connection read', () => {
    const status = new ObjectiveSyncStatus({
      connections: [
        SampleObjectives.connection({
          id: 'c1',
          lastSyncedAt: new Date('2026-11-27T11:00:00Z'),
        }),
        SampleObjectives.connection({
          id: 'c2',
          lastSyncedAt: new Date('2026-11-27T11:58:00Z'),
        }),
      ],
      now,
    });

    expect(status.sources[0]?.summary).toBe('GitHub · synced 2 minutes ago');
  });

  it('says a source whose connections have not read yet has not synced', () => {
    const status = new ObjectiveSyncStatus({
      connections: [
        SampleObjectives.connection({ lastSyncedAt: null, truncated: null }),
      ],
      now,
    });

    expect(status.sources[0]?.summary).toBe('GitHub · not synced yet');
  });
});
