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
const outsider = 'f0000000-0000-4000-8000-000000000003';
const outsiderBench = 'f0000000-0000-4000-8000-000000000004';
const joinedFirst = 'f0000000-0000-4000-8000-00000000000b';
const joinedSecond = 'f0000000-0000-4000-8000-00000000000a';

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number() })),
});

/** A database migrated to the step before active workspaces, holding signed-in people with their phones, benches and pairing requests. */
class DeploymentBeforeActiveWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(database: PostgresDatabase) {
    this.database = database;
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.system.execute(query);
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
      `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user'), ('${bench}', 'Bench', 'bench@service.invalid', 'service'), ('${outsider}', 'Grace', 'grace@example.com', 'user'), ('${outsiderBench}', 'Other bench', 'other-bench@service.invalid', 'service')`,
      `insert into workspace (id, name) values ('${foundingWorkspaceId}', 'Good Ground Collective'), ('${joinedFirst}', 'Joined first'), ('${joinedSecond}', 'Joined second')`,
      `insert into workspace_member (workspace_id, user_id, role) values ('${foundingWorkspaceId}', '${person}', 'owner')`,
      `insert into workspace_member (workspace_id, user_id, role, created_at) values ('${joinedSecond}', '${outsider}', 'member', now() - interval '1 day'), ('${joinedFirst}', '${outsider}', 'member', now() - interval '2 days')`,
      `insert into session (token, user_id, expires_at) values ('token', '${person}', now() + interval '1 day'), ('outsider-token', '${outsider}', now() + interval '1 day')`,
      `insert into device_token (user_id, token_hash, token_start, name, platform) values ('${person}', 'hash', 'dash_device_abc', 'Phone', 'ios')`,
      `insert into service_profile (principal_id, owner_user_id, bench_id, description) values ('${bench}', '${person}', 'studio-mac', 'Desk'), ('${outsiderBench}', '${outsider}', 'loft-mac', 'Loft')`,
      `insert into device_code (device_code, user_code, user_id, expires_at, status) values ('approved-code', 'APPROVED', '${person}', now() + interval '1 day', 'approved'), ('pending-code', 'PENDING', '${person}', now() + interval '1 day', 'pending')`,
    ]) {
      await deployment.database.system.execute(statement);
    }
    await deployment.upgrade();
  }
});

afterAll(async () => {
  await deployment?.database.close();
});

describe.skipIf(databaseUrl === null)('adding active workspaces', () => {
  it.each([
    ['session', 'active_workspace_id', 'user_id'],
    ['device_token', 'active_workspace_id', 'user_id'],
    ['service_profile', 'workspace_id', 'owner_user_id'],
  ])(
    "puts a founding member's %s rows in the founding workspace",
    async (table, column, owner) => {
      await expect(
        deployment?.rows(
          `select ${column} as workspace from ${table} where ${owner} = '${person}'`,
        ),
      ).resolves.toEqual([{ workspace: foundingWorkspaceId }]);
    },
  );

  it.each([
    ['session', 'active_workspace_id', 'user_id'],
    ['service_profile', 'workspace_id', 'owner_user_id'],
  ])(
    'puts the %s rows of someone outside the founding workspace in the one they joined first',
    async (table, column, owner) => {
      await expect(
        deployment?.rows(
          `select ${column} as workspace from ${table} where ${owner} = '${outsider}'`,
        ),
      ).resolves.toEqual([{ workspace: joinedFirst }]);
    },
  );

  it('gives a workspace to approved pairing requests only', async () => {
    await expect(
      deployment?.rows(
        'select status, workspace_id as workspace from device_code order by status',
      ),
    ).resolves.toEqual([
      { status: 'approved', workspace: foundingWorkspaceId },
      { status: 'pending', workspace: null },
    ]);
  });

  it('keeps a workspace until the service principals in it are deleted', async () => {
    const workspace = 'f0000000-0000-4000-8000-00000000000c';
    const agent = 'f0000000-0000-4000-8000-000000000005';
    await deployment?.rows(
      `insert into workspace (id, name) values ('${workspace}', 'Staffed')`,
    );
    await deployment?.rows(
      `insert into "user" (id, name, email, kind) values ('${agent}', 'Agent', 'agent@service.invalid', 'service')`,
    );
    await deployment?.rows(
      `insert into service_profile (principal_id, owner_user_id, agent_name, description, workspace_id) values ('${agent}', '${person}', 'scout', 'Scouts', '${workspace}')`,
    );
    const deleteWorkspace = `delete from workspace where id = '${workspace}' returning id`;

    await expect(deployment?.rows(deleteWorkspace)).rejects.toMatchObject({
      cause: { constraint: 'service_profile_workspace_id_workspace_id_fk' },
    });
    await deployment?.rows(`delete from "user" where id = '${agent}'`);

    await expect(deployment?.rows(deleteWorkspace)).resolves.toEqual([
      { id: workspace },
    ]);
  });
});
