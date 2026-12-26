import { afterEach, describe, expect, inject, it } from 'vitest';

import {
  ada,
  DeploymentBeforeMemberTaskAccess,
} from '#src/tasks/repositories/task-settings/__tests__/support/deployment-before-member-task-access.ts';

let deployment: DeploymentBeforeMemberTaskAccess;
afterEach(async () => {
  await deployment.database.close();
});

describe.skipIf(inject('databaseUrl') === null)(
  'upgrading who wrote what',
  () => {
    it('gives each task and waiting message the task’s starter as its author', async () => {
      deployment = await DeploymentBeforeMemberTaskAccess.create(
        'dash_test_member_access_authors',
      );
      await deployment.storeBenches();
      await deployment.chatWithMessage();

      await deployment.upgrade();

      await expect(
        deployment.rows(
          `select task.author_user_id as "taskAuthor", task_chat_message.author_user_id as "messageAuthor" from task inner join task_chat_message on task_chat_message.task_id = task.id`,
        ),
      ).resolves.toEqual([{ taskAuthor: ada, messageAuthor: ada }]);
    });
  },
);
