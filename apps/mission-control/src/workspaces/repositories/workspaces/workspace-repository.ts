import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';

import type {
  PersonWorkspace,
  WorkspaceMembership,
} from '#src/workspaces/contracts/workspace.ts';
import {
  type WorkspaceRole,
  workspaceRoleSchema,
} from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import {
  WorkspaceMemberExistsError,
  WorkspaceStoreWriteError,
} from '#src/workspaces/errors.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';

const drizzleWorkspaceRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/** Postgres's unique_violation on a membership's primary key, as node-postgres reports it under Drizzle's query error. */
const memberExistsSchema = z.object({
  cause: z.object({
    code: z.literal('23505'),
    constraint: z.literal('workspace_member_workspace_id_user_id_pk'),
  }),
});

const membershipColumns = {
  workspaceId: workspaceMemberTable.workspaceId,
  userId: workspaceMemberTable.userId,
  role: workspaceMemberTable.role,
  lastUsedAt: workspaceMemberTable.lastUsedAt,
};

export interface WorkspaceRepository {
  /** The id of every workspace in the deployment, in id order. */
  ids(): Promise<string[]>;
  /** The workspaces the person is in, oldest first. */
  listForPerson(props: { userId: string }): Promise<PersonWorkspace[]>;
  /** The ids of everyone in the workspace, in id order. */
  memberIds(props: { workspaceId: string }): Promise<string[]>;
  /** The person's membership of the workspace, or `null` when they aren't in it. */
  membership(props: {
    userId: string;
    workspaceId: string;
  }): Promise<WorkspaceMembership | null>;
  /** Creates the workspace with `ownerUserId` as its owner: both or neither. */
  create(props: {
    name: string;
    ownerUserId: string;
  }): Promise<PersonWorkspace>;
  /** Throws `WorkspaceMemberExistsError` when the person is already in the workspace, and leaves their role as it was. */
  addMember(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceMembership>;
  /** Records that the person used the workspace now. `false`, recording nothing, when they aren't in it. */
  markUsed(props: { userId: string; workspaceId: string }): Promise<boolean>;
}

export class DrizzleWorkspaceRepository implements WorkspaceRepository {
  private readonly database: Database;

  constructor(props: z.input<typeof drizzleWorkspaceRepositoryPropsSchema>) {
    this.database = drizzleWorkspaceRepositoryPropsSchema.parse(props).database;
  }

  async ids(): Promise<string[]> {
    const rows = await this.database.system
      .select({ id: workspaceTable.id })
      .from(workspaceTable)
      .orderBy(asc(workspaceTable.id));
    return rows.map(({ id }) => id);
  }

  async listForPerson(props: { userId: string }): Promise<PersonWorkspace[]> {
    return this.database.system
      .select({
        id: workspaceTable.id,
        name: workspaceTable.name,
        role: workspaceMemberTable.role,
        lastUsedAt: workspaceMemberTable.lastUsedAt,
      })
      .from(workspaceMemberTable)
      .innerJoin(
        workspaceTable,
        eq(workspaceTable.id, workspaceMemberTable.workspaceId),
      )
      .where(eq(workspaceMemberTable.userId, props.userId))
      .orderBy(asc(workspaceTable.createdAt), asc(workspaceTable.id));
  }

  async membership(props: {
    userId: string;
    workspaceId: string;
  }): Promise<WorkspaceMembership | null> {
    const [row] = await this.database.system
      .select(membershipColumns)
      .from(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, props.workspaceId),
          eq(workspaceMemberTable.userId, props.userId),
        ),
      );
    return row ?? null;
  }

  async memberIds(props: { workspaceId: string }): Promise<string[]> {
    const rows = await this.database.system
      .select({ userId: workspaceMemberTable.userId })
      .from(workspaceMemberTable)
      .where(eq(workspaceMemberTable.workspaceId, props.workspaceId))
      .orderBy(asc(workspaceMemberTable.userId));
    return rows.map(({ userId }) => userId);
  }

  async create(props: {
    name: string;
    ownerUserId: string;
  }): Promise<PersonWorkspace> {
    return this.database.system.transaction(async (transaction) => {
      const [workspace] = await transaction
        .insert(workspaceTable)
        .values({ name: props.name })
        .returning({ id: workspaceTable.id, name: workspaceTable.name });
      if (workspace === undefined) {
        throw new WorkspaceStoreWriteError();
      }

      await transaction.insert(workspaceMemberTable).values({
        workspaceId: workspace.id,
        userId: props.ownerUserId,
        role: workspaceRoleSchema.enum.owner,
      });
      return {
        ...workspace,
        role: workspaceRoleSchema.enum.owner,
        lastUsedAt: null,
      };
    });
  }

  async addMember(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
  }): Promise<WorkspaceMembership> {
    try {
      const [row] = await this.database.system
        .insert(workspaceMemberTable)
        .values(props)
        .returning(membershipColumns);
      if (row === undefined) {
        throw new WorkspaceStoreWriteError();
      }
      return row;
    } catch (cause) {
      if (memberExistsSchema.safeParse(cause).success) {
        throw new WorkspaceMemberExistsError();
      }
      throw cause;
    }
  }

  async markUsed(props: {
    userId: string;
    workspaceId: string;
  }): Promise<boolean> {
    const marked = await this.database.system
      .update(workspaceMemberTable)
      .set({ lastUsedAt: new Date() })
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, props.workspaceId),
          eq(workspaceMemberTable.userId, props.userId),
        ),
      )
      .returning({ userId: workspaceMemberTable.userId });
    return marked.length > 0;
  }
}
