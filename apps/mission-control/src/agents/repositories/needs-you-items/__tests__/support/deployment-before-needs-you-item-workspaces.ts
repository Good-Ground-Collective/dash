import { sql } from 'drizzle-orm';
import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';

/** The three people the old deployment holds items for, keyed by name. */
export const itemOwners = {
  ada: 'e0000000-0000-4000-8000-000000000001',
  grace: 'e0000000-0000-4000-8000-000000000002',
  loner: 'e0000000-0000-4000-8000-000000000003',
} as const;

const connection = 'e0000000-0000-4000-8000-000000000010';
const artifact = 'e0000000-0000-4000-8000-000000000011';
const profiled = 'e0000000-0000-4000-8000-000000000012';
const sessionOnly = 'e0000000-0000-4000-8000-000000000013';
const unknownReporter = 'e0000000-0000-4000-8000-000000000014';

/** Each item an old deployment can hold, by the name it is read back under. */
export type OldItem =
  | 'agentWithProfile'
  | 'agentWithSessionOnly'
  | 'agentWithNeither'
  | 'stoppedResponding'
  | 'majorBreak'
  | 'jiraDue'
  | 'artifactCard'
  | 'mentionReadElsewhere'
  | 'mentionReadInBoth'
  | 'mentionReadWhereNotAMember'
  | 'mentionDeleted'
  | 'mentionDeletedForLoner'
  | 'orphanedObjective';

const deploymentBeforeNeedsYouItemWorkspacesPropsSchema = z.object({
  database: z.custom<PostgresDatabase>(),
});

/** A database migrated to the step before Needs you items had a workspace. */
export class DeploymentBeforeNeedsYouItemWorkspaces {
  readonly database: PostgresDatabase;

  private constructor(
    props: z.input<typeof deploymentBeforeNeedsYouItemWorkspacesPropsSchema>,
  ) {
    this.database =
      deploymentBeforeNeedsYouItemWorkspacesPropsSchema.parse(props).database;
  }

  /** Rows of every kind and of each way a kind's workspace can be missing, with what they are read from in `elsewhere`. Ada belongs to `home` and `elsewhere`, Grace to `elsewhere`, and the loner to none. */
  async addEveryKind(props: {
    home: string;
    elsewhere: string;
  }): Promise<void> {
    await this.addSources(props);
    await this.addAgentItems();
    await this.addConnectionAndArtifactItems();
    await this.addMentionItems();
    await this.addItem({
      name: 'orphanedObjective',
      columns: `kind, owner_user_id, node_id`,
      values: `'orphaned_objective', '${itemOwners.ada}', 'node-1'`,
    });
  }

  /** Items that need no workspace to exist, for a deployment that has none. */
  async addItemsWithoutWorkspace(): Promise<void> {
    await this.addAgentItem({
      name: 'agentWithNeither',
      reporter: unknownReporter,
    });
    await this.addMentionItem({
      name: 'mentionDeleted',
      owner: itemOwners.grace,
    });
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  /** The workspace each item ended up in, by the name it was added under. */
  async itemWorkspaces(): Promise<Record<string, string>> {
    const { rows } = await this.database.orm.execute(
      sql`select coalesce(node_id, mention_external_id, issue_key, break_workflow, session_id, 'artifactCard') as "name", workspace_id as "workspaceId" from needs_you_item`,
    );
    return Object.fromEntries(
      rows.map((row) => {
        const { name, workspaceId } = z
          .object({ name: z.string(), workspaceId: z.uuid() })
          .parse(row);
        return [name === 'node-1' ? 'orphanedObjective' : name, workspaceId];
      }),
    );
  }

  /** The members of each workspace, with their roles. */
  async memberships(): Promise<unknown[]> {
    const { rows } = await this.database.orm.execute(
      sql`select workspace_id as "workspaceId", user_id as "userId", role from workspace_member order by user_id`,
    );
    return rows;
  }

  private async run(statement: string): Promise<void> {
    await this.database.orm.execute(sql.raw(statement));
  }

  private async addSources(props: {
    home: string;
    elsewhere: string;
  }): Promise<void> {
    const { home, elsewhere } = props;
    for (const [workspaceId, userId] of [
      [home, itemOwners.ada],
      [elsewhere, itemOwners.ada],
      [elsewhere, itemOwners.grace],
    ]) {
      await this.run(
        `insert into workspace_member (workspace_id, user_id, role) values ('${workspaceId}', '${userId}', 'member')`,
      );
    }
    await this.run(
      `insert into service_profile (principal_id, owner_user_id, workspace_id, description) values ('${profiled}', '${itemOwners.ada}', '${elsewhere}', 'A synthetic bench')`,
    );
    await this.run(
      `insert into agent_session (reported_by, session_id, reporter_name, harness, status, highest_seq, reported_at, workspace_id) values ('${sessionOnly}', 'agentWithSessionOnly', 'seth-laptop', 'claude-code', 'working', 1, now(), '${elsewhere}')`,
    );
    await this.run(
      `insert into connection (id, workspace_id, provider, kind, account_external_id, account_login, account_kind, account_url) values ('${connection}', '${elsewhere}', 'jira', 'guest', '1', 'acme', 'organization', 'https://example.com')`,
    );
    await this.run(
      `insert into artifact (id, service_profile_id, workspace_id, session_id, title, kind, latest_version) values ('${artifact}', '${profiled}', '${elsewhere}', 'session-1', 'Mockup', 'html', 1)`,
    );
    for (const [externalId, userId, workspaceId] of [
      ['mentionReadElsewhere', itemOwners.ada, elsewhere],
      ['mentionReadInBoth', itemOwners.ada, elsewhere],
      ['mentionReadInBoth', itemOwners.ada, home],
      ['mentionReadWhereNotAMember', itemOwners.grace, home],
      ['mentionReadWhereNotAMember', itemOwners.grace, elsewhere],
    ]) {
      await this.run(
        `insert into mention (user_id, workspace_id, provider, external_id, url, kind, author_handle, author_name, text, subject, mentioned_at) values ('${userId}', '${workspaceId}', 'jira', '${externalId}', 'https://example.com', 'comment', 'acct-grace', 'Grace', 'Ready?', 'DL-10', now())`,
      );
    }
  }

  private async addAgentItems(): Promise<void> {
    await this.addAgentItem({ name: 'agentWithProfile', reporter: profiled });
    await this.addAgentItem({
      name: 'agentWithSessionOnly',
      reporter: sessionOnly,
    });
    await this.addAgentItem({
      name: 'agentWithNeither',
      reporter: unknownReporter,
    });
    await this.addAgentItem({
      name: 'stoppedResponding',
      reporter: profiled,
      kind: 'stopped_responding',
    });
  }

  private async addConnectionAndArtifactItems(): Promise<void> {
    await this.addItem({
      name: 'majorBreak',
      columns: `kind, owner_user_id, connection_id, break_repository, break_workflow, break_branch, break_run_number, break_run_url`,
      values: `'major_break', '${itemOwners.ada}', '${connection}', 'acme/app', 'majorBreak', 'main', 1, 'https://example.com'`,
    });
    await this.addItem({
      name: 'jiraDue',
      columns: `kind, owner_user_id, connection_id, issue_key, issue_summary, issue_url, issue_due_date`,
      values: `'jira_due_issue', '${itemOwners.ada}', '${connection}', 'jiraDue', 'Fix it', 'https://example.com', '2026-12-02'`,
    });
    await this.addItem({
      name: 'artifactCard',
      columns: `kind, owner_user_id, artifact_id`,
      values: `'artifact_to_look_at', '${itemOwners.ada}', '${artifact}'`,
    });
  }

  private async addMentionItems(): Promise<void> {
    for (const [name, owner] of [
      ['mentionReadElsewhere', itemOwners.ada],
      ['mentionReadInBoth', itemOwners.ada],
      ['mentionReadWhereNotAMember', itemOwners.grace],
      ['mentionDeleted', itemOwners.grace],
      ['mentionDeletedForLoner', itemOwners.loner],
    ] as const) {
      await this.addMentionItem({ name, owner });
    }
  }

  private async addMentionItem(props: {
    name: OldItem;
    owner: string;
  }): Promise<void> {
    await this.addItem({
      name: props.name,
      columns: `kind, owner_user_id, mention_provider, mention_external_id, mention_author, mention_excerpt, mention_url, mention_subject, mention_urgency`,
      values: `'mention', '${props.owner}', 'jira', '${props.name}', 'Grace', 'Ready?', 'https://example.com', 'DL-10', 3`,
    });
  }

  private async addAgentItem(props: {
    name: OldItem;
    reporter: string;
    kind?: 'needs_input' | 'stopped_responding';
  }): Promise<void> {
    await this.addItem({
      name: props.name,
      columns: `kind, reported_by, session_id, resolved_at`,
      values: `'${props.kind ?? 'needs_input'}', '${props.reporter}', '${props.name}', now()`,
    });
  }

  private async addItem(props: {
    name: OldItem;
    columns: string;
    values: string;
  }): Promise<void> {
    await this.run(
      `insert into needs_you_item (${props.columns}) values (${props.values})`,
    );
  }

  /** A database before the migration holding the three people and the named workspaces. */
  static async open(props: {
    serverUrl: string;
    name: string;
    workspaces: readonly { id: string; createdAt: string }[];
  }): Promise<DeploymentBeforeNeedsYouItemWorkspaces> {
    const deployment = new DeploymentBeforeNeedsYouItemWorkspaces({
      database: await DatabaseBeforeMigration.create({
        ...props,
        migration: 'needs_you_item_workspaces',
      }),
    });
    for (const [name, id] of Object.entries(itemOwners)) {
      await deployment.run(
        `insert into "user" (id, name, email, kind, created_at) values ('${id}', '${name}', '${name}@example.com', 'user', '2026-01-0${id.slice(-1)}T00:00:00Z')`,
      );
    }
    for (const id of [profiled, sessionOnly]) {
      await deployment.run(
        `insert into "user" (id, name, email, kind) values ('${id}', 'Bench', '${id}@example.com', 'service')`,
      );
    }
    for (const { id, createdAt } of props.workspaces) {
      await deployment.run(
        `insert into workspace (id, name, created_at) values ('${id}', 'Team', '${createdAt}')`,
      );
    }
    return deployment;
  }
}
