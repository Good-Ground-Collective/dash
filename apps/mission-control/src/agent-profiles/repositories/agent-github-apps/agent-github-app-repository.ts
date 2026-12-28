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

/** Names the App of one of a workspace's agent profiles. */
export interface AgentGithubAppKey {
  workspaceId: string;
  agentProfileId: string;
}

export interface AgentGithubAppRepository {
  /** Replaces the profile's App, which starts unbroken. */
  save(app: NewAgentGithubApp & { workspaceId: string }): Promise<void>;
  find(props: AgentGithubAppKey): Promise<AgentGithubApp | null>;
  listFor(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<AgentGithubApp[]>;
  /**
   * Does nothing when the App was saved again since `updatedAt`, so a failure of an old key never marks its replacement.
   * Marking a broken App again keeps when it first broke and takes the latest reason.
   */
  markBroken(
    props: AgentGithubAppKey & { updatedAt: Date; reason: string },
  ): Promise<void>;
  /** False when the profile had no App. `withdraw` runs after removing one, in the same transaction. */
  remove(
    props: AgentGithubAppKey,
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

  async save({
    workspaceId,
    ...app
  }: NewAgentGithubApp & { workspaceId: string }): Promise<void> {
    const saved = {
      ...app,
      brokenAt: null,
      brokenReason: null,
      updatedAt: new Date(),
    };
    await this.database.inWorkspace(workspaceId, (tx) =>
      tx.insert(agentGithubAppTable).values(saved).onConflictDoUpdate({
        target: agentGithubAppTable.agentProfileId,
        set: saved,
      }),
    );
  }

  async find(props: AgentGithubAppKey): Promise<AgentGithubApp | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(agentGithubAppTable)
        .where(eq(agentGithubAppTable.agentProfileId, props.agentProfileId)),
    );
    return row ?? null;
  }

  async listFor(props: {
    workspaceId: string;
    agentProfileIds: readonly string[];
  }): Promise<AgentGithubApp[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(agentGithubAppTable)
        .where(
          inArray(agentGithubAppTable.agentProfileId, [
            ...props.agentProfileIds,
          ]),
        ),
    );
  }

  async markBroken(
    props: AgentGithubAppKey & { updatedAt: Date; reason: string },
  ): Promise<void> {
    await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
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
        ),
    );
  }

  async remove(
    props: AgentGithubAppKey,
    withdraw?: (transaction: Transaction) => Promise<void>,
  ): Promise<boolean> {
    return this.database.inWorkspace(props.workspaceId, async (tx) => {
      const removed = await tx
        .delete(agentGithubAppTable)
        .where(eq(agentGithubAppTable.agentProfileId, props.agentProfileId))
        .returning({ agentProfileId: agentGithubAppTable.agentProfileId });
      if (removed.length === 0) {
        return false;
      }
      await withdraw?.(tx);
      return true;
    });
  }
}
