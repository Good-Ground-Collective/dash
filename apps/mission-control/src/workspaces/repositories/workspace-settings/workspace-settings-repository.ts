import { and, asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import type { Database } from '#src/platform/services/database/database.ts';
import type { WorkspaceSettingOverrides } from '#src/workspaces/contracts/workspace-settings.ts';
import { workspaceSettingTable } from '#src/workspaces/repositories/workspace-settings/workspace-settings-table.ts';
import { workspaceMemberTable } from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const drizzleWorkspaceSettingsRepositoryPropsSchema = z.object({
  database: z.custom<Database>(),
});

export interface WorkspaceSettingsRepository {
  /** What the workspace saved, or `null` when it never saved anything. */
  get(props: {
    workspaceId: string;
  }): Promise<WorkspaceSettingOverrides | null>;
  /** Stores the workspace's overrides, replacing every one saved before. */
  put(props: {
    workspaceId: string;
    overrides: WorkspaceSettingOverrides;
  }): Promise<void>;
  /** The time zone of the owner who has been in the workspace longest, or `null` with no owner. */
  oldestOwnerTimeZone(props: { workspaceId: string }): Promise<string | null>;
}

export class DrizzleWorkspaceSettingsRepository implements WorkspaceSettingsRepository {
  private readonly database: Database;

  constructor(
    props: z.input<typeof drizzleWorkspaceSettingsRepositoryPropsSchema>,
  ) {
    this.database =
      drizzleWorkspaceSettingsRepositoryPropsSchema.parse(props).database;
  }

  async get(props: {
    workspaceId: string;
  }): Promise<WorkspaceSettingOverrides | null> {
    const [row] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({
          briefingMonthlyBudgetMicroUsd:
            workspaceSettingTable.briefingMonthlyBudgetMicroUsd,
          summaryMonthlyBudgetMicroUsd:
            workspaceSettingTable.summaryMonthlyBudgetMicroUsd,
          mentionMonthlyBudgetMicroUsd:
            workspaceSettingTable.mentionMonthlyBudgetMicroUsd,
          reviewPickMonthlyBudgetMicroUsd:
            workspaceSettingTable.reviewPickMonthlyBudgetMicroUsd,
          briefingModel: workspaceSettingTable.briefingModel,
          briefingHours: workspaceSettingTable.briefingHours,
          timeZone: workspaceSettingTable.timeZone,
        })
        .from(workspaceSettingTable)
        .where(eq(workspaceSettingTable.workspaceId, props.workspaceId)),
    );
    return row ?? null;
  }

  async put(props: {
    workspaceId: string;
    overrides: WorkspaceSettingOverrides;
  }): Promise<void> {
    const { workspaceId, overrides } = props;
    await this.database.inWorkspace(workspaceId, (tx) =>
      tx
        .insert(workspaceSettingTable)
        .values({ workspaceId, ...overrides })
        .onConflictDoUpdate({
          target: workspaceSettingTable.workspaceId,
          set: { ...overrides, updatedAt: sql`now()` },
        }),
    );
  }

  async oldestOwnerTimeZone(props: {
    workspaceId: string;
  }): Promise<string | null> {
    const [owner] = await this.database.inWorkspace(props.workspaceId, (tx) =>
      tx
        .select({ timeZone: userTable.timeZone })
        .from(workspaceMemberTable)
        .innerJoin(userTable, eq(userTable.id, workspaceMemberTable.userId))
        .where(
          and(
            eq(workspaceMemberTable.workspaceId, props.workspaceId),
            eq(workspaceMemberTable.role, 'owner'),
          ),
        )
        .orderBy(
          asc(workspaceMemberTable.createdAt),
          asc(workspaceMemberTable.userId),
        )
        .limit(1),
    );
    return owner?.timeZone ?? null;
  }
}
