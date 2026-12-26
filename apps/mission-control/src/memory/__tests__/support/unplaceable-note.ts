import {
  benches,
  DeploymentBeforeMissionWorkspaces,
  people,
  workspaces,
} from '#src/missions/__tests__/support/upgrade/deployment-before-mission-workspaces.ts';

/**
 * A deployment before the upgrade holding rows it would change, beside note 3, whose key and
 * question are gone and whose owner, Linus, is in no workspace.
 */
export class UnplaceableNote {
  private static readonly TABLES = [
    'task',
    'mission_status',
    'mission_note',
    'mission_note_mark',
    'workspace',
    'workspace_member',
  ] as const;

  static async deployment(
    name: string,
  ): Promise<DeploymentBeforeMissionWorkspaces> {
    const deployment = await DeploymentBeforeMissionWorkspaces.create(name);
    await deployment.storePeople();
    await deployment.storeWorkspaces();
    await UnplaceableNote.storeOpenMissions(deployment);
    await UnplaceableNote.storeStatuses(deployment);
    await UnplaceableNote.storeNotes(deployment);
    return deployment;
  }

  /** Every row of each table the upgrade changes, as it is stored. */
  static async stored(
    deployment: DeploymentBeforeMissionWorkspaces,
  ): Promise<unknown[][]> {
    return Promise.all(
      UnplaceableNote.TABLES.map((table) =>
        deployment.rows(
          `select * from ${table} as stored order by stored::text`,
        ),
      ),
    );
  }

  private static async storeOpenMissions(
    deployment: DeploymentBeforeMissionWorkspaces,
  ): Promise<void> {
    for (const [id, ownerUserId] of [
      [1, people.ada],
      [2, people.grace],
    ] as const) {
      await deployment.mission({
        id,
        workspaceId: workspaces.newer,
        ownerUserId,
        objectiveId: 'epic',
        state: 'queued',
        queued: id,
      });
    }
  }

  private static async storeStatuses(
    deployment: DeploymentBeforeMissionWorkspaces,
  ): Promise<void> {
    for (const [id, ownerUserId] of [
      [1, people.ada],
      [2, people.grace],
    ] as const) {
      await deployment.status({
        id,
        ownerUserId,
        reportedBy: benches.forge,
        scopeId: '1',
        emitted: id,
      });
    }
  }

  private static async storeNotes(
    deployment: DeploymentBeforeMissionWorkspaces,
  ): Promise<void> {
    const handoff = { scopeId: '1', reportedBy: benches.forge };
    const ada = { ...handoff, ownerUserId: people.ada };
    await deployment.note({ ...ada, id: 1, received: 1 });
    await deployment.note({
      ...handoff,
      id: 2,
      ownerUserId: people.grace,
      received: 2,
    });
    await deployment.note({
      id: 3,
      ownerUserId: people.linus,
      kind: 'decision',
      scopeId: '1',
      received: 3,
    });
    await deployment.mark({
      ownerUserId: people.ada,
      scopeId: '1',
      seen: 5,
      resumed: 6,
    });
  }
}
