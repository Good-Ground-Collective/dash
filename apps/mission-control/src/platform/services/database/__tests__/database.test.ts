import { readFile } from 'node:fs/promises';

import { eq, sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';
import { ZodError } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { DrizzleLinkedAccountRepository } from '#src/connections/repositories/linked-accounts/linked-account-repository.ts';
import { adaId } from '#src/github-feed/__tests__/support/github-feed-fixtures.ts';
import { GithubRecordsDatabase } from '#src/github-feed/__tests__/support/github-records-database.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: GithubRecordsDatabase | undefined;

class Stored {
  static database() {
    return GithubRecordsDatabase.required(store).database;
  }

  static async image(): Promise<string | null> {
    const [row] = await Stored.database()
      .system.select({ image: userTable.image })
      .from(userTable)
      .where(eq(userTable.id, adaId));
    return row?.image ?? null;
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await GithubRecordsDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_migrations',
    });
  }
});

beforeEach(async () => {
  await store?.reset();
});

afterAll(async () => {
  await store?.close();
});

describe.skipIf(databaseUrl === null)(
  'migration 0040 backfill of the user photo',
  () => {
    it('backfills the photo of people who linked GitHub before it was kept', async () => {
      const database = Stored.database();
      await new DrizzleLinkedAccountRepository({ database }).save({
        userId: adaId,
        account: {
          provider: 'github',
          externalId: '583231',
          url: 'https://github.com/ada',
          login: 'ada',
          kind: 'user',
        },
        sealedAccessToken: 'sealed',
        accessTokenExpiresAt: null,
        sealedRefreshToken: null,
        refreshTokenExpiresAt: null,
      });
      await database.system
        .update(userTable)
        .set({ image: null })
        .where(eq(userTable.id, adaId));
      const backfill = await readFile(
        MigrationsFolder.file('0040_backfill_user_image.sql'),
        'utf8',
      );

      await database.system.execute(sql.raw(backfill));

      expect(await Stored.image()).toBe(
        'https://avatars.githubusercontent.com/u/583231?v=4&s=72',
      );
    });
  },
);

describe('PostgresDatabase', () => {
  it('rejects a connection URL that is not Postgres', () => {
    expect(() => new PostgresDatabase({ url: 'not-a-url' })).toThrow(ZodError);
  });
});

describe.skipIf(databaseUrl === null)('PostgresDatabase.inWorkspace', () => {
  it('rolls back what the work wrote when it throws', async () => {
    const database = Stored.database();
    const before = await Stored.image();

    const work = database.inWorkspace(foundingWorkspaceId, async (tx) => {
      await tx
        .update(userTable)
        .set({ image: 'https://example.com/never-kept.png' })
        .where(eq(userTable.id, adaId));
      throw new Error('the work failed');
    });

    await expect(work).rejects.toThrow('the work failed');
    expect(await Stored.image()).toBe(before);
  });

  it('leaves neither the role nor the workspace on the pooled connection', async () => {
    const database = Stored.database();
    const session = sql`select pg_backend_pid() as pid, current_user as role, current_setting('app.workspace_id', true) as workspace`;

    const inside = await database.inWorkspace(foundingWorkspaceId, (tx) =>
      tx.execute(session),
    );
    const after = await database.system.execute(session);

    expect(inside.rows[0]).toMatchObject({
      role: 'mission_control_app',
      workspace: foundingWorkspaceId,
    });
    expect(after.rows[0]).toMatchObject({
      pid: inside.rows[0]?.['pid'],
      workspace: '',
    });
    expect(after.rows[0]?.['role']).not.toBe('mission_control_app');
  });
});
