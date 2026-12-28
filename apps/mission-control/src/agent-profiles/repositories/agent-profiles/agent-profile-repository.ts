import { and, asc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import type {
  AgentProfileChanges,
  NewAgentProfile,
} from '#src/agent-profiles/contracts/agent-profiles.ts';
import {
  AgentProfileNameTakenError,
  AgentProfileStoreWriteError,
} from '#src/agent-profiles/errors.ts';
import { agentProfileTable } from '#src/agent-profiles/repositories/agent-profiles/agent-profiles-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleAgentProfileRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Postgres's unique_violation on the one-name-per-workspace index, as node-postgres reports it under Drizzle's query error. */
const nameTakenSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal('agent_profile_workspace_name_unique'),
  }),
});

export type AgentProfile = typeof agentProfileTable.$inferSelect;

/** Names one of a workspace's profiles. Another workspace's profile is never matched. */
export interface AgentProfileKey {
  workspaceId: string;
  id: string;
}

export interface AgentProfileRepository {
  /** The workspace's profiles, oldest first, with the archived ones only when `includeArchived` is true. */
  list(props: {
    workspaceId: string;
    includeArchived: boolean;
  }): Promise<AgentProfile[]>;
  get(key: AgentProfileKey): Promise<AgentProfile | null>;
  /** The names of those of `ids` that are the workspace's, archived ones included, in one read. */
  listNames(props: {
    workspaceId: string;
    ids: readonly string[];
  }): Promise<Pick<AgentProfile, 'id' | 'name'>[]>;
  /** Stores a profile that `ownerUserId` created. Throws `AgentProfileNameTakenError` when the workspace already has the name, whatever its letter case. */
  create(
    props: NewAgentProfile & { workspaceId: string; ownerUserId: string },
  ): Promise<AgentProfile>;
  /** Replaces what `changes` names, or answers `null` for no such profile. Throws `AgentProfileNameTakenError` as `create` does. */
  update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<AgentProfile | null>;
  /** Archiving an archived profile keeps when it was first archived. Answers `null` for no such profile. */
  setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<AgentProfile | null>;
}

export class DrizzleAgentProfileRepository implements AgentProfileRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleAgentProfileRepositoryPropsSchema>) {
    this.database =
      drizzleAgentProfileRepositoryPropsSchema.parse(props).database;
  }

  async list(props: {
    workspaceId: string;
    includeArchived: boolean;
  }): Promise<AgentProfile[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select()
        .from(agentProfileTable)
        .where(
          and(
            eq(agentProfileTable.workspaceId, props.workspaceId),
            props.includeArchived
              ? undefined
              : isNull(agentProfileTable.archivedAt),
          ),
        )
        .orderBy(asc(agentProfileTable.createdAt), asc(agentProfileTable.id)),
    );
  }

  async get(key: AgentProfileKey): Promise<AgentProfile | null> {
    const [row] = await this.database.inWorkspace(key.workspaceId, (tx) =>
      tx.select().from(agentProfileTable).where(this.matching(key)),
    );
    return row ?? null;
  }

  async listNames(props: {
    workspaceId: string;
    ids: readonly string[];
  }): Promise<Pick<AgentProfile, 'id' | 'name'>[]> {
    return this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ id: agentProfileTable.id, name: agentProfileTable.name })
        .from(agentProfileTable)
        .where(
          and(
            eq(agentProfileTable.workspaceId, props.workspaceId),
            inArray(agentProfileTable.id, [...props.ids]),
          ),
        ),
    );
  }

  async create(
    props: NewAgentProfile & { workspaceId: string; ownerUserId: string },
  ): Promise<AgentProfile> {
    try {
      const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
        tx.insert(agentProfileTable).values(props).returning(),
      );
      if (row === undefined) {
        throw new AgentProfileStoreWriteError();
      }
      return row;
    } catch (cause) {
      if (nameTakenSchema.safeParse(cause).success) {
        throw new AgentProfileNameTakenError({ profileName: props.name });
      }
      throw cause;
    }
  }

  async update(
    props: AgentProfileKey & { changes: AgentProfileChanges },
  ): Promise<AgentProfile | null> {
    const { changes } = props;
    try {
      const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
        tx
          .update(agentProfileTable)
          .set({ ...changes, updatedAt: sql`now()` })
          .where(this.matching(props))
          .returning(),
      );
      return row ?? null;
    } catch (cause) {
      if (nameTakenSchema.safeParse(cause).success) {
        throw new AgentProfileNameTakenError({
          profileName: changes.name ?? '',
        });
      }
      throw cause;
    }
  }

  async setArchived(
    props: AgentProfileKey & { archived: boolean },
  ): Promise<AgentProfile | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .update(agentProfileTable)
        .set({
          archivedAt: props.archived
            ? sql`coalesce(${agentProfileTable.archivedAt}, now())`
            : null,
          updatedAt: sql`now()`,
        })
        .where(this.matching(props))
        .returning(),
    );
    return row ?? null;
  }

  private matching(key: AgentProfileKey) {
    return and(
      eq(agentProfileTable.id, key.id),
      eq(agentProfileTable.workspaceId, key.workspaceId),
    );
  }
}
