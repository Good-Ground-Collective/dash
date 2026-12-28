import { and, asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type {
  RenamedWorkspace,
  WorkspaceMember,
} from '#src/workspaces/contracts/workspace-membership.ts';
import type { WorkspacePermission } from '#src/workspaces/definitions/workspace-permissions/workspace-permissions.ts';
import { workspaceRolePermissions } from '#src/workspaces/definitions/workspace-roles/workspace-role-permissions.ts';
import { type WorkspaceRole } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import {
  WorkspaceLastOwnerError,
  WorkspaceMemberNotFoundError,
  WorkspaceNotFoundError,
  WorkspacePermissionDeniedError,
} from '#src/workspaces/errors.ts';
import { DepartingMemberRecords } from '#src/workspaces/repositories/workspace-administration/departing-member-records.ts';
import {
  type Transaction,
  WorkspaceRosterLock,
} from '#src/workspaces/repositories/workspace-administration/workspace-roster-lock.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleWorkspaceAdministrationRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

/**
 * The changes to a workspace and to who is in it. Each change is stored all together or not at
 * all, and decides on the rows it holds locked, so it stands even when another change ran since
 * the caller's permission was checked: it rejects with `WorkspaceNotFoundError` or
 * `WorkspacePermissionDeniedError` when the person making it no longer may.
 */
export interface WorkspaceAdministrationRepository {
  /** Rejects with `WorkspaceNotFoundError` when there is no such workspace. */
  rename(props: {
    workspaceId: string;
    name: string;
    renamedBy: string;
  }): Promise<RenamedWorkspace>;
  /** Deletes the workspace, everything in it and its service accounts, and answers who was in it. */
  delete(props: {
    workspaceId: string;
    deletedBy: string;
  }): Promise<{ memberIds: string[] }>;
  /** Everyone in the workspace, in the order they joined. */
  listMembers(props: { workspaceId: string }): Promise<WorkspaceMember[]>;
  /** Gives the member the role. The role they already have changes nothing. A role that can't manage invites revokes their open ones. Rejects with `WorkspaceMemberNotFoundError`, or with `WorkspaceLastOwnerError` for the only owner. */
  changeRole(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
    changedBy: string;
  }): Promise<WorkspaceMember>;
  /** Ends the person's membership, which `removedBy` may always do to their own, and takes back what the workspace held for them. Rejects with `WorkspaceMemberNotFoundError`, or with `WorkspaceLastOwnerError` for the only owner. */
  removeMember(props: {
    workspaceId: string;
    userId: string;
    removedBy: string;
  }): Promise<void>;
}

export class DrizzleWorkspaceAdministrationRepository implements WorkspaceAdministrationRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleWorkspaceAdministrationRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleWorkspaceAdministrationRepositoryPropsSchema.parse(props).database;
  }

  async rename(props: {
    workspaceId: string;
    name: string;
    renamedBy: string;
  }): Promise<RenamedWorkspace> {
    const { workspaceId } = props;
    return this.database.system.transaction(async (transaction) => {
      await WorkspaceRosterLock.hold({
        transaction,
        workspaceId,
        strength: 'no key update',
      });
      await this.requirePermission({
        transaction,
        workspaceId,
        userId: props.renamedBy,
        permission: 'workspace:rename',
      });

      const [renamed] = await transaction
        .update(workspaceTable)
        .set({ name: props.name })
        .where(eq(workspaceTable.id, workspaceId))
        .returning({ id: workspaceTable.id, name: workspaceTable.name });
      if (renamed === undefined) {
        throw new WorkspaceNotFoundError();
      }
      return renamed;
    });
  }

  async delete(props: {
    workspaceId: string;
    deletedBy: string;
  }): Promise<{ memberIds: string[] }> {
    const { workspaceId } = props;
    return this.database.system.transaction(async (transaction) => {
      await WorkspaceRosterLock.hold({
        transaction,
        workspaceId,
        strength: 'update',
      });
      await this.requirePermission({
        transaction,
        workspaceId,
        userId: props.deletedBy,
        permission: 'workspace:delete',
      });
      const members = await transaction
        .select({ userId: workspaceMemberTable.userId })
        .from(workspaceMemberTable)
        .where(eq(workspaceMemberTable.workspaceId, workspaceId));

      await transaction
        .delete(userTable)
        .where(
          inArray(
            userTable.id,
            transaction
              .select({ id: serviceProfileTable.principalId })
              .from(serviceProfileTable)
              .where(eq(serviceProfileTable.workspaceId, workspaceId)),
          ),
        );
      await transaction
        .delete(workspaceTable)
        .where(eq(workspaceTable.id, workspaceId));
      return { memberIds: members.map(({ userId }) => userId) };
    });
  }

  async listMembers(props: {
    workspaceId: string;
  }): Promise<WorkspaceMember[]> {
    return this.database.system
      .select({
        userId: workspaceMemberTable.userId,
        name: userTable.name,
        role: workspaceMemberTable.role,
      })
      .from(workspaceMemberTable)
      .innerJoin(userTable, eq(userTable.id, workspaceMemberTable.userId))
      .where(eq(workspaceMemberTable.workspaceId, props.workspaceId))
      .orderBy(
        asc(workspaceMemberTable.createdAt),
        asc(workspaceMemberTable.userId),
      );
  }

  async changeRole(props: {
    workspaceId: string;
    userId: string;
    role: WorkspaceRole;
    changedBy: string;
  }): Promise<WorkspaceMember> {
    const { workspaceId, userId, role } = props;
    return this.database.system.transaction(async (transaction) => {
      const ownerIds = await WorkspaceRosterLock.hold({
        transaction,
        workspaceId,
        strength: 'no key update',
      });
      await this.requirePermission({
        transaction,
        workspaceId,
        userId: props.changedBy,
        permission: 'roles:assign',
      });
      const member = await this.lockMember({
        transaction,
        workspaceId,
        userId,
      });
      if (member === null) {
        throw new WorkspaceMemberNotFoundError();
      }
      if (member.role === role) {
        return member;
      }
      this.requireAnotherOwner({ ownerIds, userId });

      await transaction
        .update(workspaceMemberTable)
        .set({ role })
        .where(this.membershipOf({ workspaceId, userId }));
      if (
        !workspaceRolePermissions.permissionsOf(role).includes('invites:manage')
      ) {
        await DepartingMemberRecords.revokeInvites({
          transaction,
          workspaceId,
          userId,
        });
      }
      return { ...member, role };
    });
  }

  async removeMember(props: {
    workspaceId: string;
    userId: string;
    removedBy: string;
  }): Promise<void> {
    const { workspaceId, userId, removedBy } = props;
    await this.database.system.transaction(async (transaction) => {
      const ownerIds = await WorkspaceRosterLock.hold({
        transaction,
        workspaceId,
        strength: 'no key update',
      });
      if (removedBy !== userId) {
        await this.requirePermission({
          transaction,
          workspaceId,
          userId: removedBy,
          permission: 'members:manage',
        });
      }
      if (
        (await this.lockMember({ transaction, workspaceId, userId })) === null
      ) {
        throw new WorkspaceMemberNotFoundError();
      }
      this.requireAnotherOwner({ ownerIds, userId });

      const departing = { transaction, workspaceId, userId };
      await DepartingMemberRecords.revokeInvites(departing);
      await DepartingMemberRecords.release(departing);
      await transaction
        .delete(workspaceMemberTable)
        .where(this.membershipOf({ workspaceId, userId }));
    });
  }

  private async requirePermission(props: {
    transaction: Transaction;
    workspaceId: string;
    userId: string;
    permission: WorkspacePermission;
  }): Promise<void> {
    const member = await this.lockMember(props);
    if (member === null) {
      throw new WorkspaceNotFoundError();
    }
    if (
      !workspaceRolePermissions
        .permissionsOf(member.role)
        .includes(props.permission)
    ) {
      throw new WorkspacePermissionDeniedError();
    }
  }

  private async lockMember(props: {
    transaction: Transaction;
    workspaceId: string;
    userId: string;
  }): Promise<WorkspaceMember | null> {
    const [row] = await props.transaction
      .select({
        userId: workspaceMemberTable.userId,
        name: userTable.name,
        role: workspaceMemberTable.role,
      })
      .from(workspaceMemberTable)
      .innerJoin(userTable, eq(userTable.id, workspaceMemberTable.userId))
      .where(this.membershipOf(props))
      .for('update', { of: workspaceMemberTable });
    return row ?? null;
  }

  private requireAnotherOwner(props: {
    ownerIds: readonly string[];
    userId: string;
  }): void {
    const onlyOwner =
      props.ownerIds.includes(props.userId) && props.ownerIds.length === 1;
    if (onlyOwner) {
      throw new WorkspaceLastOwnerError();
    }
  }

  private membershipOf(props: { workspaceId: string; userId: string }) {
    return and(
      eq(workspaceMemberTable.workspaceId, props.workspaceId),
      eq(workspaceMemberTable.userId, props.userId),
    );
  }
}
