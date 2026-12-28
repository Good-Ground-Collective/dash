import { sql } from 'drizzle-orm';
import { describe, expect, inject, it } from 'vitest';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';

const databaseUrl = inject('databaseUrl');
const pairer = 'f0000000-0000-4000-8000-000000000001';
const bench = 'f0000000-0000-4000-8000-000000000002';
const workspace = 'f0000000-0000-4000-8000-000000000003';

describe.skipIf(databaseUrl === null)('The Personal benches migration', () => {
  it('leaves the benches already paired Shared', async () => {
    const database = await DatabaseBeforeMigration.create({
      serverUrl: databaseUrl ?? '',
      name: 'dash_test_personal_benches_migration',
      migration: 'personal_benches',
    });
    for (const statement of [
      `insert into "user" (id, name, email, kind) values ('${pairer}', 'Ada', 'ada@example.com', 'user'), ('${bench}', 'Desk', 'desk@example.com', 'service')`,
      `insert into workspace (id, name) values ('${workspace}', 'Team')`,
      `insert into service_profile (principal_id, owner_user_id, workspace_id, bench_id, description) values ('${bench}', '${pairer}', '${workspace}', 'desk', 'The desk machine')`,
    ]) {
      await database.system.execute(statement);
    }

    await database.migrate({ migrationsFolder: MigrationsFolder.path() });

    const stored = await database.system.execute(
      sql`select personal from service_profile`,
    );
    expect(stored.rows).toEqual([{ personal: false }]);
    await database.close();
  }, 60_000);
});
