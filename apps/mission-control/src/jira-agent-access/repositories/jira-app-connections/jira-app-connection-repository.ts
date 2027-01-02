import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { jiraAppConnectionTable } from '#src/jira-agent-access/repositories/jira-app-connections/jira-app-connections-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

export type JiraAppConnection = typeof jiraAppConnectionTable.$inferSelect;

export interface JiraAppConnectionRepository {
  find(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraAppConnection | null>;
  /** The workspace's connections, by site address. */
  list(props: { workspaceId: string }): Promise<JiraAppConnection[]>;
  /** Stores the connection as the site's, in place of any other. */
  save(connection: JiraAppConnection): Promise<void>;
  /** False when the workspace has none for the site. */
  remove(props: { workspaceId: string; site: string }): Promise<boolean>;
}

const drizzleJiraAppConnectionRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleJiraAppConnectionRepository implements JiraAppConnectionRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleJiraAppConnectionRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleJiraAppConnectionRepositoryPropsSchema.parse(props).database;
  }

  async find(props: {
    workspaceId: string;
    site: string;
  }): Promise<JiraAppConnection | null> {
    const [found] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(jiraAppConnectionTable)
        .where(DrizzleJiraAppConnectionRepository.ofSite(props)),
    );
    return found ?? null;
  }

  async list(props: { workspaceId: string }): Promise<JiraAppConnection[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(jiraAppConnectionTable)
        .where(eq(jiraAppConnectionTable.workspaceId, props.workspaceId))
        .orderBy(asc(jiraAppConnectionTable.site)),
    );
  }

  async save(connection: JiraAppConnection): Promise<void> {
    await this.database.inWorkspace(connection.workspaceId, (tx) =>
      tx
        .insert(jiraAppConnectionTable)
        .values(connection)
        .onConflictDoUpdate({
          target: [
            jiraAppConnectionTable.workspaceId,
            jiraAppConnectionTable.site,
          ],
          set: connection,
        }),
    );
  }

  async remove(props: { workspaceId: string; site: string }): Promise<boolean> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(jiraAppConnectionTable)
        .where(DrizzleJiraAppConnectionRepository.ofSite(props))
        .returning({ site: jiraAppConnectionTable.site }),
    );
    return rows.length > 0;
  }

  private static ofSite(props: { workspaceId: string; site: string }) {
    return and(
      eq(jiraAppConnectionTable.workspaceId, props.workspaceId),
      eq(jiraAppConnectionTable.site, props.site),
    );
  }
}
