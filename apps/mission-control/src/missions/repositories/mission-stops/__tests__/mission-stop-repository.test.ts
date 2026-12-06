import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';

import { userTable } from '#src/auth/repositories/auth-store/auth-store-table.ts';
import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import {
  MissionStopCases,
  type MissionStopRepositorySubject,
} from '#src/missions/__tests__/support/cases/mission-stop-cases.ts';
import { InMemoryMissionStops } from '#src/missions/__tests__/support/in-memory-mission-stops.ts';
import { MissionStopFixtures } from '#src/missions/__tests__/support/mission-stop-fixtures.ts';
import { missionIds } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionStatusesDatabase } from '#src/missions/__tests__/support/mission-statuses-database.ts';

const databaseUrl = inject('databaseUrl');
let store: MissionStatusesDatabase | undefined;
let memory = new InMemoryMissionStops();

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
  reset: () => MissionStatusesDatabase.required(store).reset(),
};

const inMemory: MissionStopRepositorySubject = {
  label: 'in-memory',
  skip: false,
  repository: () => memory,
  reset: async () => {
    memory = new InMemoryMissionStops();
  },
};

for (const subject of [postgres, inMemory]) {
  MissionStopCases.define(subject);
}

it.skipIf(databaseUrl === null)(
  'postgres: deletes a stop with the service account it is addressed to or the person who asked',
  async () => {
    const opened = MissionStatusesDatabase.required(store);
    await opened.reset();
    await opened.stops.request(MissionStopFixtures.stop());
    await opened.stops.request(
      MissionStopFixtures.stop({
        reportedBy: missionIds.spareBench,
        requestedByUserId: missionIds.grace,
      }),
    );

    await opened.database.orm
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, missionIds.deskBench));
    await opened.database.orm
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, missionIds.graceBench));
    await opened.database.orm
      .delete(userTable)
      .where(eq(userTable.id, missionIds.grace));

    expect(await opened.stops.claimPending(missionIds.deskBench)).toEqual([]);
    expect(await opened.stops.claimPending(missionIds.spareBench)).toEqual([]);
  },
);
