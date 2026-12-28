import { and, asc, eq } from 'drizzle-orm';

import type { Database } from '#src/platform/services/database/database.ts';
import { workspaceRoleSchema } from '#src/workspaces/definitions/workspace-roles/workspace-roles.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

export type Transaction = Parameters<
  Parameters<Database['system']['transaction']>[0]
>[0];

/**
 * Holds a workspace's roster to the end of a transaction, so two changes to who is in it, or who
 * owns it, run one after the other and each sees what the one before it left.
 */
export class WorkspaceRosterLock {
  /**
   * Locks the workspace's row, then its owners' rows in user id order, and answers the owners' ids.
   * `update` also holds off every write that would add a row to the workspace, for deleting it.
   */
  static async hold(props: {
    transaction: Transaction;
    workspaceId: string;
    strength: 'update' | 'no key update';
  }): Promise<string[]> {
    const { transaction, workspaceId } = props;
    await transaction
      .select({ id: workspaceTable.id })
      .from(workspaceTable)
      .where(eq(workspaceTable.id, workspaceId))
      .for(props.strength);

    const owners = await transaction
      .select({ userId: workspaceMemberTable.userId })
      .from(workspaceMemberTable)
      .where(
        and(
          eq(workspaceMemberTable.workspaceId, workspaceId),
          eq(workspaceMemberTable.role, workspaceRoleSchema.enum.owner),
        ),
      )
      .orderBy(asc(workspaceMemberTable.userId))
      .for('update');
    return owners.map(({ userId }) => userId);
  }
}
