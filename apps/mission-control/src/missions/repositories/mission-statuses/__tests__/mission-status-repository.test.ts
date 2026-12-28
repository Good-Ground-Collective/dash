import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, expect, inject, it } from 'vitest';

import { serviceProfileTable } from '#src/auth/repositories/service-principals/service-principals-table.ts';
import { LatestForCases } from '#src/missions/__tests__/support/cases/latest-for-cases.ts';
import type { MissionStatusRepositorySubject } from '#src/missions/__tests__/support/cases/mission-status-case-suite.ts';
import { UpsertCases } from '#src/missions/__tests__/support/cases/upsert-cases.ts';
import { InMemoryMissionStatuses } from '#src/missions/__tests__/support/in-memory-mission-statuses.ts';
import {
  missionIds,
  MissionStatusFixtures,
} from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { MissionStatusesDatabase } from '#src/missions/__tests__/support/mission-statuses-database.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

const databaseUrl = inject('databaseUrl');
let store: MissionStatusesDatabase | undefined;
let memory = new InMemoryMissionStatuses();

beforeAll(async () => {
  if (databaseUrl !== null) {
    store = await MissionStatusesDatabase.open({
      serverUrl: databaseUrl,
      name: 'dash_test_mission_status_repository',
    });
  }
});

afterAll(async () => {
  await store?.close();
});

const postgres: MissionStatusRepositorySubject = {
  label: 'postgres',
  skip: databaseUrl === null,
  repository: () => MissionStatusesDatabase.required(store).statuses,
  reset: () => MissionStatusesDatabase.required(store).reset(),
};

const inMemory: MissionStatusRepositorySubject = {
  label: 'in-memory',
  skip: false,
  repository: () => memory,
  reset: async () => {
    memory = new InMemoryMissionStatuses();
  },
};

for (const subject of [postgres, inMemory]) {
  UpsertCases.define(subject);
  LatestForCases.define(subject);
}

it.skipIf(databaseUrl === null)(
  'postgres: deletes the kept report with the service account that reported it',
  async () => {
    const opened = MissionStatusesDatabase.required(store);
    await opened.reset();
    await opened.statuses.upsert({
      workspaceId: foundingWorkspaceId,
      principalId: missionIds.deskBench,
      message: MissionStatusFixtures.message(),
    });

    await opened.database.system
      .delete(serviceProfileTable)
      .where(eq(serviceProfileTable.principalId, missionIds.deskBench));

    expect(
      await opened.statuses.find({
        workspaceId: foundingWorkspaceId,
        repository: 'example/widgets',
        scopeKind: 'epic',
        scopeId: '662',
      }),
    ).toBeNull();
  },
);
