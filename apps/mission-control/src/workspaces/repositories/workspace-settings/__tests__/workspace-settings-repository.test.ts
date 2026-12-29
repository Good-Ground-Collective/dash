import { eq, sql } from 'drizzle-orm';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  inject,
  it,
} from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { MigratedTestDatabase } from '#src/platform/__tests__/support/migrated-test-database.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import type { WorkspaceSettingOverrides } from '#src/workspaces/contracts/workspace-settings.ts';
import { DrizzleWorkspaceSettingsRepository } from '#src/workspaces/repositories/workspace-settings/workspace-settings-repository.ts';
import { workspaceSettingTable } from '#src/workspaces/repositories/workspace-settings/workspace-settings-table.ts';
import {
  workspaceMemberTable,
  workspaceTable,
} from '#src/workspaces/repositories/workspaces/workspaces-table.ts';

const databaseUrl = inject('databaseUrl');
const workspaceId = '30000000-0000-4000-8000-000000000011';
const otherWorkspaceId = '30000000-0000-4000-8000-000000000012';
const adaId = '10000000-0000-4000-8000-000000000011';
const graceId = '10000000-0000-4000-8000-000000000012';
const lindaId = '10000000-0000-4000-8000-000000000013';
const none: WorkspaceSettingOverrides = {
  briefingMonthlyBudgetMicroUsd: null,
  summaryMonthlyBudgetMicroUsd: null,
  mentionMonthlyBudgetMicroUsd: null,
  reviewPickMonthlyBudgetMicroUsd: null,
  briefingModel: null,
  briefingHours: null,
  timeZone: null,
};
const chosen: WorkspaceSettingOverrides = {
  briefingMonthlyBudgetMicroUsd: 5_000_000_000,
  summaryMonthlyBudgetMicroUsd: 0,
  mentionMonthlyBudgetMicroUsd: 2,
  reviewPickMonthlyBudgetMicroUsd: 3,
  briefingModel: 'gpt-other',
  briefingHours: [0, 9, 23],
  timeZone: 'Asia/Tokyo',
};
let database: PostgresDatabase;
let repository: DrizzleWorkspaceSettingsRepository;

class Roster {
  /** Stores a person of `timeZone` and their place in a workspace. */
  static async join(member: {
    userId: string;
    workspaceId: string;
    role: 'owner' | 'member';
    joined: string;
    timeZone: string;
  }): Promise<void> {
    const { userId, timeZone } = member;
    await database.system
      .insert(userTable)
      .values({
        id: userId,
        name: 'A person',
        email: `${userId}@example.com`,
        timeZone,
      })
      .onConflictDoNothing();
    await database.system.insert(workspaceMemberTable).values({
      userId,
      workspaceId: member.workspaceId,
      role: member.role,
      createdAt: new Date(member.joined),
    });
  }
}

beforeAll(async () => {
  if (databaseUrl !== null) {
    database = await MigratedTestDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_workspace_settings',
    });
    repository = new DrizzleWorkspaceSettingsRepository({ database });
  }
});

beforeEach(async () => {
  if (databaseUrl !== null) {
    await database.system.execute(sql`truncate "user", workspace cascade`);
    await database.system.insert(workspaceTable).values([
      { id: workspaceId, name: 'A team' },
      { id: otherWorkspaceId, name: 'Another team' },
    ]);
  }
});

afterAll(async () => {
  await database?.close();
});

describe.skipIf(databaseUrl === null)(
  'DrizzleWorkspaceSettingsRepository',
  () => {
    it('reads nothing for a workspace that never saved', async () => {
      await expect(repository.get({ workspaceId })).resolves.toBeNull();
    });

    it('replaces a workspace’s overrides, apart from another’s', async () => {
      await repository.put({ workspaceId, overrides: chosen });
      await repository.put({
        workspaceId: otherWorkspaceId,
        overrides: chosen,
      });

      await expect(repository.get({ workspaceId })).resolves.toEqual(chosen);
      await repository.put({ workspaceId, overrides: none });

      await expect(repository.get({ workspaceId })).resolves.toEqual(none);
      await expect(
        repository.get({ workspaceId: otherWorkspaceId }),
      ).resolves.toEqual(chosen);
    });

    it('moves updated_at when the overrides are saved again', async () => {
      const before = new Date('2026-01-01T00:00:00Z');
      await database.system
        .insert(workspaceSettingTable)
        .values({ workspaceId, updatedAt: before });

      await repository.put({ workspaceId, overrides: chosen });

      const [row] = await database.system
        .select({ updatedAt: workspaceSettingTable.updatedAt })
        .from(workspaceSettingTable)
        .where(eq(workspaceSettingTable.workspaceId, workspaceId));
      expect(row?.updatedAt.getTime()).toBeGreaterThan(before.getTime());
    });
  },
);

describe.skipIf(databaseUrl === null)(
  'the workspace_setting constraints',
  () => {
    it('deletes the row with its workspace', async () => {
      await repository.put({ workspaceId, overrides: chosen });

      await database.system
        .delete(workspaceTable)
        .where(eq(workspaceTable.id, workspaceId));

      await expect(
        database.system.select().from(workspaceSettingTable),
      ).resolves.toEqual([]);
    });

    it.each([
      ['briefing_budget', { briefingMonthlyBudgetMicroUsd: -1 }],
      ['summary_budget', { summaryMonthlyBudgetMicroUsd: -1 }],
      ['mention_budget', { mentionMonthlyBudgetMicroUsd: -1 }],
      ['review_pick_budget', { reviewPickMonthlyBudgetMicroUsd: -1 }],
      ['briefing_hours', { briefingHours: [] }],
      ['briefing_hours', { briefingHours: [-1, 9] }],
      ['briefing_hours', { briefingHours: [9, 24] }],
    ])('holds the %s check against %j', async (check, change) => {
      await expect(
        repository.put({ workspaceId, overrides: { ...none, ...change } }),
      ).rejects.toMatchObject({
        cause: { constraint: `workspace_setting_${check}_check` },
      });
    });

    it('holds the briefing_hours check against a null hour', async () => {
      const insert = database.system.execute(
        sql`insert into workspace_setting (workspace_id, briefing_hours) values (${workspaceId}, '{9,NULL}')`,
      );

      await expect(insert).rejects.toMatchObject({
        cause: { constraint: 'workspace_setting_briefing_hours_check' },
      });
    });
  },
);

describe.skipIf(databaseUrl === null)('a workspace’s oldest owner', () => {
  it('reads the zone of the owner who joined the workspace first', async () => {
    await Roster.join({
      userId: adaId,
      workspaceId,
      role: 'member',
      joined: '2026-01-01T00:00:00Z',
      timeZone: 'Asia/Tokyo',
    });
    await Roster.join({
      userId: graceId,
      workspaceId,
      role: 'owner',
      joined: '2026-03-01T00:00:00Z',
      timeZone: 'Europe/Paris',
    });
    await Roster.join({
      userId: lindaId,
      workspaceId,
      role: 'owner',
      joined: '2026-02-01T00:00:00Z',
      timeZone: 'Europe/London',
    });

    await expect(repository.oldestOwnerTimeZone({ workspaceId })).resolves.toBe(
      'Europe/London',
    );
  });
});

describe.skipIf(databaseUrl === null)('a tied or missing owner', () => {
  it('breaks a tie between owners by user id', async () => {
    const joined = '2026-01-01T00:00:00Z';
    await Roster.join({
      userId: graceId,
      workspaceId,
      role: 'owner',
      joined,
      timeZone: 'Europe/Paris',
    });
    await Roster.join({
      userId: adaId,
      workspaceId,
      role: 'owner',
      joined,
      timeZone: 'Europe/London',
    });

    await expect(repository.oldestOwnerTimeZone({ workspaceId })).resolves.toBe(
      'Europe/London',
    );
  });

  it('reads no zone for a workspace with no owner of its own', async () => {
    await Roster.join({
      userId: adaId,
      workspaceId,
      role: 'member',
      joined: '2026-01-01T00:00:00Z',
      timeZone: 'Asia/Tokyo',
    });
    await Roster.join({
      userId: graceId,
      workspaceId: otherWorkspaceId,
      role: 'owner',
      joined: '2026-01-01T00:00:00Z',
      timeZone: 'Europe/Paris',
    });

    await expect(
      repository.oldestOwnerTimeZone({ workspaceId }),
    ).resolves.toBeNull();
  });
});
