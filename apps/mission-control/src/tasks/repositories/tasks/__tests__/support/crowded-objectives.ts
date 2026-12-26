import {
  type DeploymentBeforeMissionWorkspaces,
  people,
  workspaces,
} from '#src/missions/__tests__/support/upgrade/deployment-before-mission-workspaces.ts';

/** Two or three open missions on one objective of one workspace, one objective for each way of ranking them. */
export class CrowdedObjectives {
  static async store(
    deployment: DeploymentBeforeMissionWorkspaces,
  ): Promise<void> {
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
    await CrowdedObjectives.storeHeldAndNewest(deployment);
    await CrowdedObjectives.storeTies(deployment);
  }

  private static async storeHeldAndNewest(
    deployment: DeploymentBeforeMissionWorkspaces,
  ): Promise<void> {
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

  private static async storeTies(
    deployment: DeploymentBeforeMissionWorkspaces,
  ): Promise<void> {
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
