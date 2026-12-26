import { beforeEach, describe, expect, it } from 'vitest';

import { taskIds } from '#src/tasks/__tests__/support/task-fixtures.ts';
import { TaskStarterLeftError } from '#src/tasks/errors.ts';
import { WorkspaceTaskStarterPresence } from '#src/tasks/services/task-starter-presence/task-starter-presence.ts';
import { InMemoryWorkspaces } from '#src/workspaces/__tests__/support/in-memory-workspaces.ts';

let presence: WorkspaceTaskStarterPresence;
let workspaceId: string;
beforeEach(async () => {
  const workspaces = new InMemoryWorkspaces();
  ({ id: workspaceId } = await workspaces.create({
    name: 'Team',
    ownerUserId: taskIds.ada,
  }));
  presence = new WorkspaceTaskStarterPresence({ workspaces });
});

describe('WorkspaceTaskStarterPresence', () => {
  it('passes a colleague while the starter is a member', async () => {
    await expect(
      presence.require({
        starterUserId: taskIds.ada,
        askingUserId: taskIds.grace,
        workspaceId,
      }),
    ).resolves.toBeUndefined();
  });

  it('refuses a colleague once the starter is not a member', async () => {
    await expect(
      presence.require({
        starterUserId: taskIds.grace,
        askingUserId: taskIds.ada,
        workspaceId,
      }),
    ).rejects.toThrow(TaskStarterLeftError);
  });

  it('passes the starter asking for their own work', async () => {
    await expect(
      presence.require({
        starterUserId: taskIds.grace,
        askingUserId: taskIds.grace,
        workspaceId,
      }),
    ).resolves.toBeUndefined();
  });
});
