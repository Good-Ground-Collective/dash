import { afterEach, describe, expect, inject, it } from 'vitest';

import {
  benches,
  DeploymentBeforeMissionWorkspaces,
  people,
  workspaces,
} from '#src/missions/__tests__/support/upgrade/deployment-before-mission-workspaces.ts';
import { MissionStatusFixtures } from '#src/missions/__tests__/support/mission-status-fixtures.ts';
import { DrizzleMissionStatusRepository } from '#src/missions/repositories/mission-statuses/mission-status-repository.ts';
import { DrizzleMissionStopRepository } from '#src/missions/repositories/mission-stops/mission-stop-repository.ts';

let deployment: DeploymentBeforeMissionWorkspaces;
afterEach(async () => {
  await deployment.database.close();
});

class Upgrading {
  static async deployment(
    name: string,
  ): Promise<DeploymentBeforeMissionWorkspaces> {
    deployment = await DeploymentBeforeMissionWorkspaces.create(name);
    await deployment.storePeople();
    await deployment.storeWorkspaces();
    return deployment;
  }
}

/** Snapshots two or more people kept for the same scopes, one scope for each way of ranking them. */
class StoredSnapshots {
  static async store(): Promise<void> {
    const forge = { reportedBy: benches.forge };
    const ada = { ...forge, ownerUserId: people.ada };
    const grace = { ...forge, ownerUserId: people.grace };
    await deployment.status({
      ...ada,
      id: 1,
      scopeId: '1',
      complete: true,
      emitted: 9,
    });
    await deployment.status({ ...grace, id: 2, scopeId: '1', emitted: 2 });
    await deployment.status({ ...ada, id: 3, scopeId: '2', emitted: 3 });
    await deployment.status({ ...grace, id: 4, scopeId: '2', emitted: 4 });
    await deployment.status({
      ...ada,
      id: 5,
      scopeId: '3',
      emitted: 5,
      received: 6,
    });
    await deployment.status({
      ...grace,
      id: 6,
      scopeId: '3',
      emitted: 5,
      received: 7,
    });
    for (const [suffix, ownerUserId] of [
      [8, people.ada],
      [9, people.grace],
    ] as const) {
      await deployment.status({
        ...forge,
        id: suffix,
        ownerUserId,
        scopeId: '4',
        emitted: 8,
      });
    }
    await deployment.status({
      id: 7,
      reportedBy: benches.anvil,
      ownerUserId: people.linus,
      scopeId: '1',
      emitted: 1,
    });
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading stored mission statuses into workspaces',
  () => {
    it('keeps, per workspace and scope, the unfinished snapshot emitted and received last', async () => {
      await Upgrading.deployment('dash_test_mission_status_workspaces');
      await StoredSnapshots.store();

      await deployment.upgrade();

      await expect(
        deployment.rows(
          `select id, workspace_id as "workspaceId" from mission_status order by id`,
        ),
      ).resolves.toEqual([
        {
          id: DeploymentBeforeMissionWorkspaces.id(2),
          workspaceId: workspaces.newer,
        },
        {
          id: DeploymentBeforeMissionWorkspaces.id(4),
          workspaceId: workspaces.newer,
        },
        {
          id: DeploymentBeforeMissionWorkspaces.id(6),
          workspaceId: workspaces.newer,
        },
        {
          id: DeploymentBeforeMissionWorkspaces.id(7),
          workspaceId: workspaces.older,
        },
        {
          id: DeploymentBeforeMissionWorkspaces.id(8),
          workspaceId: workspaces.newer,
        },
      ]);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a mission running across the upgrade',
  () => {
    it('has its next report stored and its pending stop handed over', async () => {
      await Upgrading.deployment('dash_test_mission_running_upgrade');
      await deployment.status({
        id: 1,
        reportedBy: benches.forge,
        ownerUserId: people.ada,
        scopeId: '662',
        emitted: 1,
      });
      await deployment.pendingStop({
        id: 2,
        reportedBy: benches.forge,
        requestedByUserId: people.ada,
        requestedAt: DeploymentBeforeMissionWorkspaces.at(2),
      });

      await deployment.upgrade();

      const statuses = new DrizzleMissionStatusRepository({
        database: deployment.database,
      });
      await expect(
        statuses.upsert({
          workspaceId: workspaces.newer,
          principalId: benches.forge,
          message: MissionStatusFixtures.message({
            emittedAt: DeploymentBeforeMissionWorkspaces.at(3),
          }),
        }),
      ).resolves.toMatchObject({ kind: 'stored' });
      await expect(
        deployment.rows(`select id from mission_status`),
      ).resolves.toEqual([{ id: DeploymentBeforeMissionWorkspaces.id(1) }]);

      const stops = new DrizzleMissionStopRepository({
        database: deployment.database,
        now: () => new Date(DeploymentBeforeMissionWorkspaces.at(3)),
      });
      await expect(
        stops.claimPending({
          workspaceId: workspaces.newer,
          principalId: benches.forge,
        }),
      ).resolves.toMatchObject([
        { id: DeploymentBeforeMissionWorkspaces.id(2) },
      ]);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading a deployment with nothing stored',
  () => {
    it('makes no workspace for an empty database', async () => {
      deployment = await DeploymentBeforeMissionWorkspaces.create(
        'dash_test_mission_empty_upgrade',
      );

      await deployment.upgrade();

      await expect(
        deployment.rows(`select id from workspace`),
      ).resolves.toEqual([]);
    });
  },
);
