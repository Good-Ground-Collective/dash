import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { z } from 'zod';

import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
const name = 'dash_test_active_workspace_migration';
const person = 'f0000000-0000-4000-8000-000000000001';
const bench = 'f0000000-0000-4000-8000-000000000002';

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number() })),
});

/** A database migrated to the step before active workspaces, holding a signed-in person with a phone and a bench. */
class DeploymentBeforeActiveWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(database: PostgresDatabase) {
    this.database = database;
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.orm.execute(query);
    return result.rows;
  }

  static async start(
    serverUrl: string,
  ): Promise<DeploymentBeforeActiveWorkspaces> {
    const server = new pg.Client({ connectionString: serverUrl });
    await server.connect();
    await server.query(`drop database if exists "${name}" with (force)`);
    await server.query(`create database "${name}"`);
    await server.end();

    const url = new URL(serverUrl);
    url.pathname = `/${name}`;
    const database = new PostgresDatabase({
      url: url.toString(),
      queryTimeoutMilliseconds: 0,
    });

    const folder = await mkdtemp(join(tmpdir(), 'dash-migrations-'));
    await cp(MigrationsFolder.path(), folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = journalSchema.parse(
      JSON.parse(await readFile(journalPath, 'utf8')),
    );
    await writeFile(
      journalPath,
      JSON.stringify({
        ...journal,
        entries: journal.entries.filter(({ idx }) => idx <= 113),
      }),
    );
    await database.migrate({ migrationsFolder: folder });
    await rm(folder, { recursive: true });

    return new DeploymentBeforeActiveWorkspaces(database);
  }
}

let deployment: DeploymentBeforeActiveWorkspaces | undefined;

beforeAll(async () => {
  if (databaseUrl !== null) {
    deployment = await DeploymentBeforeActiveWorkspaces.start(databaseUrl);
    for (const statement of [
      `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user'), ('${bench}', 'Bench', 'bench@service.invalid', 'service')`,
      `insert into workspace (id, name) values ('${foundingWorkspaceId}', 'Good Ground Collective')`,
      `insert into workspace_member (workspace_id, user_id, role) values ('${foundingWorkspaceId}', '${person}', 'owner')`,
      `insert into session (token, user_id, expires_at) values ('token', '${person}', now() + interval '1 day')`,
      `insert into device_token (user_id, token_hash, token_start, name, platform) values ('${person}', 'hash', 'dash_device_abc', 'Phone', 'ios')`,
      `insert into service_profile (principal_id, owner_user_id, bench_id, description) values ('${bench}', '${person}', 'studio-mac', 'Desk')`,
    ]) {
      await deployment.database.orm.execute(statement);
    }
    await deployment.upgrade();
  }
});

afterAll(async () => {
  await deployment?.database.close();
});

describe.skipIf(databaseUrl === null)('adding active workspaces', () => {
  it.each([
    ['session', 'active_workspace_id'],
    ['device_token', 'active_workspace_id'],
    ['service_profile', 'workspace_id'],
  ])(
    'puts existing %s rows in the founding workspace',
    async (table, column) => {
      await expect(
        deployment?.rows(`select ${column} as workspace from ${table}`),
      ).resolves.toEqual([{ workspace: foundingWorkspaceId }]);
    },
  );
});
