import { and, eq, type SQL } from 'drizzle-orm';
import { z } from 'zod';

import { jiraSiteWebhookTable } from '#src/connections/repositories/jira-site-webhooks/jira-site-webhooks-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

/** A site's webhook as stored. `sealedSecret` opens only with the Jira token secret. */
export interface StoredJiraSiteWebhook {
  hookId: string;
  workspaceId: string;
  site: string;
  sealedSecret: string;
  jiraWebhookId: string | null;
  registeredBy: string | null;
  registeredAt: string | null;
  rotatedAt: string | null;
  lastDeliveryAt: string | null;
  lastDeliveryEvent: string | null;
}

export interface JiraSiteWebhookRepository {
  /** Null for any id no webhook has, including one that is not a uuid. */
  findByHook(props: { hookId: string }): Promise<StoredJiraSiteWebhook | null>;
  findBySite(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraSiteWebhook | null>;
  /**
   * Stores a new webhook, or replaces the secret of the one with this id. Null when the
   * workspace's webhook for the site has another id, as when two first saves race.
   */
  save(props: {
    hookId: string;
    workspaceId: string;
    site: string;
    sealedSecret: string;
  }): Promise<StoredJiraSiteWebhook | null>;
  markDelivered(props: {
    hookId: string;
    at: Date;
    event: string;
  }): Promise<void>;
  /** Records the webhook Jira holds for this one, and the connection that registered it. */
  setRegistration(props: {
    workspaceId: string;
    hookId: string;
    jiraWebhookId: string;
    registeredBy: string;
    at: Date;
  }): Promise<void>;
}

const drizzleJiraSiteWebhookRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleJiraSiteWebhookRepository implements JiraSiteWebhookRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleJiraSiteWebhookRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleJiraSiteWebhookRepositoryPropsSchema.parse(props).database;
  }

  async findByHook(props: {
    hookId: string;
  }): Promise<StoredJiraSiteWebhook | null> {
    if (!z.guid().safeParse(props.hookId).success) {
      return null;
    }
    return this.findWhere(
      this.database.system,
      eq(jiraSiteWebhookTable.id, props.hookId),
    );
  }

  async findBySite(props: {
    workspaceId: string;
    site: string;
  }): Promise<StoredJiraSiteWebhook | null> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.findWhere(
        tx,
        and(
          eq(jiraSiteWebhookTable.workspaceId, props.workspaceId),
          eq(jiraSiteWebhookTable.site, props.site),
        ),
      ),
    );
  }

  async save(props: {
    hookId: string;
    workspaceId: string;
    site: string;
    sealedSecret: string;
  }): Promise<StoredJiraSiteWebhook | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(jiraSiteWebhookTable)
        .values({
          id: props.hookId,
          workspaceId: props.workspaceId,
          site: props.site,
          sealedSecret: props.sealedSecret,
        })
        .onConflictDoUpdate({
          target: [jiraSiteWebhookTable.workspaceId, jiraSiteWebhookTable.site],
          set: { sealedSecret: props.sealedSecret, rotatedAt: new Date() },
          setWhere: eq(jiraSiteWebhookTable.id, props.hookId),
        })
        .returning(),
    );
    return row === undefined ? null : JiraSiteWebhookRows.stored(row);
  }

  async markDelivered(props: {
    hookId: string;
    at: Date;
    event: string;
  }): Promise<void> {
    await this.database.system
      .update(jiraSiteWebhookTable)
      .set({ lastDeliveryAt: props.at, lastDeliveryEvent: props.event })
      .where(eq(jiraSiteWebhookTable.id, props.hookId));
  }

  async setRegistration(props: {
    workspaceId: string;
    hookId: string;
    jiraWebhookId: string;
    registeredBy: string;
    at: Date;
  }): Promise<void> {
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(jiraSiteWebhookTable)
        .set({
          jiraWebhookId: props.jiraWebhookId,
          registeredBy: props.registeredBy,
          registeredAt: props.at,
        })
        .where(eq(jiraSiteWebhookTable.id, props.hookId)),
    );
  }

  private async findWhere(
    executor: DatabaseExecutor,
    condition: SQL | undefined,
  ): Promise<StoredJiraSiteWebhook | null> {
    const [row] = await executor
      .select()
      .from(jiraSiteWebhookTable)
      .where(condition);
    return row === undefined ? null : JiraSiteWebhookRows.stored(row);
  }
}

class JiraSiteWebhookRows {
  static stored(
    row: typeof jiraSiteWebhookTable.$inferSelect,
  ): StoredJiraSiteWebhook {
    return {
      hookId: row.id,
      workspaceId: row.workspaceId,
      site: row.site,
      sealedSecret: row.sealedSecret,
      jiraWebhookId: row.jiraWebhookId,
      registeredBy: row.registeredBy,
      registeredAt: row.registeredAt?.toISOString() ?? null,
      rotatedAt: row.rotatedAt?.toISOString() ?? null,
      lastDeliveryAt: row.lastDeliveryAt?.toISOString() ?? null,
      lastDeliveryEvent: row.lastDeliveryEvent,
    };
  }
}
