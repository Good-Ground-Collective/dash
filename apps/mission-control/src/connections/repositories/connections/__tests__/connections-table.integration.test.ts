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
const older = 'f0000000-0000-4000-8000-00000000000b';
const newer = 'f0000000-0000-4000-8000-00000000000a';
const connection = 'f0000000-0000-4000-8000-000000000002';

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ idx: z.number() })),
});

/** A database migrated to the step before connections had a workspace, holding a connection, an install request and two pull review submissions, one of which lost its connection. */
class DeploymentBeforeConnectionWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(database: PostgresDatabase) {
    this.database = database;
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.orm.execute(query);
    return result.rows;
  }

  /** Each backfilled table's rows by the workspace they ended up in. */
  async workspaces(): Promise<unknown[]> {
    return this.rows(
      `select 'connection' as "table", workspace_id as "workspace" from connection
       union all select 'install_request', workspace_id from install_request
       union all select 'submission', workspace_id from github_pull_review_submission
       order by 1`,
    );
  }

  /** Migrates a new database called `name`, stores `workspaces` and the rows, then upgrades it. */
  static async upgraded(props: {
    serverUrl: string;
    name: string;
    workspaces: readonly { id: string; createdAt: string }[];
  }): Promise<DeploymentBeforeConnectionWorkspaces> {
    const database = await DeploymentBeforeConnectionWorkspaces.before(props);
    const submission = (key: string, connectionId: string) =>
      `insert into github_pull_review_submission (user_id, idempotency_key, pull_request_node_id, connection_id, connection_kind, repository, number, event, commit_id, posted_as) values ('${person}', '${key}', 'PR_1', ${connectionId}, 'owned', 'acme/app', 7, 'APPROVE', 'abc', 'ada')`;
    for (const statement of [
      `insert into "user" (id, name, email, kind) values ('${person}', 'Ada', 'ada@example.com', 'user')`,
      ...props.workspaces.map(
        ({ id, createdAt }) =>
          `insert into workspace (id, name, created_at) values ('${id}', 'Team', '${createdAt}')`,
      ),
      `insert into connection (id, provider, kind, installation_id, account_external_id, account_login, account_kind, account_url, settings_url, repository_selection, connected_by) values ('${connection}', 'github', 'owned', '42', '9919', 'acme', 'organization', 'https://github.com/acme', 'https://github.com/settings', 'all', '${person}')`,
      `insert into install_request (user_id, provider, account_external_id) values ('${person}', 'github', '7070')`,
      submission(crypto.randomUUID(), `'${connection}'`),
      submission(crypto.randomUUID(), 'null'),
    ]) {
      await database.orm.execute(statement);
    }
    await database.migrate({ migrationsFolder: MigrationsFolder.path() });

    return new DeploymentBeforeConnectionWorkspaces(database);
  }

  private static async before(props: {
    serverUrl: string;
    name: string;
  }): Promise<PostgresDatabase> {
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

    return database;
  }
}

const branches = [
  {
    case: 'the founding workspace, though another is older',
    name: 'dash_test_connection_workspaces_founding',
    workspaces: [
      { id: older, createdAt: '2026-01-01T00:00:00Z' },
      { id: foundingWorkspaceId, createdAt: '2026-02-01T00:00:00Z' },
    ],
    expected: foundingWorkspaceId,
  },
  {
    case: 'the oldest workspace without the founding one',
    name: 'dash_test_connection_workspaces_oldest',
    workspaces: [
      { id: newer, createdAt: '2026-02-01T00:00:00Z' },
      { id: older, createdAt: '2026-01-01T00:00:00Z' },
    ],
    expected: older,
  },
];

describe.skipIf(databaseUrl === null).each(branches)(
  'giving connections a workspace',
  (branch) => {
    let deployment: DeploymentBeforeConnectionWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeConnectionWorkspaces.upgraded({
        serverUrl: databaseUrl ?? '',
        name: branch.name,
        workspaces: branch.workspaces,
      });
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it(`puts every row in ${branch.case}`, async () => {
      await expect(deployment?.workspaces()).resolves.toEqual(
        [
          'connection',
          'install_request',
          'submission',
          'submission',
        ].map((table) => ({ table, workspace: branch.expected })),
      );
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'giving connections a workspace where there is none',
  () => {
    let deployment: DeploymentBeforeConnectionWorkspaces | undefined;

    beforeAll(async () => {
      deployment = await DeploymentBeforeConnectionWorkspaces.upgraded({
        serverUrl: databaseUrl ?? '',
        name: 'dash_test_connection_workspaces_none',
        workspaces: [],
      });
    }, 60_000);

    afterAll(async () => {
      await deployment?.database.close();
    });

    it('deletes the rows of all three tables', async () => {
      await expect(deployment?.workspaces()).resolves.toEqual([]);
    });
  },
);
