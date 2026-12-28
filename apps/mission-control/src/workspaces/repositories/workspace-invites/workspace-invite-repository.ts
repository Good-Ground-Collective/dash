import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';

import type { Database } from '#src/platform/services/database/database.ts';
import type { InviteState } from '#src/workspaces/contracts/workspace-invite.ts';
import { workspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import type { WorkspaceRole } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import {
  WorkspacePermissionDeniedError,
  WorkspaceStoreWriteError,
} from '#src/workspaces/errors.ts';
import type { Transaction } from '#src/workspaces/repositories/workspace-administration/workspace-roster-lock.ts';
import { workspaceInviteTable } from '#src/workspaces/repositories/workspace-invites/workspace-invites-table.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleWorkspaceInviteRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

const stateColumns = {
  id: workspaceInviteTable.id,
  workspaceId: workspaceInviteTable.workspaceId,
  role: workspaceInviteTable.role,
  expiresAt: workspaceInviteTable.expiresAt,
  usedAt: workspaceInviteTable.usedAt,
  revokedAt: workspaceInviteTable.revokedAt,
};

export interface NewWorkspaceInvite {
  workspaceId: string;
  role: WorkspaceRole;
  tokenHash: string;
  createdBy: string;
  expiresAt: Date;
}

/** An invite that can still be redeemed. */
export type OpenWorkspaceInvite = Pick<
  InviteState,
  'id' | 'role' | 'expiresAt'
>;

export interface WorkspaceInviteRepository {
  /** Stores the invite while its creator may still invite to the workspace, and otherwise throws `WorkspacePermissionDeniedError`, so one asked for as they are removed or demoted never stays open. */
  create(invite: NewWorkspaceInvite): Promise<OpenWorkspaceInvite>;
  /** The invite behind a token, whatever its state, with its workspace's name, or `null`. */
  findByTokenHash(props: {
    tokenHash: string;
  }): Promise<(InviteState & { workspaceName: string }) | null>;
  /** The workspace's invite with that id, whatever its state, or `null`. */
  findInWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<InviteState | null>;
  /** The workspace's invites that are unused, unrevoked and unexpired, oldest first. */
  listOpen(props: { workspaceId: string }): Promise<OpenWorkspaceInvite[]>;
  /** Revokes the workspace's invite unless it was used or already revoked. `false` when it revoked nothing. */
  revoke(props: { id: string; workspaceId: string }): Promise<boolean>;
  /** Spends an open invite and makes the person a member with its role, both or neither. A member already keeps their role. `null`, writing nothing, when no open invite has that hash. */
  redeem(props: {
    tokenHash: string;
    userId: string;
  }): Promise<{ workspaceId: string } | null>;
}

export class DrizzleWorkspaceInviteRepository implements WorkspaceInviteRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleWorkspaceInviteRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleWorkspaceInviteRepositoryPropsSchema.parse(props).database;
  }

  async create(invite: NewWorkspaceInvite): Promise<OpenWorkspaceInvite> {
    return this.database.system.transaction(async (transaction) => {
      await this.holdWorkspace(transaction, invite.workspaceId);
      const [creator] = await transaction
        .select({ role: workspaceMemberTable.role })
        .from(workspaceMemberTable)
        .where(
          and(
            eq(workspaceMemberTable.workspaceId, invite.workspaceId),
            eq(workspaceMemberTable.userId, invite.createdBy),
          ),
        )
        .for('share');
      if (
        creator === undefined ||
        !workspaceRolePermissions
          .permissionsOf(creator.role)
          .includes('invites:manage')
      ) {
        throw new WorkspacePermissionDeniedError();
      }

      const [row] = await transaction
        .insert(workspaceInviteTable)
        .values(invite)
        .returning({
          id: workspaceInviteTable.id,
          role: workspaceInviteTable.role,
          expiresAt: workspaceInviteTable.expiresAt,
        });
      if (row === undefined) {
        throw new WorkspaceStoreWriteError();
      }
      return row;
    });
  }

  async findByTokenHash(props: {
    tokenHash: string;
  }): Promise<(InviteState & { workspaceName: string }) | null> {
    const [row] = await this.database.system
      .select({ ...stateColumns, workspaceName: workspaceTable.name })
      .from(workspaceInviteTable)
      .innerJoin(
        workspaceTable,
        eq(workspaceTable.id, workspaceInviteTable.workspaceId),
      )
      .where(eq(workspaceInviteTable.tokenHash, props.tokenHash));
    return row ?? null;
  }

  async findInWorkspace(props: {
    id: string;
    workspaceId: string;
  }): Promise<InviteState | null> {
    const [row] = await this.database.system
      .select(stateColumns)
      .from(workspaceInviteTable)
      .where(this.inWorkspace(props));
    return row ?? null;
  }

  async listOpen(props: {
    workspaceId: string;
  }): Promise<OpenWorkspaceInvite[]> {
    return this.database.system
      .select({
        id: workspaceInviteTable.id,
        role: workspaceInviteTable.role,
        expiresAt: workspaceInviteTable.expiresAt,
      })
      .from(workspaceInviteTable)
      .where(
        and(
          eq(workspaceInviteTable.workspaceId, props.workspaceId),
          this.openAt(new Date()),
        ),
      )
      .orderBy(
        asc(workspaceInviteTable.createdAt),
        asc(workspaceInviteTable.id),
      );
  }

  async revoke(props: { id: string; workspaceId: string }): Promise<boolean> {
    const revoked = await this.database.system
      .update(workspaceInviteTable)
      .set({ revokedAt: new Date() })
      .where(
        and(
          this.inWorkspace(props),
          isNull(workspaceInviteTable.usedAt),
          isNull(workspaceInviteTable.revokedAt),
        ),
      )
      .returning({ id: workspaceInviteTable.id });
    return revoked.length > 0;
  }

  async redeem(props: {
    tokenHash: string;
    userId: string;
  }): Promise<{ workspaceId: string } | null> {
    return this.database.system.transaction(async (transaction) => {
      const [invited] = await transaction
        .select({ workspaceId: workspaceInviteTable.workspaceId })
        .from(workspaceInviteTable)
        .where(eq(workspaceInviteTable.tokenHash, props.tokenHash));
      if (invited === undefined) {
        return null;
      }
      await this.holdWorkspace(transaction, invited.workspaceId);

      const now = new Date();
      const [spent] = await transaction
        .update(workspaceInviteTable)
        .set({ usedAt: now, usedBy: props.userId })
        .where(
          and(
            eq(workspaceInviteTable.tokenHash, props.tokenHash),
            this.openAt(now),
          ),
        )
        .returning({
          workspaceId: workspaceInviteTable.workspaceId,
          role: workspaceInviteTable.role,
        });
      if (spent === undefined) {
        return null;
      }

      await transaction
        .insert(workspaceMemberTable)
        .values({ ...spent, userId: props.userId })
        .onConflictDoNothing();
      return { workspaceId: spent.workspaceId };
    });
  }

  /**
   * Keeps the workspace from being deleted until the transaction ends. Taken before any member or
   * invite row, the order a deletion takes them in, so the two wait for each other and neither
   * deadlocks.
   */
  private async holdWorkspace(
    transaction: Transaction,
    workspaceId: string,
  ): Promise<void> {
    await transaction
      .select({ id: workspaceTable.id })
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId))
      .for('key share');
  }

  /** Matches the invites that are unused, unrevoked and unexpired at `time`. */
  private openAt(time: Date) {
    return and(
      isNull(workspaceInviteTable.usedAt),
      isNull(workspaceInviteTable.revokedAt),
      gt(workspaceInviteTable.expiresAt, time),
    );
  }

  private inWorkspace(props: { id: string; workspaceId: string }) {
    return and(
      eq(workspaceInviteTable.id, props.id),
      eq(workspaceInviteTable.workspaceId, props.workspaceId),
    );
  }
}
