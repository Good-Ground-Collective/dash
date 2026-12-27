import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import pg from 'pg';
import { z } from 'zod';

import {
  adaId,
  graceId,
  ownedId,
} from '#src/objectives/__tests__/support/objectives-fixtures.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string() })),
});

const jiraId = '10000000-0000-4000-8000-0000000000a1';
/** A second connection to acme, whose account sorts after Ada's and so loses a conflict. */
const gracesId = '10000000-0000-4000-8000-0000000000b2';

/**
 * A database migrated up to the old field-mapping tables, holding two people's choices in one
 * workspace, and then migrated the rest of the way.
 */
export class FieldMappingMove {
  private database: PostgresDatabase | undefined;

  async run(props: { serverUrl: string; name: string }): Promise<void> {
    const url = new URL(props.serverUrl);
    url.pathname = `/${props.name}`;
    await FieldMappingMove.recreate(props);
    this.database = new PostgresDatabase({
      url: url.toString(),
      queryTimeoutMilliseconds: 0,
    });

    const earlier = await FieldMappingMove.earlierMigrations();
    try {
      await this.database.migrate({ migrationsFolder: earlier });
    } finally {
      await rm(earlier, { recursive: true, force: true });
    }
    const seed = [
      ...FieldMappingMove.connections(),
      ...FieldMappingMove.stored(),
    ];
    for (const statement of seed) {
      await this.rows(statement);
    }
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async rows(statement: string): Promise<unknown[][]> {
    const result = await this.database?.orm.execute(statement);
    return (result?.rows ?? []).map((row) => Object.values(row));
  }

  async close(): Promise<void> {
    await this.database?.close();
  }

  private static async recreate(props: {
    serverUrl: string;
    name: string;
  }): Promise<void> {
    const server = new pg.Client({ connectionString: props.serverUrl });
    await server.connect();
    try {
      await server.query(
        `drop database if exists "${props.name}" with (force)`,
      );
      await server.query(`create database "${props.name}"`);
    } finally {
      await server.end();
    }
  }

  /** A copy of the migrations whose journal stops before the move. */
  private static async earlierMigrations(): Promise<string> {
    const folder = await mkdtemp(join(tmpdir(), 'dash-migrations-'));
    await cp(MigrationsFolder.path(), folder, { recursive: true });
    const journalPath = join(folder, 'meta', '_journal.json');
    const journal = journalSchema.parse(
      JSON.parse(await readFile(journalPath, 'utf8')),
    );
    const moved = journal.entries.findIndex(
      ({ tag }) => tag === '0137_move_field_mappings',
    );
    await writeFile(
      journalPath,
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, moved) }),
    );
    return folder;
  }

  private static connections(): string[] {
    const connection = (
      id: string,
      provider: string,
      login: string,
      connectedBy: string,
    ) =>
      `insert into connection (id, workspace_id, provider, kind, installation_id,
        account_external_id, account_login, account_kind, account_url, settings_url,
        repository_selection, connected_by)
      values ('${id}', '${foundingWorkspaceId}', '${provider}',
        '${provider === 'jira' ? 'guest' : 'owned'}',
        ${provider === 'jira' ? 'null' : `'${id}'`}, '${id}', '${login}', 'user',
        'https://example.com', 'https://example.com', 'all', '${connectedBy}')`;

    return [
      `insert into workspace (id, name) values ('${foundingWorkspaceId}', 'Founding')
        on conflict do nothing`,
      `insert into "user" (id, name, email) values
        ('${adaId}', 'Ada', 'ada@example.com'), ('${graceId}', 'Grace', 'grace@example.com')`,
      connection(ownedId, 'github', 'ada', adaId),
      connection(gracesId, 'github', 'grace', graceId),
      connection(jiraId, 'jira', 'ada', adaId),
      `insert into connection_jira_credential
        (connection_id, workspace_id, connected_by, site, email, sealed_token, last_four)
      values ('${jiraId}', '${foundingWorkspaceId}', '${adaId}', 'Acme.atlassian.net',
        'ada@example.com', 'v1.sealed.for.test', '6789')`,
    ];
  }

  private static stored(): string[] {
    const choice = (
      id: string,
      scope: string,
      kind: string,
      field: string,
      name = field,
    ) =>
      `insert into tracker_field_choice (connection_id, scope_node_id, kind, field_id, field_name)
      values ('${id}', '${scope}', '${kind}', '${field}', '${name}')`;
    const value = (
      id: string,
      scope: string,
      field: string,
      raw: string,
      defaultPriority: string | null,
      override: string | null,
    ) =>
      `insert into tracker_priority_value
        (connection_id, scope_node_id, field_id, raw_value, default_priority, override_priority)
      values ('${id}', '${scope}', '${field}', '${raw}',
        ${defaultPriority === null ? 'null' : `'${defaultPriority}'`},
        ${override === null ? 'null' : `'${override}'`})`;
    const ticket = (id: string, key: string, field: string, raw: string) =>
      `insert into objective_ticket (connection_id, node_id, title, url, state, status_name,
        stage, last_activity_at, synced_at, epic_node_id, position, priority_raw, priority_field_id)
      values ('${id}', '${key}', '${key}', 'https://acme.atlassian.net/browse/${key}', 'open',
        'To do', 'todo', now(), now(), 'E1', 0, '${raw}', '${field}')`;

    return [
      choice(ownedId, 'Acme', 'priority', 'Severity'),
      choice(gracesId, 'acme', 'priority', 'Severity'),
      choice(gracesId, 'acme', 'due_date', 'Deadline'),
      choice(jiraId, 'NBND', 'priority', 'customfield_1', 'Impact'),
      value(ownedId, 'acme', 'Severity', 'High', 'P1', null),
      value(gracesId, 'acme', 'Severity', 'High', 'P1', 'P3'),
      value(ownedId, 'acme', 'Severity', 'Medium', 'P2', null),
      value(ownedId, 'acme', 'Severity', 'Low', 'P3', 'none'),
      value(gracesId, 'acme', 'Severity', 'Low', 'P3', null),
      value(ownedId, 'acme', 'Severity', 'Someday', null, 'P1'),
      value(gracesId, 'acme', 'Severity', 'Someday', null, 'P2'),
      value(ownedId, 'acme', 'Unchosen', 'Urgent', 'P1', 'P2'),
      value(jiraId, 'nbnd', 'customfield_1', 'Sev 1', null, 'P2'),
      ticket(ownedId, 'T-1', 'Severity', 'High'),
      ticket(jiraId, 'NBND-1', 'customfield_1', 'Sev 1'),
      ticket(jiraId, 'FRT-7', 'customfield_1', 'Sev 1'),
    ];
  }
}
