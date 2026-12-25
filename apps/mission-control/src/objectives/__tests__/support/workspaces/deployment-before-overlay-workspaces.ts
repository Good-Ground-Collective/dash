import { randomUUID } from 'node:crypto';

import { z } from 'zod';

import { DatabaseBeforeMigration } from '#src/platform/__tests__/support/database-before-migration.ts';
import { MigrationsFolder } from '#src/platform/__tests__/support/migrations-folder.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const deploymentBeforeOverlayWorkspacesPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** An overlay as it was stored for one person, edited at `updatedAt`. */
export interface PersonalOverlay {
  userId: string;
  nodeId: string;
  updatedAt?: string;
  priority?: 'P1' | 'P2' | 'P3';
  dueDate?: string;
}

/** An orphan as it was stored for one person. */
export interface PersonalOrphan {
  userId: string;
  nodeId: string;
  title: string;
  orphanedAt: string;
  keptAt?: string | undefined;
}

/** A database migrated to the step before objective overlays had a workspace. */
export class DeploymentBeforeOverlayWorkspaces {
  readonly database: Database;

  private constructor(
    props: z.input<typeof deploymentBeforeOverlayWorkspacesPropsSchema>,
  ) {
    this.database =
      deploymentBeforeOverlayWorkspacesPropsSchema.parse(props).database;
  }

  async addPerson(userId: string): Promise<void> {
    await this.run(
      `insert into "user" (id, name, email, kind) values ('${userId}', 'Person', '${userId}@example.com', 'user')`,
    );
  }

  async addWorkspace(props: { id: string; createdAt: string }): Promise<void> {
    await this.run(
      `insert into workspace (id, name, created_at) values ('${props.id}', 'Team', '${props.createdAt}')`,
    );
  }

  async join(props: {
    userId: string;
    workspaceId: string;
    createdAt?: string;
  }): Promise<void> {
    await this.run(
      `insert into workspace_member (workspace_id, user_id, role, created_at) values ('${props.workspaceId}', '${props.userId}', 'member', '${props.createdAt ?? '2026-01-01'}')`,
    );
  }

  /** A Jira connection of the workspace holding `nodeId` as an initiative, epic or ticket. */
  async hold(props: {
    workspaceId: string;
    connectedBy: string;
    level: 'initiative' | 'epic' | 'ticket';
    nodeId: string;
  }): Promise<void> {
    const connectionId = randomUUID();
    await this.run(
      `insert into connection (id, workspace_id, provider, kind, account_external_id, account_login, account_kind, account_url, connected_by) values ('${connectionId}', '${props.workspaceId}', 'jira', 'guest', '${connectionId}', 'acme', 'organization', 'https://example.com', '${props.connectedBy}')`,
    );
    const [columns, values] =
      props.level === 'ticket'
        ? [', epic_node_id, position', ", 'epic', 0"]
        : ['', ''];
    await this.run(
      `insert into objective_${props.level} (connection_id, node_id, title, url, state, status_name, stage, last_activity_at, synced_at${columns}) values ('${connectionId}', '${props.nodeId}', 'Held', 'https://example.com', 'open', 'To do', 'todo', now(), now()${values})`,
    );
  }

  async addOverlay(overlay: PersonalOverlay): Promise<void> {
    const { userId, nodeId, updatedAt = '2026-06-01' } = overlay;
    await this.run(
      `insert into objective_overlay (user_id, node_id, parked, priority, due_date, updated_at) values ('${userId}', '${nodeId}', true, ${DeploymentBeforeOverlayWorkspaces.literal(overlay.priority)}, ${DeploymentBeforeOverlayWorkspaces.literal(overlay.dueDate)}, '${updatedAt}')`,
    );
  }

  async addOrphan(orphan: PersonalOrphan): Promise<void> {
    await this.run(
      `insert into objective_overlay_orphan (user_id, node_id, title, orphaned_at, kept_at) values ('${orphan.userId}', '${orphan.nodeId}', '${orphan.title}', '${orphan.orphanedAt}', ${DeploymentBeforeOverlayWorkspaces.literal(orphan.keptAt)})`,
    );
  }

  async upgrade(): Promise<void> {
    await this.database.migrate({ migrationsFolder: MigrationsFolder.path() });
  }

  async rows(query: string): Promise<unknown[]> {
    const result = await this.database.orm.execute(query);
    return result.rows;
  }

  /** Each overlay by the workspace it ended up in and who edited it. */
  async overlays(): Promise<unknown[]> {
    return this.rows(
      'select node_id as "nodeId", workspace_id as "workspaceId", updated_by as "updatedBy" from objective_overlay order by node_id collate "C", workspace_id',
    );
  }

  /** Each orphan by the workspace it ended up in and who it came from. */
  async orphans(): Promise<unknown[]> {
    return this.rows(
      'select node_id as "nodeId", workspace_id as "workspaceId", updated_by as "updatedBy", title, kept_at is not null as kept from objective_overlay_orphan order by node_id collate "C", workspace_id',
    );
  }

  private async run(statement: string): Promise<void> {
    await this.database.orm.execute(statement);
  }

  static async open(props: {
    serverUrl: string;
    name: string;
  }): Promise<DeploymentBeforeOverlayWorkspaces> {
    return new DeploymentBeforeOverlayWorkspaces({
      database: await DatabaseBeforeMigration.create({
        ...props,
        migration: 'objective_overlay_workspaces',
      }),
    });
  }

  private static literal(value: string | undefined): string {
    return value === undefined ? 'null' : `'${value}'`;
  }
}
