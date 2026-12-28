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
const person = 'f0000000-0000-4000-8000-000000000001';
const bench = 'f0000000-0000-4000-8000-000000000002';
const revoked = 'f0000000-0000-4000-8000-000000000003';
const benchWorkspace = 'f0000000-0000-4000-8000-00000000000a';
const firstWorkspace = 'f0000000-0000-4000-8000-00000000000b';

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number() })),
});

/** A database migrated to the step before agent sessions carried a workspace. */
class DeploymentBeforeSessionWorkspaces {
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

  /** The workspace of each reporter's rows in `table`. */
  async workspacesIn(table: string): Promise<unknown[]> {
    return this.rows(
      `select reported_by as reporter, workspace_id as workspace from ${table} order by reported_by nulls last`,
    );
  }

  /** Stores what `storeReports` does, with the bench profiled in the bench’s workspace. */
  async report(): Promise<void> {
    await this.storeReports();
    await this.rows(
      `insert into service_profile (principal_id, owner_user_id, bench_id, description, workspace_id) values ('${bench}', '${person}', 'studio-mac', 'Desk', '${benchWorkspace}')`,
    );
  }

  /** Stores a session, its usage and a heartbeat from each of the bench, the revoked key and, for heartbeats, a deleted account. */
  async storeReports(): Promise<void> {
    for (const statement of [
      `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user'), ('${bench}', 'Bench', 'bench@service.invalid', 'service'), ('${revoked}', 'Old bench', 'old-bench@service.invalid', 'service')`,
      `insert into agent_session (reported_by, session_id, reporter_name, harness, status, highest_seq, reported_at) values ('${bench}', 's', 'studio-mac', 'claude-code', 'working', 1, now()), ('${revoked}', 's', 'old-mac', 'claude-code', 'working', 1, now())`,
      `insert into agent_session_usage (reported_by, session_id, measure, series, start_time_unix_nano, time_unix_nano, value) values ('${bench}', 's', 'input_tokens', 'a', 1, 2, 3), ('${revoked}', 's', 'input_tokens', 'a', 1, 2, 3)`,
      `insert into agent_heartbeat (reported_by, reporter_name, session_id, seq, harness, status, emitted_at) values ('${bench}', 'studio-mac', 's', 1, 'claude-code', 'working', now()), ('${revoked}', 'old-mac', 's', 1, 'claude-code', 'working', now()), (null, 'gone-mac', 's', 2, 'claude-code', 'working', now())`,
    ]) {
      await this.database.system.execute(statement);
    }
  }

  static async start(props: {
    serverUrl: string;
    name: string;
  }): Promise<DeploymentBeforeSessionWorkspaces> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    await server.query(`drop database if exists "${props.name}" with (force)`);
    await server.query(`create database "${props.name}"`);
    await server.end();

    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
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
        entries: journal.entries.filter(({ idx }) => idx <= 114),
      }),
    );
    await database.migrate({ migrationsFolder: folder });
    await rm(folder, { recursive: true });

    return new DeploymentBeforeSessionWorkspaces(database);
  }
}

const tables = ['agent_session', 'agent_session_usage', 'agent_heartbeat'];
let founded: DeploymentBeforeSessionWorkspaces | undefined;
let setUpSince: DeploymentBeforeSessionWorkspaces | undefined;
let workspaceless: DeploymentBeforeSessionWorkspaces | undefined;

beforeAll(async () => {
  if (databaseUrl === null) {
    return;
  }
  founded = await DeploymentBeforeSessionWorkspaces.start({
    serverUrl: databaseUrl,
    name: 'dash_test_session_workspace_migration',
  });
  await founded.rows(
    `insert into workspace (id, name) values ('${foundingWorkspaceId}', 'Good Ground Collective'), ('${benchWorkspace}', 'The bench’s')`,
  );
  await founded.report();
  await founded.upgrade();

  setUpSince = await DeploymentBeforeSessionWorkspaces.start({
    serverUrl: databaseUrl,
    name: 'dash_test_session_workspace_migration_set_up',
  });
  await setUpSince.rows(
    `insert into workspace (id, name, created_at) values ('${benchWorkspace}', 'Later', now()), ('${firstWorkspace}', 'Set up', now() - interval '1 day')`,
  );
  await setUpSince.report();
  await setUpSince.upgrade();

  workspaceless = await DeploymentBeforeSessionWorkspaces.start({
    serverUrl: databaseUrl,
    name: 'dash_test_session_workspace_migration_workspaceless',
  });
  await workspaceless.storeReports();
  await workspaceless.upgrade();
});

afterAll(async () => {
  await founded?.database.close();
  await setUpSince?.database.close();
  await workspaceless?.database.close();
});

describe.skipIf(databaseUrl === null)(
  'adding workspaces to agent sessions',
  () => {
    it.each(tables)(
      'puts %s rows in the reporter’s workspace, else the founding one',
      async (table) => {
        const reporterless =
          table === 'agent_heartbeat'
            ? [{ reporter: null, workspace: foundingWorkspaceId }]
            : [];

        await expect(founded?.workspacesIn(table)).resolves.toEqual([
          { reporter: bench, workspace: benchWorkspace },
          { reporter: revoked, workspace: foundingWorkspaceId },
          ...reporterless,
        ]);
      },
    );

    it.each(tables)(
      'puts unattributed %s rows in the oldest workspace where there is no founding one',
      async (table) => {
        const reporterless =
          table === 'agent_heartbeat'
            ? [{ reporter: null, workspace: firstWorkspace }]
            : [];

        await expect(setUpSince?.workspacesIn(table)).resolves.toEqual([
          { reporter: bench, workspace: benchWorkspace },
          { reporter: revoked, workspace: firstWorkspace },
          ...reporterless,
        ]);
      },
    );

    it.each(tables)(
      'deletes %s rows where there is no workspace to put them in',
      async (table) => {
        await expect(
          workspaceless?.rows('select id from workspace'),
        ).resolves.toEqual([]);
        await expect(
          workspaceless?.rows(`select * from ${table}`),
        ).resolves.toEqual([]);
      },
    );

    it('deletes what a workspace’s agents reported with the workspace', async () => {
      await founded?.rows(`delete from "user" where id = '${bench}'`);

      await founded?.rows(
        `delete from workspace where id = '${benchWorkspace}'`,
      );

      await expect(
        founded?.rows(
          tables
            .map(
              (table) =>
                `select '${table}' as name from ${table} where workspace_id = '${benchWorkspace}'`,
            )
            .join(' union all '),
        ),
      ).resolves.toEqual([]);
    });
  },
);
