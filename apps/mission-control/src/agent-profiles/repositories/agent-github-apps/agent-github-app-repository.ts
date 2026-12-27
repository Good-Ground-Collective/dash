import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';

import { agentGithubAppTable } from '#src/agent-profiles/repositories/agent-github-apps/agent-github-apps-table.ts';
import type {
  Database,
  Transaction,
} from '#src/platform/services/database/database.ts';

const drizzleAgentGithubAppRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export type AgentGithubApp = typeof agentGithubAppTable.$inferSelect;

export type NewAgentGithubApp = Pick<
  AgentGithubApp,
  | 'agentProfileId'
  | 'appId'
  | 'slug'
  | 'installationId'
  | 'sealedPrivateKey'
  | 'botLogin'
  | 'checkedAt'
>;

export interface AgentGithubAppRepository {
  /** Replaces the profile's App, which starts unbroken. */
  save(app: NewAgentGithubApp): Promise<void>;
  find(props: { agentProfileId: string }): Promise<AgentGithubApp | null>;
  listFor(props: {
    agentProfileIds: readonly string[];
  }): Promise<AgentGithubApp[]>;
  /**
   * Does nothing when the App was saved again since `updatedAt`, so a failure of an old key never marks its replacement.
   * Marking a broken App again keeps when it first broke and takes the latest reason.
   */
  markBroken(props: {
    agentProfileId: string;
    updatedAt: Date;
    reason: string;
  }): Promise<void>;
  /** False when the profile had no App. `withdraw` runs after removing one, in the same transaction. */
  remove(
    props: { agentProfileId: string },
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean>;
}

export class DrizzleAgentGithubAppRepository implements AgentGithubAppRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleAgentGithubAppRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleAgentGithubAppRepositoryPropsSchema.parse(props).database;
  }

  async save(app: NewAgentGithubApp): Promise<void> {
    const saved = {
      ...app,
      brokenAt: null,
      brokenReason: null,
      updatedAt: new Date(),
    };
    await this.database.orm
      .insert(agentGithubAppTable)
      .values(saved)
      .onConflictDoUpdate({
        target: agentGithubAppTable.agentProfileId,
        set: saved,
      });
  }

  async find(props: {
    agentProfileId: string;
  }): Promise<AgentGithubApp | null> {
    const [row] = await this.database.orm
      .select()
      .from(agentGithubAppTable)
      .where(eq(agentGithubAppTable.agentProfileId, props.agentProfileId));
    return row ?? null;
  }

  async listFor(props: {
    agentProfileIds: readonly string[];
  }): Promise<AgentGithubApp[]> {
    return this.database.orm
      .select()
      .from(agentGithubAppTable)
      .where(
        inArray(agentGithubAppTable.agentProfileId, [...props.agentProfileIds]),
      );
  }

  async markBroken(props: {
    agentProfileId: string;
    updatedAt: Date;
    reason: string;
  }): Promise<void> {
    await this.database.orm
      .update(agentGithubAppTable)
      .set({
        brokenAt: sql`coalesce(${agentGithubAppTable.brokenAt}, now())`,
        brokenReason: props.reason,
      })
      .where(
        and(
          eq(agentGithubAppTable.agentProfileId, props.agentProfileId),
          eq(agentGithubAppTable.updatedAt, props.updatedAt),
        ),
      );
  }

  async remove(
    props: { agentProfileId: string },
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean> {
    return this.database.orm.transaction(async (transaction) => {
      const removed = await transaction
        .delete(agentGithubAppTable)
        .where(eq(agentGithubAppTable.agentProfileId, props.agentProfileId))
        .returning({ agentProfileId: agentGithubAppTable.agentProfileId });
      if (removed.length === 0) {
        return false;
      }
      await withdraw?.(transaction);
      return true;
    });
  }
}
