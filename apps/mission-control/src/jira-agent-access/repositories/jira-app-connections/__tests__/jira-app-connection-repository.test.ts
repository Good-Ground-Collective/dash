import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';

import { DrizzleJiraAppConnectionRepository } from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connection-repository.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { workspaceTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const one = '00000000-0000-4000-8000-0000000000c1';
const other = '00000000-0000-4000-8000-0000000000c2';
const site = 'team.atlassian.net';
const connection = {
  workspaceId: one,
  site,
  cloudId: 'cloud',
  connectedBy: null,
  connectedAt: new Date('2027-01-01T00:00:00Z'),
};

let database: PostgresDatabase;
let repository: DrizzleJiraAppConnectionRepository;

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_jira_app_connections',
    });
    await database.system
      .insert(workspaceTable)
      .values([
        { id: one, name: 'One' },
        { id: other, name: 'Other' },
      ])
      .onConflictDoNothing();
    repository = new DrizzleJiraAppConnectionRepository({ database });
  }
}, 60_000);

afterAll(async () => {
  await database?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleJiraAppConnectionRepository',
  () => {
    it('keeps one connection for a workspace and site, the latest', async () => {
      await repository.save(connection);
      await repository.save({ ...connection, cloudId: 'renewed' });

      await expect(repository.list({ workspaceId: one })).resolves.toEqual([
        { ...connection, cloudId: 'renewed' },
      ]);
    });

    it('shows and removes nothing of another workspace', async () => {
      await repository.save(connection);

      const asked = { workspaceId: other, site };

      await expect(repository.find(asked)).resolves.toBeNull();
      await expect(repository.list(asked)).resolves.toEqual([]);
      await expect(repository.remove(asked)).resolves.toBe(false);
      await expect(
        repository.find({ workspaceId: one, site }),
      ).resolves.not.toBeNull();
    });

    it('removes the workspace’s own', async () => {
      await repository.save(connection);

      const removed = await repository.remove({ workspaceId: one, site });

      expect(removed).toBe(true);
      await expect(
        repository.find({ workspaceId: one, site }),
      ).resolves.toBeNull();
    });
  },
);
