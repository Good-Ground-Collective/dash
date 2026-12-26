import { afterEach, describe, expect, inject, it } from 'vitest';

import {
  benches,
  DeploymentBeforeMissionWorkspaces,
  people,
  workspaces,
} from '#src/missions/__tests__/support/upgrade/deployment-before-mission-workspaces.ts';
import { DrizzleTaskClaimRepository } from '#src/tasks/repositories/tasks/task-claim-repository.ts';

let deployment: DeploymentBeforeMissionWorkspaces;
afterEach(async () => {
  await deployment.database.close();
});

const claimId = DeploymentBeforeMissionWorkspaces.id(900);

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

/** Two or three open missions on one objective of one workspace, one objective for each way of ranking them. */
class CrowdedObjectives {
  static async store(): Promise<void> {
    const here = { workspaceId: workspaces.newer };
    const ada = { ...here, ownerUserId: people.ada };
    const grace = { ...here, ownerUserId: people.grace };
    await deployment.mission({
      ...ada,
      id: 1,
      objectiveId: 'stopping',
      state: 'running',
      queued: 9,
      stopRequested: true,
    });
    await deployment.mission({
      ...grace,
      id: 2,
      objectiveId: 'stopping',
      state: 'queued',
      queued: 1,
    });
    await deployment.mission({
      ...ada,
      id: 3,
      objectiveId: 'cancelling',
      state: 'running',
      queued: 9,
      cancelRequested: true,
    });
    await deployment.mission({
      ...grace,
      id: 4,
      objectiveId: 'cancelling',
      state: 'queued',
      queued: 1,
    });
    await CrowdedObjectives.storeHeldAndNewest();
    await CrowdedObjectives.storeTies();
  }

  private static async storeHeldAndNewest(): Promise<void> {
    const here = { workspaceId: workspaces.newer };
    const ada = { ...here, ownerUserId: people.ada };
    const grace = { ...here, ownerUserId: people.grace };
    await deployment.mission({
      ...ada,
      id: 5,
      objectiveId: 'held',
      state: 'queued',
      queued: 9,
    });
    await deployment.mission({
      ...grace,
      id: 6,
      objectiveId: 'held',
      state: 'waiting_on_you',
      queued: 1,
    });
    await deployment.mission({
      ...ada,
      id: 7,
      objectiveId: 'newest',
      state: 'queued',
      queued: 1,
    });
    await deployment.mission({
      ...grace,
      id: 8,
      objectiveId: 'newest',
      state: 'resumable',
      queued: 2,
    });
  }

  private static async storeTies(): Promise<void> {
    for (const [suffix, ownerUserId] of [
      [9, people.ada],
      [10, people.grace],
    ] as const) {
      await deployment.mission({
        id: suffix,
        workspaceId: workspaces.newer,
        ownerUserId,
        objectiveId: 'tied',
        state: 'queued',
        queued: 1,
      });
    }
    await deployment.mission({
      id: 11,
      workspaceId: workspaces.older,
      ownerUserId: people.linus,
      objectiveId: 'held',
      state: 'queued',
      queued: 0,
    });
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading open missions to one per workspace and objective',
  () => {
    it('keeps the one not ending, then held, then queued last, then lowest id', async () => {
      await Upgrading.deployment('dash_test_mission_task_workspaces');
      await CrowdedObjectives.store();

      await deployment.upgrade();

      await expect(
        deployment.rows(
          `select id from task where state <> 'cancelled' order by id`,
        ),
      ).resolves.toEqual(
        [2, 4, 6, 8, 9, 11].map((kept) => ({
          id: DeploymentBeforeMissionWorkspaces.id(kept),
        })),
      );
      await expect(
        deployment.rows(
          `select count(*)::int as "closed" from task where state = 'cancelled' and ended_at is not null and claim_id is null and lease_expires_at is null and question_id is null`,
        ),
      ).resolves.toEqual([{ closed: 5 }]);
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'a bench holding a mission the upgrade closed',
  () => {
    it('answers lease_lost to the bench that held a mission it closed', async () => {
      await Upgrading.deployment('dash_test_mission_closed_lease');
      const held = {
        workspaceId: workspaces.newer,
        objectiveId: 'epic',
        benchId: benches.forge,
        state: 'running' as const,
      };
      await deployment.mission({
        ...held,
        id: 1,
        ownerUserId: people.ada,
        claimId,
        queued: 1,
      });
      await deployment.mission({
        ...held,
        id: 2,
        ownerUserId: people.grace,
        claimId,
        queued: 2,
      });

      await deployment.upgrade();

      const claims = new DrizzleTaskClaimRepository({
        database: deployment.database,
        claudeTokens: { choose: () => Promise.reject(new Error('unused')) },
      });
      const now = new Date(DeploymentBeforeMissionWorkspaces.at(10));
      await expect(
        claims.renew({
          taskId: DeploymentBeforeMissionWorkspaces.id(1),
          claimId,
          now,
        }),
      ).resolves.toEqual({ kind: 'lease_lost' });
      await expect(
        claims.renew({
          taskId: DeploymentBeforeMissionWorkspaces.id(2),
          claimId,
          now,
        }),
      ).resolves.toMatchObject({ kind: 'held' });
    });
  },
);
