import { afterEach, describe, expect, inject, it } from 'vitest';

import {
  benches,
  DeploymentBeforeMissionWorkspaces,
  people,
  workspaces,
} from '#src/missions/__tests__/support/upgrade/deployment-before-mission-workspaces.ts';
import type { PostgresDatabase } from '#src/platform/services/database/database.ts';
import { CrowdedObjectives } from '#src/tasks/repositories/tasks/__tests__/support/crowded-objectives.ts';
import {
  ada,
  anvil,
  DeploymentBeforeTaskWorkspaces,
  forge,
  grace,
  linus,
  newer,
  older,
} from '#src/tasks/repositories/tasks/__tests__/support/deployment-before-task-workspaces.ts';
import { DrizzleTaskClaimRepository } from '#src/tasks/repositories/tasks/task-claim-repository.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let deployment: DeploymentBeforeTaskWorkspaces;
let missions: DeploymentBeforeMissionWorkspaces;
/** The database of the running case, whichever upgrade it starts before. */
let opened: PostgresDatabase;
afterEach(async () => {
  await opened.close();
});

const threadWorkspaces = `select workspace_id as "workspaceId" from research_thread order by id`;
const taskWorkspaces = `select workspace_id as "workspaceId" from task order by id`;

/** Threads placed by each rule of the upgrade, and tasks under them. */
class StoredWork {
  static async deployment(name: string): Promise<void> {
    deployment = await DeploymentBeforeTaskWorkspaces.create(name);
    opened = deployment.database;
  }

  static async everyKind(): Promise<void> {
    await deployment.storePeople();
    await deployment.threads([
      { id: 1, ownerUserId: ada },
      { id: 2, ownerUserId: ada },
      { id: 3, ownerUserId: grace },
      { id: 4, ownerUserId: linus },
      { id: 5, ownerUserId: ada },
      { id: 6, ownerUserId: ada },
    ]);
    await deployment.tasks([
      StoredWork.task({ id: 1, threadId: 1, benchId: forge }),
      StoredWork.task({ id: 2, threadId: 2, benchId: null }),
      StoredWork.task({
        id: 3,
        threadId: 3,
        benchId: null,
        ownerUserId: grace,
      }),
      StoredWork.task({ id: 4, threadId: 5, benchId: anvil, state: 'queued' }),
      StoredWork.task({ id: 5, threadId: 5, benchId: forge, day: 9 }),
      StoredWork.task({ id: 6, threadId: 6, benchId: forge, day: 2 }),
      StoredWork.task({ id: 7, threadId: 6, benchId: anvil, day: 3 }),
    ]);
  }

  static workspaces(...ids: string[]) {
    return ids.map((workspaceId) => ({ workspaceId }));
  }

  private static task(
    changes: Pick<
      Parameters<DeploymentBeforeTaskWorkspaces['tasks']>[0][number],
      'id' | 'threadId' | 'benchId'
    > &
      Partial<Parameters<DeploymentBeforeTaskWorkspaces['tasks']>[0][number]>,
  ) {
    return { ownerUserId: ada, state: 'done' as const, day: 1, ...changes };
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading stored tasks and threads into workspaces',
  () => {
    it('places each thread by its benches, then its starter, and each task with its thread', async () => {
      await StoredWork.deployment('dash_test_task_workspaces');
      await StoredWork.everyKind();

      await deployment.upgrade();

      await expect(deployment.rows(threadWorkspaces)).resolves.toEqual(
        StoredWork.workspaces(
          newer,
          foundingWorkspaceId,
          newer,
          foundingWorkspaceId,
          older,
          older,
        ),
      );
      await expect(deployment.rows(taskWorkspaces)).resolves.toEqual(
        StoredWork.workspaces(
          newer,
          foundingWorkspaceId,
          newer,
          older,
          older,
          older,
          older,
        ),
      );
    });

    it('keeps every task and what hangs off it', async () => {
      await StoredWork.deployment('dash_test_task_workspace_children');
      await StoredWork.everyKind();
      await deployment.children(1, ada);
      const counts = `select (select count(*) from research_thread) as threads, (select count(*) from task) as tasks, (select count(*) from task_transcript_entry) as lines, (select count(*) from task_chat_message) as messages, (select count(*) from task_image) as images`;
      const before = await deployment.rows(counts);

      await deployment.upgrade();

      await expect(deployment.rows(counts)).resolves.toEqual(before);
    });

    it('refuses afterwards a task in another workspace than its thread', async () => {
      await StoredWork.deployment('dash_test_task_workspace_fk');
      await StoredWork.everyKind();
      await deployment.upgrade();

      await expect(
        deployment.run([
          `update task set workspace_id = '${older}' where id = '${DeploymentBeforeTaskWorkspaces.taskId(1)}'`,
        ]),
      ).rejects.toMatchObject({
        cause: { constraint: 'task_thread_workspace_fk' },
      });
    });
  },
);

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading a deployment without the founding workspace',
  () => {
    it('places a thread of someone in no workspace in the oldest one', async () => {
      await StoredWork.deployment('dash_test_task_workspace_oldest');
      await deployment.workspace(newer, '2026-02-01T00:00:00Z');
      await deployment.workspace(older, '2026-01-01T00:00:00Z');
      await deployment.threads([{ id: 1, ownerUserId: linus }]);

      await deployment.upgrade();

      await expect(deployment.rows(threadWorkspaces)).resolves.toEqual(
        StoredWork.workspaces(older),
      );
    });

    it('founds one for stored threads when there is none, with its people in it', async () => {
      await StoredWork.deployment('dash_test_task_workspace_founded');
      await deployment.threads([{ id: 1, ownerUserId: grace }]);

      await deployment.upgrade();

      await expect(deployment.rows(threadWorkspaces)).resolves.toEqual(
        StoredWork.workspaces(foundingWorkspaceId),
      );
      await expect(
        deployment.rows(
          `select user_id as "userId", role from workspace_member order by user_id`,
        ),
      ).resolves.toEqual([
        { userId: ada, role: 'owner' },
        { userId: grace, role: 'member' },
        { userId: linus, role: 'member' },
      ]);
    });
  },
);

const claimId = DeploymentBeforeMissionWorkspaces.id(900);

class StoredMissions {
  static async deployment(name: string): Promise<void> {
    missions = await DeploymentBeforeMissionWorkspaces.create(name);
    opened = missions.database;
    await missions.storePeople();
    await missions.storeWorkspaces();
  }
}

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading open missions to one per workspace and objective',
  () => {
    it('keeps the one not ending, then held, then queued last, then lowest id', async () => {
      await StoredMissions.deployment('dash_test_mission_task_workspaces');
      await CrowdedObjectives.store(missions);

      await missions.upgrade();

      await expect(
        missions.rows(
          `select id from task where state <> 'cancelled' order by id`,
        ),
      ).resolves.toEqual(
        [2, 4, 6, 8, 9, 11].map((kept) => ({
          id: DeploymentBeforeMissionWorkspaces.id(kept),
        })),
      );
      await expect(
        missions.rows(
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
      await StoredMissions.deployment('dash_test_mission_closed_lease');
      const held = {
        workspaceId: workspaces.newer,
        objectiveId: 'epic',
        benchId: benches.forge,
        state: 'running' as const,
      };
      await missions.mission({
        ...held,
        id: 1,
        ownerUserId: people.ada,
        claimId,
        queued: 1,
      });
      await missions.mission({
        ...held,
        id: 2,
        ownerUserId: people.grace,
        claimId,
        queued: 2,
      });

      await missions.upgrade();

      const claims = new DrizzleTaskClaimRepository({
        database: missions.database,
        claudeTokens: {
          choose: () => Promise.reject(new Error('unused')),
          chooseOwn: () => Promise.reject(new Error('unused')),
        },
      });
      const now = new Date(DeploymentBeforeMissionWorkspaces.at(10));
      await expect(
        claims.renew({
          workspaceId: workspaces.newer,
          taskId: DeploymentBeforeMissionWorkspaces.id(1),
          claimId,
          now,
        }),
      ).resolves.toEqual({ kind: 'lease_lost' });
      await expect(
        claims.renew({
          workspaceId: workspaces.newer,
          taskId: DeploymentBeforeMissionWorkspaces.id(2),
          claimId,
          now,
        }),
      ).resolves.toMatchObject({ kind: 'held' });
    });
  },
);
