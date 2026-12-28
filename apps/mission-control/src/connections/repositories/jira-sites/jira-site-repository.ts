import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionTable } from '#src/connections/repositories/connections/connections-table.ts';
import { connectionJiraCredentialTable } from '#src/connections/repositories/jira-sites/jira-sites-table.ts';
import type {
  Database,
  DatabaseExecutor,
  Transaction,
} from '#src/platform/services/database/database.ts';

const provider = 'jira';

/** Postgres's unique_violation on the index of one site and email per person in a workspace, as node-postgres reports it under Drizzle's query error. */
const duplicateSiteViolationSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal(
      'connection_jira_credential_workspace_person_site_email_idx',
    ),
  }),
});

/** A Jira site as stored. `sealedToken` opens only with the Jira token secret. */
export interface StoredJiraSite {
  connectionId: string;
  connectedBy: string;
  site: string;
  email: string;
  accountName: string;
  sealedToken: string;
  lastFour: string;
  checkedAt: string;
  connectedAt: string;
}

export interface JiraSiteRepository {
  /** Stores the site as a new `guest` connection of the `jira` provider with its credential. Null when the person already holds the site with that email in the workspace, including when two saves race. */
  save(props: {
    connectionId: string;
    connectedBy: string;
    workspaceId: string;
    site: string;
    email: string;
    accountId: string;
    accountName: string;
    sealedToken: string;
    lastFour: string;
  }): Promise<StoredJiraSite | null>;
  /** The workspace's sites, by site address and email, and the oldest first when several people hold the same one. */
  list(props: { workspaceId: string }): Promise<StoredJiraSite[]>;
  find(props: { connectionId: string }): Promise<StoredJiraSite | null>;
  /** Deletes the workspace's connection, and with it the credential and anything read through it. False when the workspace has no such site. */
  remove(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean>;
}

const drizzleJiraSiteRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleJiraSiteRepository implements JiraSiteRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleJiraSiteRepositoryPropsSchema>) {
    this.database = drizzleJiraSiteRepositoryPropsSchema.parse(props).database;
  }

  async save(props: {
    connectionId: string;
    connectedBy: string;
    workspaceId: string;
    site: string;
    email: string;
    accountId: string;
    accountName: string;
    sealedToken: string;
    lastFour: string;
  }): Promise<StoredJiraSite | null> {
    try {
      return await this.database.inWorkspace(props.workspaceId, async (tx) => {
        const inserted = await this.insertUnlessHeld(tx, props);
        return inserted ? this.findOn(tx, props.connectionId) : null;
      });
    } catch (cause) {
      if (duplicateSiteViolationSchema.safeParse(cause).success) {
        return null;
      }
      throw cause;
    }
  }

  async list(props: { workspaceId: string }): Promise<StoredJiraSite[]> {
    const rows = await this.database.inWorkspace(props.workspaceId, (tx) =>
      this.rows(tx)
        .where(
          and(
            eq(connectionTable.provider, provider),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        )
        .orderBy(
          asc(connectionJiraCredentialTable.site),
          asc(connectionJiraCredentialTable.email),
          asc(connectionJiraCredentialTable.createdAt),
          asc(connectionJiraCredentialTable.connectionId),
        ),
    );
    return rows.map((row) => JiraSiteRows.stored(row));
  }

  async find(props: { connectionId: string }): Promise<StoredJiraSite | null> {
    return this.findOn(this.database.system, props.connectionId);
  }

  async remove(props: {
    connectionId: string;
    workspaceId: string;
  }): Promise<boolean> {
    const removed = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(connectionTable)
        .where(
          and(
            eq(connectionTable.id, props.connectionId),
            eq(connectionTable.provider, provider),
            eq(connectionTable.workspaceId, props.workspaceId),
          ),
        )
        .returning({ id: connectionTable.id }),
    );
    return removed.length > 0;
  }

  /** False, writing nothing, when the person already holds the site with that email. */
  private async insertUnlessHeld(
    transaction: Transaction,
    props: {
      connectionId: string;
      connectedBy: string;
      workspaceId: string;
      site: string;
      email: string;
      accountId: string;
      accountName: string;
      sealedToken: string;
      lastFour: string;
    },
  ): Promise<boolean> {
    const [existing] = await transaction
      .select({
        connectionId: connectionJiraCredentialTable.connectionId,
      })
      .from(connectionJiraCredentialTable)
      .where(
        and(
          eq(connectionJiraCredentialTable.workspaceId, props.workspaceId),
          eq(connectionJiraCredentialTable.connectedBy, props.connectedBy),
          eq(connectionJiraCredentialTable.site, props.site),
          eq(connectionJiraCredentialTable.email, props.email),
        ),
      );
    if (existing !== undefined) {
      return false;
    }

    await transaction.insert(connectionTable).values({
      id: props.connectionId,
      workspaceId: props.workspaceId,
      provider,
      kind: 'guest',
      accountExternalId: props.accountId,
      accountLogin: props.accountName,
      accountKind: 'user',
      accountUrl: `https://${props.site}`,
      connectedBy: props.connectedBy,
    });
    await transaction.insert(connectionJiraCredentialTable).values({
      connectionId: props.connectionId,
      workspaceId: props.workspaceId,
      connectedBy: props.connectedBy,
      site: props.site,
      email: props.email,
      sealedToken: props.sealedToken,
      lastFour: props.lastFour,
    });
    return true;
  }

  private async findOn(
    executor: DatabaseExecutor,
    connectionId: string,
  ): Promise<StoredJiraSite | null> {
    const [row] = await this.rows(executor).where(
      and(
        eq(connectionTable.provider, provider),
        eq(connectionTable.id, connectionId),
      ),
    );
    return row === undefined ? null : JiraSiteRows.stored(row);
  }

  private rows(executor: DatabaseExecutor) {
    return executor
      .select({
        connectionId: connectionTable.id,
        connectedBy: connectionJiraCredentialTable.connectedBy,
        accountName: connectionTable.accountLogin,
        connectedAt: connectionTable.createdAt,
        site: connectionJiraCredentialTable.site,
        email: connectionJiraCredentialTable.email,
        sealedToken: connectionJiraCredentialTable.sealedToken,
        lastFour: connectionJiraCredentialTable.lastFour,
        checkedAt: connectionJiraCredentialTable.checkedAt,
      })
      .from(connectionTable)
      .innerJoin(
        connectionJiraCredentialTable,
        eq(connectionJiraCredentialTable.connectionId, connectionTable.id),
      );
  }
}

interface JiraSiteRow {
  connectionId: string;
  connectedBy: string;
  accountName: string;
  connectedAt: Date;
  site: string;
  email: string;
  sealedToken: string;
  lastFour: string;
  checkedAt: Date;
}

class JiraSiteRows {
  static stored(row: JiraSiteRow): StoredJiraSite {
    return {
      connectionId: row.connectionId,
      connectedBy: row.connectedBy,
      site: row.site,
      email: row.email,
      accountName: row.accountName,
      sealedToken: row.sealedToken,
      lastFour: row.lastFour,
      checkedAt: row.checkedAt.toISOString(),
      connectedAt: row.connectedAt.toISOString(),
    };
  }
}
