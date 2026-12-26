import { afterEach, describe, expect, inject, it } from 'vitest';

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
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let deployment: DeploymentBeforeTaskWorkspaces;
afterEach(async () => {
  await deployment.database.close();
});

const threadWorkspaces = `select workspace_id as "workspaceId" from research_thread order by id`;
const taskWorkspaces = `select workspace_id as "workspaceId" from task order by id`;

/** Threads placed by each rule of the upgrade, and tasks under them. */
class StoredWork {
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
      deployment = await DeploymentBeforeTaskWorkspaces.create(
        'dash_test_task_workspaces',
      );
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
      deployment = await DeploymentBeforeTaskWorkspaces.create(
        'dash_test_task_workspace_children',
      );
      await StoredWork.everyKind();
      await deployment.children(1, ada);
      const counts = `select (select count(*) from research_thread) as threads, (select count(*) from task) as tasks, (select count(*) from task_transcript_entry) as lines, (select count(*) from task_chat_message) as messages, (select count(*) from task_image) as images`;
      const before = await deployment.rows(counts);

      await deployment.upgrade();

      await expect(deployment.rows(counts)).resolves.toEqual(before);
    });

    it('refuses afterwards a task in another workspace than its thread', async () => {
      deployment = await DeploymentBeforeTaskWorkspaces.create(
        'dash_test_task_workspace_fk',
      );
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
      deployment = await DeploymentBeforeTaskWorkspaces.create(
        'dash_test_task_workspace_oldest',
      );
      await deployment.workspace(newer, '2026-02-01T00:00:00Z');
      await deployment.workspace(older, '2026-01-01T00:00:00Z');
      await deployment.threads([{ id: 1, ownerUserId: linus }]);

      await deployment.upgrade();

      await expect(deployment.rows(threadWorkspaces)).resolves.toEqual(
        StoredWork.workspaces(older),
      );
    });

    it('founds one for stored threads when there is none, with its people in it', async () => {
      deployment = await DeploymentBeforeTaskWorkspaces.create(
        'dash_test_task_workspace_founded',
      );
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
