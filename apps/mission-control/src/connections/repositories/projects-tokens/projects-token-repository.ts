import { eq } from 'drizzle-orm';
import { z } from 'zod';

import { connectionProjectsTokenTable } from '#src/connections/repositories/projects-tokens/projects-tokens-table.ts';
import type {
  Database,
  DatabaseExecutor,
} from '#src/platform/services/database/database.ts';

/** A connection's stored token. `sealedToken` opens only with the Projects token secret. */
export interface StoredProjectsToken {
  connectionId: string;
  sealedToken: string;
  lastFour: string;
  scopes: readonly string[];
  updatedAt: string;
}

export interface ProjectsTokenRepository {
  /** Stores the token, replacing the connection's earlier one. */
  save(props: {
    workspaceId: string;
    connectionId: string;
    sealedToken: string;
    lastFour: string;
    scopes: readonly string[];
  }): Promise<void>;
  find(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<StoredProjectsToken | null>;
  /** The same token, for a reader that names only the connection. */
  findByConnection(props: {
    connectionId: string;
  }): Promise<StoredProjectsToken | null>;
  /** False when the connection had no token. */
  remove(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<boolean>;
}

const drizzleProjectsTokenRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export class DrizzleProjectsTokenRepository implements ProjectsTokenRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleProjectsTokenRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleProjectsTokenRepositoryPropsSchema.parse(props).database;
  }

  async save(props: {
    workspaceId: string;
    connectionId: string;
    sealedToken: string;
    lastFour: string;
    scopes: readonly string[];
  }): Promise<void> {
    const columns = {
      sealedToken: props.sealedToken,
      lastFour: props.lastFour,
      scopes: [...props.scopes],
      updatedAt: new Date(),
    };
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .insert(connectionProjectsTokenTable)
        .values({ connectionId: props.connectionId, ...columns })
        .onConflictDoUpdate({
          target: connectionProjectsTokenTable.connectionId,
          set: columns,
        }),
    );
  }

  async find(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<StoredProjectsToken | null> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      this.storedFor(tx, props.connectionId),
    );
  }

  async findByConnection(props: {
    connectionId: string;
  }): Promise<StoredProjectsToken | null> {
    return this.storedFor(this.database.system, props.connectionId);
  }

  async remove(props: {
    workspaceId: string;
    connectionId: string;
  }): Promise<boolean> {
    const removed = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .delete(connectionProjectsTokenTable)
        .where(
          eq(connectionProjectsTokenTable.connectionId, props.connectionId),
        )
        .returning({ connectionId: connectionProjectsTokenTable.connectionId }),
    );
    return removed.length > 0;
  }

  private async storedFor(
    executor: DatabaseExecutor,
    connectionId: string,
  ): Promise<StoredProjectsToken | null> {
    const [row] = await executor
      .select()
      .from(connectionProjectsTokenTable)
      .where(eq(connectionProjectsTokenTable.connectionId, connectionId));
    return row === undefined
      ? null
      : {
          connectionId: row.connectionId,
          sealedToken: row.sealedToken,
          lastFour: row.lastFour,
          scopes: row.scopes,
          updatedAt: row.updatedAt.toISOString(),
        };
  }
}
