import { afterEach, describe, expect, inject, it } from 'vitest';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { SeededRows } from '#src/workspaces/__tests__/support/memberships/seeded/seeded-rows.ts';

const databaseUrl = inject('databaseUrl');

const person = 'f0000000-0000-4000-8000-0000000000a1';
const sides = (['a', 'b'] as const).map(
  (tag) => new SeededRows({ tag, ownerId: person, memberId: person }),
);

let database: PostgresDatabase | undefined;
afterEach(async () => {
  await database?.close();
});

/**
 * Two workspaces with a bench and a sample each, stored before samples had a workspace of their
 * own.
 */
class StoredSamples {
  static statements(): string[] {
    return sides.flatMap((rows) => [
      rows.insert('workspace', { id: rows.workspaceId, name: rows.tag }),
      rows.insert('user', {
        id: rows.id(10),
        name: `Bench ${rows.tag}`,
        email: `bench-${rows.tag}@example.com`,
        kind: 'service',
      }),
      rows.insert('service_profile', {
        principalId: rows.id(10),
        ownerUserId: person,
        workspaceId: rows.workspaceId,
        benchId: 'studio',
        description: 'A bench',
      }),
      rows.insert('bench_metric_sample', {
        serviceProfileId: rows.id(10),
        sampledAt: '2026-01-01T00:00:00Z',
        cpuPercent: 1,
        memoryUsedBytes: 1,
        memoryTotalBytes: 2,
        disks: '[]',
        diskUsedBytes: 1,
        networkBytesIn: 1,
        networkBytesOut: 1,
      }),
    ]);
  }
}

describe.skipIf(databaseUrl === null)(
  'upgrading stored bench samples into workspaces',
  () => {
    it("gives each sample its bench's workspace", async () => {
      database = await DatabaseBeforeMigration.create({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_sample_workspaces',
        migration: 'transcript_sample_workspaces',
      });
      for (const statement of [
        `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user')`,
        ...StoredSamples.statements(),
      ]) {
        await database.system.execute(statement);
      }

      await database.migrate({ migrationsFolder: MigrationsFolder.path() });

      const samples = await database.system.execute(
        `select service_profile_id as "benchId", workspace_id as "workspaceId" from bench_metric_sample order by service_profile_id`,
      );
      expect(samples.rows).toEqual(
        sides.map((rows) => ({
          benchId: rows.id(10),
          workspaceId: rows.workspaceId,
        })),
      );
    });
  },
);
