import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import {
  MissionStopCases,
  type MissionStopRepositorySubject,
} from '#src/missions/__tests__/support/cases/mission-stop-cases.ts';
import { MissionStopExpiryCases } from '#src/missions/__tests__/support/cases/mission-stop-expiry-cases.ts';
import { InMemoryMissionStops } from '#src/missions/__tests__/support/in-memory-mission-stops.ts';
import { MissionStopFixtures } from '#src/missions/__tests__/support/mission-stop-fixtures.ts';
import { missionIds } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { TestClock } from '#src/missions/__tests__/support/test-clock.ts';
import { MissionStatusesDatabase } from '#src/missions/__tests__/support/mission-statuses-database.ts';
import { missionStopTable } from '#src/missions/repositories/mission-stops/mission-stops-table.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: MissionStatusesDatabase | undefined;
const memoryClock = new TestClock();
let memory = new InMemoryMissionStops({ now: () => memoryClock.now() });

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MissionStatusesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mission_stop_repository',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

const postgres: MissionStopRepositorySubject = {
  label: 'postgres',
  skip: databaseUrl === null,
  repository: () => MissionStatusesDatabase.required(store).stops,
  clock: () => MissionStatusesDatabase.required(store).clock,
  reset: () => MissionStatusesDatabase.required(store).reset(),
};

const inMemory: MissionStopRepositorySubject = {
  label: 'in-memory',
  skip: false,
  repository: () => memory,
  clock: () => memoryClock,
  reset: async () => {
    memory = new InMemoryMissionStops({ now: () => memoryClock.now() });
  },
};

for (const subject of [postgres, inMemory]) {
  MissionStopCases.define(subject);
  MissionStopExpiryCases.define(subject);
}

it.skipIf(databaseUrl === null)(
  'postgres: deletes a stop with the service account it is addressed to, and keeps who asked for one',
  async () => {
    const opened = MissionStatusesDatabase.required(store);
    await opened.reset();
    await opened.stops.request({
      workspaceId: foundingWorkspaceId,
      stop: MissionStopFixtures.stop(),
    });
    await opened.stops.request({
      workspaceId: foundingWorkspaceId,
      stop: MissionStopFixtures.stop({
        reportedBy: missionIds.spareBench,
        requestedByUserId: missionIds.grace,
      }),
    });

    await opened.database.system
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, missionIds.deskBench));
    await opened.database.system
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.ownerUserId, missionIds.grace));
    await expect(
      opened.database.system
        .delete(userTable)
        .where(eq(userTable.id, missionIds.grace)),
    ).rejects.toMatchObject({
      cause: { constraint: 'mission_stop_requested_by_user_id_user_id_fk' },
    });

    await expect(
      opened.database.system
        .select({ reportedBy: missionStopTable.reportedBy })
        .from(missionStopTable),
    ).resolves.toEqual([{ reportedBy: missionIds.spareBench }]);
  },
);
