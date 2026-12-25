import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TasksHarness } from '#src/tasks/__tests__/support/tasks-harness.ts';
import { createdTaskSchema } from '#src/tasks/contracts/task-routes.ts';
import { foundingWorkspaceId } from '#src/workspaces/definitions/founding-workspace/founding-workspace.ts';

let harness: TasksHarness;
let deskId: string;
beforeEach(async () => {
  harness = await TasksHarness.start();
  deskId = await harness.pairBench({ benchId: 'desk' });
});
afterEach(async () => {
  await harness.stop();
});

describe('a task route for someone without an active workspace', () => {
  it.each(['has left the workspace their session names', 'is in none'])(
    'answers 409 to someone who %s, creating no thread and queuing no task',
    async (situation) => {
      let cookie = harness.cookie;
      let personId = harness.ownerId();
      if (situation === 'is in none') {
        cookie = await harness.accounts.signIn({
          email: 'eve@example.com',
          inNoWorkspace: true,
        });
        personId = harness.accounts.personIdOf({ email: 'eve@example.com' });
      } else {
        harness.accounts.tables.workspaceMember.splice(0);
      }

      const benches = await harness.request({
        method: 'GET',
        url: '/api/tasks/benches',
        cookie,
      });
      const created = await harness.createTask({
        question: 'Which queue?',
        benchId: deskId,
        cookie,
      });

      for (const answer of [benches, created]) {
        expect(answer).toMatchObject({
          statusCode: 409,
          body: { code: 'NO_ACTIVE_WORKSPACE' },
        });
      }
      expect(await harness.world.threads.list(personId)).toEqual([]);
      expect(await harness.world.tasks.queuedWithBench()).toEqual([]);
    },
  );
});

describe('the task routes that name agents, after their reader leaves the workspace', () => {
  it('answer 409 NO_ACTIVE_WORKSPACE', async () => {
    const created = await harness.createTask({
      question: 'Which queue?',
      benchId: deskId,
    });
    const { task, thread } = createdTaskSchema.parse(created.body);
    harness.accounts.workspaces.removeMember({
      userId: harness.ownerId(),
      workspaceId: foundingWorkspaceId,
    });

    for (const url of [
      '/api/tasks/threads',
      `/api/tasks/threads/${thread.id}`,
      `/api/tasks/${task.id}`,
      '/objectives/I_epic/tasks',
    ]) {
      await expect(
        harness.request({ method: 'GET', url }),
      ).resolves.toMatchObject({
        statusCode: 409,
        body: { code: 'NO_ACTIVE_WORKSPACE' },
      });
    }
  });
});
